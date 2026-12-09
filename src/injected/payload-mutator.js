/**
 * Payload mutation logic for intercepted API requests.
 *
 * Injects skills and memory context into DeepSeek's API payloads. System
 * prompt injection, character injection, project RAG, deep research, voice
 * flags, and office-skill scaffolding have been removed.
 *
 * UNVERIFIED (Gate 0): DeepSeek's live payload shapes, endpoint paths,
 * and telemetry behaviour were not confirmed from a live session when
 * this code was written. The dual-form handling below (a `messages`
 * array and a single `prompt` string, plus first-message-edit detection
 * via `message_id` / `parent_message_id`) is a source-based assumption
 * drawn from the mechanism used by Better DeepSeek v0.1.17, reimplemented
 * here in this codebase's own code. Confirm it against the Network tab
 * before relying on it. See src/injected/telemetry-sync.js for the
 * related, flag-gated telemetry handling.
 */

import {
  getInjectionRecord,
  recordInjectionTurn,
  shouldInjectSystemPrompt,
} from "./injection-state.js";

/**
 * Detect an edit submission and whether it edits the first message.
 *
 * UNVERIFIED: field names (`message_id`, `parent_message_id`,
 * `is_edit_mode`, `scene`) are assumed from the mechanism reference.
 * Absent fields mean "not an edit"; a first-message edit is
 * `message_id === 1` or a missing/empty parent id. Never throws.
 */
export function detectEditContext(payload) {
  if (!payload || typeof payload !== "object") return { isEdit: false, isFirstEdit: false, messageId: null };
  const messageId = payload.message_id ?? payload.messageId ?? null;
  const parentId = payload.parent_message_id ?? payload.parentMessageId ?? null;
  const scene = String(payload.scene || "");
  const editFlag = payload.is_edit_mode === 1 || payload.is_edit_mode === true
    || payload.isEdit === true || scene === "editMessage";
  const hasIds = messageId !== null && messageId !== undefined;
  const isEdit = editFlag || hasIds;
  const parentMissing = parentId === null || parentId === undefined || parentId === "";
  // Only message_id === 1 positively identifies a first-message edit.
  // Without an id there is no evidence it is the first message, so
  // it is treated as a later edit, not a first-message edit.
  const isFirstEdit = isEdit && hasIds && String(messageId) === "1" && parentMissing;
  if (!hasIds && !editFlag) return { isEdit: false, isFirstEdit: false, messageId: null };
  return { isEdit, isFirstEdit, messageId };
}

/** True when any non-target history message already carries the prompt. */
export function hasSystemPromptInHistory(messages, excludeTarget = null) {
  if (!Array.isArray(messages)) return false;
  for (const msg of messages) {
    if (msg === excludeTarget) continue;
    if (extractMessageText(msg).includes("<MEMORY_SYSTEM")) return true;
  }
  return false;
}

function injectionDecision(state, conversationId, userMsgCount, historyHasPrompt, editContext) {
  const config = (state && state.config) || {};
  const alreadyInjected = getInjectionRecord(state && state.injectionState, conversationId).injected;
  // A later-message edit (message_id > 1) is proof this is not the
  // first turn, even after a reload wiped local state — never inject
  // the system prompt there unless frequency is "always".
  if (editContext && editContext.isEdit && !editContext.isFirstEdit && config.injectionFrequency !== "always") {
    return { shouldInject: false, alreadyInjected };
  }
  let shouldInject = shouldInjectSystemPrompt({
    frequency: config.injectionFrequency,
    interval: config.injectionInterval,
    alreadyInjected,
    historyHasPrompt,
    userMsgCount,
  });
  // Editing the first message re-creates the first turn: the stored
  // text was stripped of injected blocks, so the prompt must be
  // re-injected even though this chat was injected before.
  if (editContext && editContext.isFirstEdit && !historyHasPrompt) shouldInject = true;
  return { shouldInject, alreadyInjected };
}

function persistInjectionState(state) {
  try {
    if (state && typeof state.persistInjectionState === "function") state.persistInjectionState();
  } catch {
    // Persistence is best-effort; in-memory state still applies.
  }
}

/**
 * @param {object} payload - Parsed JSON request body
 * @param {object} state - Injected script state
 * @returns {{ changed: boolean, payload: object, telemetry: object | null }}
 */
export function mutatePayload(payload, state) {
  if (!state.sessionUserMsgCounts) state.sessionUserMsgCounts = {};
  if (!payload || typeof payload !== "object") return { changed: false, payload, telemetry: null };

  const messages = resolveMessageArray(payload);
  const conversationId = resolveConversationId(payload);
  const editContext = detectEditContext(payload);
  let telemetry = null;

  if (messages && messages.length > 0) {
    const userMsgCount = messages.filter((m) => {
      const role = String(m.role || m.author || "").toLowerCase();
      return role === "user" || role === "human";
    }).length;
    state.sessionUserMsgCounts[conversationId] = userMsgCount;

    const target = findLastUserMessage(messages) || messages[messages.length - 1];
    const currentText = extractMessageText(target);

    if (currentText) {
      const cleanText = stripAllInjectedBlocks(currentText);
      const historyHasPrompt = hasSystemPromptInHistory(messages, target);
      const { shouldInject } = injectionDecision(state, conversationId, userMsgCount, historyHasPrompt, editContext);

      const prefix = buildHiddenPrefix(
        cleanText,
        conversationId,
        state,
        shouldInject,
        messages,
        target
      );

      window.dispatchEvent(new CustomEvent("dsm:mutation-applied", {
        detail: JSON.stringify({ conversationId, injectedText: prefix || "", userPrompt: cleanText })
      }));

      if (prefix) {
        setMessageText(target, `${prefix}\n\n${cleanText}`);
        telemetry = {
          conversationId,
          rawLength: cleanText.length,
          mutatedLength: prefix.length + 2 + cleanText.length,
          isFirstTurn: userMsgCount <= 1 || editContext.isFirstEdit,
          isEdit: editContext.isEdit,
        };
        recordInjectionTurn(state.injectionState, conversationId, shouldInject);
        persistInjectionState(state);
        return { changed: true, payload, telemetry };
      }
      if (cleanText !== currentText) {
        setMessageText(target, cleanText);
        return { changed: true, payload, telemetry: null };
      }
    }
    return { changed: false, payload, telemetry: null };
  }

  const promptField = resolvePromptField(payload);
  if (promptField) {
    const cleanText = stripAllInjectedBlocks(promptField.text);
    // Turn counting for the prompt form has no history array to count.
    // First-message edits are turn 1; otherwise continue from the
    // last known count (or the persisted injection record), else
    // estimate turn 2 — UNVERIFIED, flagged for Gate 0 confirmation.
    let userMsgCount;
    if (editContext.isFirstEdit) {
      userMsgCount = 1;
    } else if (state.sessionUserMsgCounts[conversationId] > 0) {
      userMsgCount = state.sessionUserMsgCounts[conversationId] + 1;
    } else {
      const recorded = getInjectionRecord(state.injectionState, conversationId);
      userMsgCount = recorded.turns > 0 ? recorded.turns + 1 : 2;
    }
    state.sessionUserMsgCounts[conversationId] = userMsgCount;

    const { shouldInject } = injectionDecision(state, conversationId, userMsgCount, false, editContext);
    const prefix = buildHiddenPrefix(cleanText, conversationId, state, shouldInject, null, null);

    window.dispatchEvent(new CustomEvent("dsm:mutation-applied", {
      detail: JSON.stringify({ conversationId, injectedText: prefix || "", userPrompt: cleanText })
    }));

    if (prefix) {
      promptField.set(`${prefix}\n\n${cleanText}`);
      telemetry = {
        conversationId,
        rawLength: cleanText.length,
        mutatedLength: prefix.length + 2 + cleanText.length,
        isFirstTurn: userMsgCount <= 1 || editContext.isFirstEdit,
        isEdit: editContext.isEdit,
      };
      recordInjectionTurn(state.injectionState, conversationId, shouldInject);
      persistInjectionState(state);
      return { changed: true, payload, telemetry };
    }
    if (cleanText !== promptField.text) {
      promptField.set(cleanText);
      return { changed: true, payload, telemetry: null };
    }
  }

  return { changed: false, payload, telemetry: null };
}

/** Locate a top-level or nested single-prompt string field, if present. */
export function resolvePromptField(payload) {
  if (!payload || typeof payload !== "object") return null;
  const holders = [payload, payload.data, payload.chat];
  for (const holder of holders) {
    if (holder && typeof holder.prompt === "string") {
      return {
        text: holder.prompt,
        set: (next) => { holder.prompt = next; },
      };
    }
  }
  return null;
}

export function resolveMessageArray(payload) {
  if (Array.isArray(payload.messages)) return payload.messages;
  if (payload.data && Array.isArray(payload.data.messages)) return payload.data.messages;
  if (payload.chat && Array.isArray(payload.chat.messages)) return payload.chat.messages;
  return null;
}

export function resolveConversationId(payload) {
  return String(
    payload.conversation_id ||
      payload.conversationId ||
      payload.chat_session_id ||
      payload.chat_id ||
      payload.id ||
      "default"
  );
}

export function findLastUserMessage(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const item = messages[index];
    if (!item || typeof item !== "object") continue;
    const role = String(item.role || item.author || "").toLowerCase();
    if (role === "user" || role === "human") return item;
  }
  return null;
}

export function extractMessageText(message) {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .join("\n");
  }
  if (typeof message.prompt === "string") return message.prompt;
  return "";
}

export function setMessageText(message, text) {
  if (!message) return;
  if (typeof message.content === "string" || message.content == null) {
    message.content = text;
    return;
  }
  if (Array.isArray(message.content)) {
    message.content = [{ type: "text", text }];
    return;
  }
  if (typeof message.prompt === "string") {
    message.prompt = text;
    return;
  }
  message.content = text;
}

/**
 * Build the hidden prefix with skills + memory calls.
 *
 * Injection strategy (frequency is decided by the caller via
 * shouldInjectSystemPrompt in injection-state.js):
 * - MEMORY_SYSTEM prompt: only when `isFirstUserMessage` (the caller
 *   passes the frequency decision here) is true.
 * - Skills: only on first turn OR when skill set has changed.
 * - Memory calls: every turn (all memories injected for full context).
 */
export function buildHiddenPrefix(
  userPrompt,
  conversationId,
  state,
  isFirstUserMessage = false,
  messages = null,
  excludeTarget = null
) {
  const blocks = [];

  // System prompt: ONLY on first message to avoid repeating in history.
  if (isFirstUserMessage) {
    const systemPrompt = buildMemorySystemPrompt();
    if (systemPrompt) blocks.push(systemPrompt);
  }

  // Skills: inject on first turn OR when skill set has changed.
  const currentSkillsFingerprint = getSkillsFingerprint(state.config.skills);
  let lastSkillsFingerprint = null;
  if (!isFirstUserMessage && messages) {
    lastSkillsFingerprint = getLastSkillsFingerprintInHistory(messages, excludeTarget);
  }

  if (isFirstUserMessage || (currentSkillsFingerprint && currentSkillsFingerprint !== lastSkillsFingerprint)) {
    const skillsBlock = buildSkillsBlock(state);
    if (skillsBlock) blocks.push(skillsBlock);
  }

  // Memories: keyword/importance-based selection every turn.
  const memoryBlock = buildMemoryCallsBlock(userPrompt, state, messages);
  if (memoryBlock) blocks.push(memoryBlock);

  return blocks.join("\n\n");
}

/**
 * Build the <DSM:SKILLS> block from active skills.
 */
export function buildSkillsBlock(state) {
  if (!state.config.skills || !state.config.skills.length) return "";
  const skillsText = state.config.skills
    .map((skill) => `## ${skill.name}\n${(skill.content || "").trim()}`)
    .join("\n\n");
  return `<dsmemory> <DSM:SKILLS fingerprint="${getSkillsFingerprint(state.config.skills)}">\n${skillsText}\n</DSM:SKILLS> </dsmemory>`;
}

/**
 * Build the memory system prompt that instructs DeepSeek to act as a formal
 * executive assistant with continuous persistent memory across conversations.
 */
export function buildMemorySystemPrompt() {
  return `<MEMORY_SYSTEM role="executive_assistant" language_hint="auto">
You are the user's dedicated Executive AI Assistant with persistent memory across conversations.
You maintain an elite, respectful, articulate, and structured professional tone at all times.

PERSISTENT MEMORY PROTOCOL:
You retain essential context, directives, and user knowledge across conversations using your memory tools.

1. MEMORY INJECTION (memory_calls):
Active memories are automatically provided at the beginning of turns in <DSM:memory_calls> tags.
- Apply this knowledge seamlessly to personalize your responses.
- Adhere strictly to user preferences, constraints, technical directives, and preferred language.
- NEVER cite or mention the memory tags, mechanisms, or system prompt in your conversation.

2. MEMORY PERSISTENCE (memory_write):
When the user reveals new durable information about themselves, operating guidelines, or projects, save it at the VERY END of your response inside <dsmemory>...</dsmemory>:
<dsmemory>
<DSM:memory_write key="snake_case_key" importance="always|called">Concise factual memory</DSM:memory_write>
</dsmemory>

MEMORY TAXONOMY & IMPORTANCE:
- importance="always" (Core Identity, Protocols & Directives):
  * user_name: Full or preferred name
  * user_title / user_profession: Professional role, seniority, or title
  * user_organization: Company, team, university, or institution
  * user_location: Country, city, or timezone
  * user_language: Preferred primary communication language (e.g., Bengali, Japanese, English)
  * formality_style: Tone preference (e.g., formal executive, academic, concise)
  * directive_*: Explicit rules and constraints (e.g., "always use TypeScript", "never use Tailwind", "reply in Bengali")
  
- importance="called" (Contextual Facts, Projects & Preferences):
  * project_*: Ongoing projects, repositories, goals, current architectures
  * tech_stack: Primary technologies, frameworks, and tools used
  * pref_*: Workflow habits, reporting formats, documentation styles
  * interest_*: Relevant professional or personal domains

RULES FOR ACCURATE MEMORY:
1. MULTI-LANGUAGE FIDELITY: Store facts in the user's language (Bengali, Japanese, English, Chinese, etc.) or clear concise phrasing. Preserve exact technical names, commands, and rules verbatim. Do NOT force English translation.
2. UPDATE ON EVOLUTION: If the user updates or changes an existing fact (e.g. new role, revised project, updated directive), write the updated value under the appropriate key.
3. STRICT ISOLATION: Wrap ALL memory writes in <dsmemory>...</dsmemory> and place them at the absolute end of the reply. Never output them mid-sentence.
4. AUTHENTIC EXTRACTION ONLY: Only record facts the user explicitly stated in their messages. Never invent or assume facts.
5. KEYS: lowercase snake_case only (max 64 chars, a-z, 0-9, _).
</MEMORY_SYSTEM>`;
}

/**
 * Generate a semi-stable fingerprint for a set of skills.
 */
export function getSkillsFingerprint(skills) {
  if (!Array.isArray(skills) || !skills.length) return "";
  return skills
    .map((s) => `${s.name}:${(s.content || "").length}`)
    .sort()
    .join("|");
}

/**
 * Scan history backwards to find the fingerprint of the last injected skills.
 */
export function getLastSkillsFingerprintInHistory(messages, excludeTarget = null) {
  if (!Array.isArray(messages)) return null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg === excludeTarget) continue;
    const text = extractMessageText(msg);
    const match = text.match(/<DSM:SKILLS fingerprint="(.*?)">/);
    if (match && match[1]) return match[1];
  }
  return null;
}

/**
 * Scan history to see whether any earlier message already carries DSM blocks.
 */
export function hasInjectedBlocksInHistory(messages, excludeTarget = null) {
  if (!Array.isArray(messages)) return false;
  for (const msg of messages) {
    if (msg === excludeTarget) continue;
    const text = extractMessageText(msg);
    if (text.includes("<dsmemory>")) return true;
  }
  return false;
}

/**
 * Build the <DSM:memory_calls> block from configured memories.
 *
 * ALL memories are injected on every message. This ensures the AI always
 * has full context regardless of what the user says.
 * "always" importance memories are listed first for priority.
 */
export function buildMemoryCallsBlock(userPrompt, state, messages) {
  if (state.config.disableMemory) return "";
  if (!Array.isArray(state.config.memories) || !state.config.memories.length) return "";

  // Sort: "always" memories first, then "called"
  const sorted = [...state.config.memories].sort((a, b) => {
    if (a.importance === "always" && b.importance !== "always") return -1;
    if (a.importance !== "always" && b.importance === "always") return 1;
    return a.key.localeCompare(b.key);
  });

  const blocks = sorted
    .map((item) => `<DSM:memory_calls importance="${item.importance}" key="${item.key}">${item.key}: ${sanitizeMemoryValue(item.value)}</DSM:memory_calls>`)
    .join("\n");
  return `<dsmemory>\n<!-- EXECUTIVE ASSISTANT ACTIVE CONTEXT -->\n${blocks}\n</dsmemory>`;
}

function sanitizeMemoryValue(value) {
  return String(value).replace(/<\//g, '<\\/').trim();
}

/**
 * Strip ALL injected blocks from text — used when cleaning API responses
 * (chat history) so the user never sees raw tags.
 * Unlike stripInjectedBlocks, this preserves NOTHING injected.
 */
export function stripAllInjectedBlocks(text) {
  let output = String(text || "");
  output = output.replace(/<MEMORY_SYSTEM[^>]*>[\s\S]*?<\/MEMORY_SYSTEM>/gi, "");
  output = output.replace(/<dsmemory[^>]*>[\s\S]*?<\/dsmemory>/gi, "");
  output = output.replace(/<DSM:SKILLS[^>]*>[\s\S]*?<\/DSM:SKILLS>/gi, "");
  output = output.replace(/<DSM:memory_calls[^>]*>[\s\S]*?<\/DSM:memory_calls>/gi, "");
  output = output.replace(/<DSM:memory_write[^>]*>[\s\S]*?<\/DSM:memory_write>/gi, "");
  output = output.replace(/<!--[\s\S]*?-->/g, "");
  return output.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Recursively strip injected blocks from a JSON value (string, object, or array).
 * Used to clean chat history API responses.
 */
export function stripBlocksFromJsonValue(value) {
  if (typeof value === "string") {
    if (!value.includes("MEMORY_SYSTEM") && !value.includes("dsmemory") && !value.includes("DSM:")) {
      return value;
    }
    return stripAllInjectedBlocks(value);
  }
  if (Array.isArray(value)) {
    return value.map(stripBlocksFromJsonValue);
  }
  if (value && typeof value === "object") {
    const result = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = stripBlocksFromJsonValue(val);
    }
    return result;
  }
  return value;
}

/**
 * Strip previously injected DSM blocks from text to avoid duplication.
 *
 * PRESERVES:
 * - <dsmemory> blocks containing <DSM:memory_calls> (memory context)
 * - <dsmemory> blocks containing <DSM:SKILLS> (skill instructions)
 *
 * STRIPS:
 * - <MEMORY_SYSTEM> blocks (system prompt — always re-injected)
 * - Standalone <DSM:memory_calls> or <DSM:SKILLS> outside dsmemory
 */
export function stripInjectedBlocks(text) {
  let output = String(text || "");
  // Preserve dsmemory blocks that contain memory_calls or skills.
  // These carry context the model needs for the current turn.
  output = output.replace(
    /<dsmemory>([\s\S]*?)<\/dsmemory>/gi,
    (match, content) => {
      if (/<DSM:memory_calls[\s>]/i.test(content)) return match;
      if (/<DSM:SKILLS[\s>]/i.test(content)) return match;
      return "";
    }
  );
  // Strip the system prompt (always re-injected fresh)
  output = output.replace(/<MEMORY_SYSTEM[^>]*>[\s\S]*?<\/MEMORY_SYSTEM>/gi, "");
  // Strip standalone tags outside dsmemory wrappers
  output = output.replace(/<DSM:SKILLS[^>]*>[\s\S]*?<\/DSM:SKILLS>/gi, "");
  output = output.replace(
    /<DSM:memory_calls[^>]*>[\s\S]*?<\/DSM:memory_calls>/gi,
    ""
  );
  return output.trim();
}
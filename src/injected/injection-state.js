/**
 * Per-chat injection-state tracking (MAIN world).
 *
 * Purpose: remember, per conversation, whether the system prompt was
 * already injected and how many user turns have been seen, so a page
 * reload or a mid-conversation turn does not re-inject the prompt.
 *
 * Storage: the page's localStorage only, under a key owned by this
 * extension (see STORAGE_KEYS.injectionState). Capped at 50 chats
 * (oldest evicted first). No values from DeepSeek, no tokens, no
 * message text are stored here — only conversation ids, turn counts,
 * and a boolean flag.
 *
 * UNVERIFIED (Gate 0): the storage key name and the conversation-id
 * shapes are assumptions. This module never reads DeepSeek storage
 * keys; it only reads/writes its own key. All functions are defensive:
 * storage may be unavailable (private mode, blocked) and must never
 * throw into the caller.
 *
 * Mechanism-level reference: Better DeepSeek (v0.1.17) tracks injected
 * chats/entries in localStorage for the same reason. This is an
 * independent reimplementation for this codebase; no code was copied.
 */

export const INJECTION_STATE_STORAGE_KEY = "dsm_injection_state_v1";
export const INJECTION_STATE_CAP = 50;

/** Create an empty in-memory injection-state store. */
export function createInjectionState() {
  return { chats: {} };
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeRecord(raw) {
  if (!isPlainObject(raw)) return { injected: false, turns: 0, lastSeen: 0 };
  return {
    injected: Boolean(raw.injected),
    turns: Number.isFinite(raw.turns) && raw.turns > 0 ? Math.floor(raw.turns) : 0,
    lastSeen: Number.isFinite(raw.lastSeen) ? raw.lastSeen : 0,
  };
}

function sanitizeState(raw) {
  const state = createInjectionState();
  if (!isPlainObject(raw) || !isPlainObject(raw.chats)) return state;
  for (const [id, record] of Object.entries(raw.chats)) {
    const safeId = String(id).slice(0, 128);
    if (safeId) state.chats[safeId] = sanitizeRecord(record);
  }
  pruneInjectionState(state);
  return state;
}

/** Drop oldest records until the cap is respected. */
export function pruneInjectionState(state) {
  if (!state || !isPlainObject(state.chats)) return state;
  const ids = Object.keys(state.chats);
  if (ids.length <= INJECTION_STATE_CAP) return state;
  ids
    .sort((a, b) => (state.chats[a].lastSeen || 0) - (state.chats[b].lastSeen || 0))
    .slice(0, ids.length - INJECTION_STATE_CAP)
    .forEach((id) => {
      delete state.chats[id];
    });
  return state;
}

/** Load persisted state. `storage` is injected for testability. */
export function loadInjectionState(storage) {
  try {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store) return createInjectionState();
    const raw = store.getItem(INJECTION_STATE_STORAGE_KEY);
    if (!raw) return createInjectionState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return createInjectionState();
  }
}

/** Persist state. Never throws. `storage` is injected for testability. */
export function saveInjectionState(state, storage) {
  try {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store || !state) return false;
    pruneInjectionState(state);
    store.setItem(INJECTION_STATE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function getInjectionRecord(state, conversationId) {
  if (!state || !isPlainObject(state.chats)) return { injected: false, turns: 0, lastSeen: 0 };
  const record = state.chats[String(conversationId)];
  return record ? sanitizeRecord(record) : { injected: false, turns: 0, lastSeen: 0 };
}

/** Record that a turn was seen, and optionally that injection happened. */
export function recordInjectionTurn(state, conversationId, injected, nowMs) {
  if (!state || !isPlainObject(state.chats)) return;
  const id = String(conversationId).slice(0, 128);
  const previous = getInjectionRecord(state, id);
  state.chats[id] = {
    injected: previous.injected || Boolean(injected),
    turns: previous.turns + 1,
    lastSeen: Number.isFinite(nowMs) ? nowMs : Date.now(),
  };
  pruneInjectionState(state);
}

/**
 * Decide whether the system prompt should be injected on this turn.
 *
 * - "always": every turn.
 * - "every_x": every Nth turn (1-based), or when nothing was ever
 *   injected and history shows no prompt (recovery after reload).
 * - "first" (default): only until the first successful injection for
 *   this chat, and only if history does not already carry the prompt.
 *
 * `historyHasPrompt` is a best-effort signal from the outgoing payload;
 * the persisted `injected` flag is the primary guard, because DeepSeek
 * history responses are stripped of injected blocks before rendering.
 */
export function shouldInjectSystemPrompt(options) {
  const frequency = options && options.frequency ? String(options.frequency) : "first";
  const interval = Number.isFinite(options && options.interval) && options.interval >= 1
    ? Math.floor(options.interval)
    : 3;
  const alreadyInjected = Boolean(options && options.alreadyInjected);
  const historyHasPrompt = Boolean(options && options.historyHasPrompt);
  const userMsgCount = Number.isFinite(options && options.userMsgCount) && options.userMsgCount > 0
    ? Math.floor(options.userMsgCount)
    : 1;

  if (historyHasPrompt) return false;
  if (frequency === "always") return true;
  if (frequency === "every_x") {
    if ((userMsgCount - 1) % interval === 0) return true;
    return !alreadyInjected;
  }
  return !alreadyInjected;
}

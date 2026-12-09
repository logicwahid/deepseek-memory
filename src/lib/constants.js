// ── Storage Keys ──
export const STORAGE_KEYS = {
  settings: "dsm_settings",
  skills: "dsm_skills",
  memories: "dsm_memories",
  // Injection-state (MAIN-world persistence) lives in the page's
  // localStorage under this key; see src/injected/injection-state.js.
  // UNVERIFIED: this key name is invented by this extension, not
  // observed from DeepSeek. It must never collide with a DeepSeek key.
  injectionState: "dsm_injection_state_v1",
};

// ── Bridge Events (content ↔ injected) ──
export const BRIDGE_EVENTS = {
  configUpdate: "dsm:cu",
  requestConfig: "dsm:rq",
  settingsChanged: "dsm:sc",
  openDrawer: "dsm:open",
};

// ── Default Settings ──
export const DEFAULT_SETTINGS = {
  disableMemory: false,
  locale: "en",
  syncLocale: true,
  // UNVERIFIED (Gate 0): frequency/telemetry behaviour is source-based
  // only until live DeepSeek payloads are confirmed. Defaults preserve
  // v1.6.0 behaviour: system prompt on the first turn, telemetry
  // alignment OFF.
  injectionFrequency: "first",
  injectionInterval: 3,
  telemetryAlignmentEnabled: false,
};

// Injection-frequency modes. "first": system prompt once per chat.
// "always": every turn. "every_x": every Nth turn (injectionInterval).
export const INJECTION_FREQUENCIES = ["first", "always", "every_x"];

// Cap for per-chat injection-state records kept in localStorage.
export const INJECTION_STATE_CAP = 50;

// ── Memory Export Prompt (used by the memory-import flow) ──
export const MEMORY_EXPORT_PROMPT = [
  "Export all of my stored memories and any context you've learned about me from past conversations. Preserve my words verbatim where possible, especially for instructions and preferences.",
  "",
  "## Categories (output in this order):",
  "",
  "1. **Instructions**: Rules I've explicitly asked you to follow going forward — tone, format, style, \"always do X\", \"never do Y\", and corrections to your behavior. Only include rules from stored memories, not from conversations.",
  "",
  "2. **Identity**: Name, age, location, education, family, relationships, languages, and personal interests.",
  "",
  "3. **Career**: Current and past roles, companies, and general skill areas.",
  "",
  "4. **Projects**: Projects I meaningfully built or committed to. Ideally ONE entry per project. Include what it does, current status, and any key decisions. Use the project name or a short descriptor as the first words of the entry.",
  "",
  "5. **Preferences**: Opinions, tastes, and working-style preferences that apply broadly.",
  "",
  "## Format:",
  "",
  "Use section headers for each category. Within each category, list one entry per line, sorted by oldest date first. Format each line as:",
  "",
  "[YYYY-MM-DD] - Entry content here.",
  "",
  "If no date is known, use [unknown] instead.",
  "",
  "## Output:",
  "- Wrap the entire export in a single code block for easy copying.",
  "- After the code block, state whether this is the complete set or if more remain.",
  "",
  "When you are done exporting, also output the same data as a structured JSON array inside <dsmemory>...</dsmemory> tags. Each item should have: key (lowercase snake_case, max 64 chars), value (max 200 chars), importance ('always' or 'called')."
].join("\n");

// ── Memory Import Prompt ──
export const MEMORY_PROCESS_PROMPT = [
  "I have imported a structured profile from another AI. Please process the following information carefully.",
  "",
  "For each piece of information in the profile, create an appropriate <DSM:memory_write> tag.",
  "",
  "Use importance=\"always\" for defining characteristics (name, profession, language).",
  "Use importance=\"called\" for contextual facts (projects, interests, relationships).",
  "",
  "Here is the imported profile:",
  ""
].join("\n");
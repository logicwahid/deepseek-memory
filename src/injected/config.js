/**
 * Normalize incoming config from the content script.
 *
 * Only skills and memories are wired through to the payload mutator after the
 * scope was reduced. Other keys are accepted and ignored for backwards
 * compatibility with stored settings payloads.
 */

export function normalizeConfig(config) {
  const skills = Array.isArray(config.skills)
    ? config.skills
        .map((skill) => ({
          name: String(skill && skill.name ? skill.name : "skill"),
          content: String(skill && skill.content ? skill.content : ""),
          active: !(skill && skill.active === false),
        }))
        .filter((skill) => skill.content.trim().length > 0)
    : [];

  const memories = Array.isArray(config.memories)
    ? config.memories
        .map((item) => ({
          key: sanitizeKey(item && item.key),
          value: String(item && item.value ? item.value : ""),
          importance: sanitizeImportance(item && item.importance),
        }))
        .filter((item) => item.key && item.value.trim().length > 0)
    : [];

  const frequency = String(config.injectionFrequency || "first").toLowerCase();
  const interval = Number.parseInt(config.injectionInterval, 10);

  return {
    skills,
    memories,
    disableMemory: Boolean(config.disableMemory),
    // UNVERIFIED: validated here, applied in payload-mutator.js.
    injectionFrequency: ["first", "always", "every_x"].includes(frequency)
      ? frequency
      : "first",
    injectionInterval: Number.isFinite(interval) && interval >= 1 ? Math.floor(interval) : 3,
    // Highest-risk flag. Default OFF. Only honoured when the user
    // explicitly enables it in Settings (see telemetry-sync.js).
    telemetryAlignmentEnabled: Boolean(config.telemetryAlignmentEnabled),
  };
}

export function sanitizeKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
}

export function sanitizeImportance(value) {
  return String(value || "called").toLowerCase() === "always"
    ? "always"
    : "called";
}
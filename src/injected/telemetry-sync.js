/**
 * Telemetry-length alignment — HIGHEST RISK, FLAG-GATED, DEFAULT OFF.
 *
 * Problem (UNVERIFIED, Gate 0): if DeepSeek's page sends a separate
 * prompt-length/telemetry report (for example via `sendBeacon` or a
 * JSON telemetry payload) alongside the chat completion request, and
 * this extension lengthens the payload with a hidden prefix, the
 * reported length no longer matches the sent payload. That mismatch
 * could be detectable. Better DeepSeek v0.1.17 notes mention an
 * experimental fix for behaviours that could cause DeepSeek to flag
 * accounts as bots; treat that only as a risk flag, not as a claim
 * about any account, and keep this whole module behind
 * `telemetryAlignmentEnabled: false` by default.
 *
 * What this module does, ONLY when enabled:
 *  1. Tracks recent composer text (lengths only are matched; no text
 *     is logged) so a telemetry event's expected length can be matched
 *     to the text the user actually typed.
 *  2. Records prepared lengths from real mutations (see
 *     recordPreparedTelemetry) and, for telemetry events that arrive
 *     before the completion request, previews the mutation on a
 *     synthetic payload built from the matched composer text.
 *  3. Rewrites ONLY the length field of recognised telemetry objects
 *     (`chatCompletionApi` / `send_button_click` with `promptLength` or
 *     `prompt_length`). Everything else passes through untouched.
 *  4. Patches `navigator.sendBeacon` and the global `JSON.stringify`
 *     only while enabled. The `JSON.stringify` patch is a transparent
 *     fast-path wrapper: non-telemetry values delegate immediately
 *     with identical arguments, including any replacer/space.
 *
 * Mechanism-level reference: Better DeepSeek's telemetry-sync concept
 * (composer tracking + sendBeacon/JSON.stringify alignment). This is
 * an independent reimplementation; no code was copied. The live
 * telemetry event shapes below are assumptions to confirm in the
 * Network tab — if they do not match, this module leaves values
 * unchanged rather than guessing.
 *
 * Safety: never reads headers, cookies, or storage values; never logs
 * prompt text, lengths are compared only; any error falls back to the
 * original, unmodified behaviour.
 */

import { mutatePayload } from "./payload-mutator.js";

const MAX_RECENT_INPUTS = 6;
const INPUT_TTL_MS = 60_000;
const RECORD_TTL_MS = 60_000;

function ensureTelemetryState(state) {
  if (!state._telemetrySync) {
    state._telemetrySync = {
      recentInputs: [],
      preparedBySession: new Map(),
    };
  }
  return state._telemetrySync;
}

function pruneOld(list, maxAgeMs, nowMs) {
  while (list.length > 0 && nowMs - list[0].ts > maxAgeMs) list.shift();
}

/** Record composer text for later length matching. No values are logged. */
export function recordComposerText(state, text, nowMs = Date.now()) {
  if (typeof text !== "string" || !text) return;
  const sync = ensureTelemetryState(state);
  pruneOld(sync.recentInputs, INPUT_TTL_MS, nowMs);
  const trimmed = text.trim();
  const previous = sync.recentInputs[sync.recentInputs.length - 1];
  if (previous && previous.raw === text) {
    previous.ts = nowMs;
    return;
  }
  sync.recentInputs.push({ raw: text, trimmed, ts: nowMs });
  if (sync.recentInputs.length > MAX_RECENT_INPUTS) sync.recentInputs.shift();
}

function findMatchingComposerText(state, expectedLen, nowMs = Date.now()) {
  if (expectedLen === 0) return "";
  const sync = ensureTelemetryState(state);
  pruneOld(sync.recentInputs, INPUT_TTL_MS, nowMs);
  for (let i = sync.recentInputs.length - 1; i >= 0; i -= 1) {
    const entry = sync.recentInputs[i];
    if (entry.raw.length === expectedLen) return entry.raw;
    if (entry.trimmed.length === expectedLen) return entry.trimmed;
  }
  return null;
}

/** Record lengths from a real mutation, for telemetry that follows it. */
export function recordPreparedTelemetry(state, telemetry, nowMs = Date.now()) {
  if (!telemetry || !Number.isFinite(telemetry.rawLength)) return;
  const sync = ensureTelemetryState(state);
  sync.preparedBySession.set(String(telemetry.conversationId || "default"), {
    rawLength: telemetry.rawLength,
    mutatedLength: telemetry.mutatedLength,
    isFirst: Boolean(telemetry.isFirstTurn),
    ts: nowMs,
  });
}

function findPrepared(sync, sessionId, expectedLen, nowMs, expectedIsFirst = null) {
  const entry = sync.preparedBySession.get(sessionId);
  if (!entry || nowMs - entry.ts > RECORD_TTL_MS) return null;
  if (entry.rawLength !== expectedLen) return null;
  if (expectedIsFirst !== null && entry.isFirst !== expectedIsFirst) return null;
  return entry;
}

function extractElementText(el) {
  if (!el) return "";
  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    return typeof el.value === "string" ? el.value : "";
  }
  if (el.isContentEditable || el.contentEditable === "true" || el.contentEditable === "plaintext-only") {
    return typeof el.textContent === "string" ? el.textContent : "";
  }
  return "";
}

/**
 * Track recent non-empty composer text before submission clears it.
 * Returns a cleanup function. Install only when the flag is enabled.
 */
export function installInputTracker(state, doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.addEventListener !== "function") return () => {};

  const captureFromTarget = (event) => {
    const target = event && event.target;
    if (target && target.classList && target.classList.contains("dsm-input")) return;
    const text = extractElementText(target);
    if (text) recordComposerText(state, text);
  };

  const captureFromSubmitAction = (event) => {
    if (event.type === "keydown" && event.key !== "Enter") return;
    captureFromTarget({ target: root.activeElement });
    const textareas = root.querySelectorAll ? root.querySelectorAll("textarea") : [];
    for (const ta of textareas) {
      if (ta && ta.classList && ta.classList.contains("dsm-input")) continue;
      const text = extractElementText(ta);
      if (text) recordComposerText(state, text);
    }
  };

  root.addEventListener("input", captureFromTarget, true);
  root.addEventListener("keydown", captureFromSubmitAction, true);
  root.addEventListener("pointerdown", captureFromSubmitAction, true);

  return () => {
    root.removeEventListener("input", captureFromTarget, true);
    root.removeEventListener("keydown", captureFromSubmitAction, true);
    root.removeEventListener("pointerdown", captureFromSubmitAction, true);
  };
}

/** True when the first message is being edited, from DOM evidence only. */
export function isEditingFirstMessageInDom(doc) {
  if (!doc || typeof doc.querySelector !== "function") return false;
  const firstMsg = doc.querySelector(".ds-message");
  if (!firstMsg || typeof firstMsg.contains !== "function") return false;
  const active = doc.activeElement;
  if (active && active.tagName === "TEXTAREA" && firstMsg.contains(active)) return true;
  if (firstMsg.querySelector && firstMsg.querySelector("textarea")) return true;
  const wrapper = firstMsg.parentElement;
  if (wrapper && wrapper !== doc.body) {
    const messageCount = wrapper.querySelectorAll
      ? wrapper.querySelectorAll(".ds-message").length
      : 0;
    if (messageCount <= 1) {
      if (active && active.tagName === "TEXTAREA" && wrapper.contains && wrapper.contains(active)) return true;
      return Boolean(wrapper.querySelector && wrapper.querySelector("textarea"));
    }
  }
  return false;
}

function normalizeTelemetrySpec(eventParams) {
  if (!eventParams || typeof eventParams !== "object") return null;
  if (typeof eventParams.promptLength === "number") {
    return {
      lengthField: "promptLength",
      expectedLen: eventParams.promptLength,
      sessionId: String(eventParams.chatSessionId || "default"),
      isEdit: eventParams.scene === "editMessage",
      messageId: eventParams.messageId,
    };
  }
  if (typeof eventParams.prompt_length === "number") {
    return {
      lengthField: "prompt_length",
      expectedLen: eventParams.prompt_length,
      sessionId: typeof eventParams.chat_session_id === "string" ? eventParams.chat_session_id : "",
      isEdit: Number(eventParams.is_edit_mode) === 1,
      messageId: undefined,
    };
  }
  return null;
}

function extractTelemetrySpec(value) {
  if (!value || typeof value !== "object" || !value.event_params) return null;
  if (value.event_name !== "chatCompletionApi" && value.event_name !== "send_button_click") return null;
  return normalizeTelemetrySpec(value.event_params);
}

/**
 * Preview what mutatePayload would do to `rawText`, without mutating
 * any persisted state: clone the minimal state shape, run the
 * mutation on a synthetic messages payload, and return the mutated
 * length, or null when nothing would change. Used only for telemetry
 * events that arrive before the completion request.
 */
export function previewMutatedLength(state, rawText, conversationId, doc) {
  try {
    // Clone the injection state so the preview cannot mark a chat as
    // injected or advance its turn count in the real store.
    let clonedInjectionState = null;
    try {
      clonedInjectionState = state.injectionState
        ? JSON.parse(JSON.stringify(state.injectionState))
        : null;
    } catch {
      clonedInjectionState = null;
    }
    const previewState = {
      config: state.config,
      sessionUserMsgCounts: {},
      injectionState: clonedInjectionState,
    };
    const payload = {
      messages: [{ role: "user", content: rawText }],
      conversation_id: conversationId,
    };
    const result = mutatePayload(payload, previewState);
    if (!result.changed) return null;
    const text = payload.messages[0] && payload.messages[0].content;
    return typeof text === "string" ? text.length : null;
  } catch {
    return null;
  }
}

/**
 * Return a telemetry object with its length field aligned, or the
 * original value unchanged when no confident match exists. Never
 * mutates the input; the caller decides whether to use the result.
 */
export function rewriteTelemetryValue(value, state, doc, nowMs = Date.now()) {
  const spec = extractTelemetrySpec(value);
  if (!spec) return value;
  if (!state || !state.config || !state.config.telemetryAlignmentEnabled) return value;

  const sync = ensureTelemetryState(state);
  const sessionId = spec.sessionId || "default";
  const expectedIsFirst = spec.isEdit
    ? (spec.messageId != null ? String(spec.messageId) === "1" : isEditingFirstMessageInDom(doc))
    : null;

  const prepared = findPrepared(sync, sessionId, spec.expectedLen, nowMs, expectedIsFirst)
    || (sessionId && sessionId !== "default"
      ? findPrepared(sync, "", spec.expectedLen, nowMs, expectedIsFirst)
      : null);
  let mutatedLength = prepared ? prepared.mutatedLength : null;

  if (mutatedLength === null) {
    const rawText = findMatchingComposerText(state, spec.expectedLen, nowMs);
    if (rawText !== null) {
      mutatedLength = previewMutatedLength(state, rawText, sessionId, doc);
    }
  }
  if (mutatedLength === null || mutatedLength === spec.expectedLen) return value;

  const copy = { ...value, event_params: { ...value.event_params, [spec.lengthField]: mutatedLength } };
  return copy;
}

/**
 * Install sendBeacon + JSON.stringify alignment. Idempotent per state.
 * Only call when telemetryAlignmentEnabled is true. Returns cleanup.
 */
export function patchTelemetry(state, doc) {
  const sync = ensureTelemetryState(state);
  if (sync.patched) return sync.cleanup || (() => {});
  sync.patched = true;

  const cleanups = [];
  const originalStringify = JSON.stringify;

  try {
    if (typeof JSON !== "undefined" && typeof JSON.stringify === "function") {
      JSON.stringify = function (value, replacer, space) {
        try {
          const rewritten = rewriteTelemetryValue(value, state, doc);
          if (rewritten !== value) return originalStringify.call(this, rewritten, replacer, space);
        } catch {
          // Fall through to the original behaviour on any error.
        }
        return originalStringify.call(this, value, replacer, space);
      };
      cleanups.push(() => {
        try { JSON.stringify = originalStringify; } catch { /* ignore */ }
      });
    }
  } catch {
    // JSON patching is best-effort; beacon patching below still applies.
  }

  try {
    if (typeof navigator !== "undefined" && navigator && typeof navigator.sendBeacon === "function") {
      const originalBeacon = navigator.sendBeacon.bind(navigator);
      const patchedBeacon = function (url, data) {
        try {
          if (typeof data === "string") {
            let parsed = null;
            try { parsed = JSON.parse(data); } catch { parsed = null; }
            const rewritten = parsed ? rewriteTelemetryValue(parsed, state, doc) : null;
            if (rewritten && rewritten !== parsed) {
              return originalBeacon(url, originalStringify(rewritten));
            }
          }
        } catch {
          // Fall through to the original call on any error.
        }
        return originalBeacon(url, data);
      };
      try {
        Object.defineProperty(navigator, "sendBeacon", { value: patchedBeacon, configurable: true, writable: true });
        cleanups.push(() => {
          try { Object.defineProperty(navigator, "sendBeacon", { value: originalBeacon, configurable: true, writable: true }); } catch { /* ignore */ }
        });
      } catch {
        // sendBeacon is not patchable in this browser; leave it alone.
      }
    }
  } catch {
    // Best-effort only.
  }

  const cleanup = () => {
    for (const fn of cleanups) {
      try { fn(); } catch { /* ignore */ }
    }
    sync.patched = false;
    sync.cleanup = null;
  };
  sync.cleanup = cleanup;
  return cleanup;
}

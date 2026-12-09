/**
 * Panel-visibility diagnostics (content script, console only).
 *
 * Logs selector names, tag names, and counts only. Never logs message
 * text, storage values, tokens, cookies, or headers. This exists so
 * Wahid can tell the two failure branches apart in DevTools:
 *  - panel/menu never appears (mounting / settings-integration fault), or
 *  - panel appears but memory is not injected (payload fault).
 *
 * Runs once on boot and once when the settings menu is (re-)checked.
 * It does not change the page.
 */

import { findComposerSelector, findMessageSelector, findMessageContainers } from "./selectors.js";

let loggedBoot = false;

export function logDiagnostics(phase) {
  try {
    const root = document.getElementById("dsm-root");
    const entry = document.querySelector(".dsm-settings-entry");
    const composerSelector = findComposerSelector(document);
    const messageSelector = findMessageSelector(document);
    const messageCount = findMessageContainers(document).length;
    console.info("[DSM] diagnostics", {
      phase: String(phase || "boot"),
      rootMounted: Boolean(root),
      settingsEntryPresent: Boolean(entry),
      composerSelector,
      messageSelector,
      messageCount,
      urlPath: location.pathname,
    });
  } catch {
    // Diagnostics must never break the extension.
  }
}

export function logBootDiagnosticsOnce() {
  if (loggedBoot) return;
  loggedBoot = true;
  logDiagnostics("boot");
}

/**
 * Composer / message selector fallback chain (content script).
 *
 * UNVERIFIED (Gate 0): every selector below is a source-based
 * assumption drawn from the mechanism reference and from this
 * codebase's existing selectors. None was confirmed against a live
 * DeepSeek DOM session. A desktop read-only inspection on 10 Dec 2026
 * (1366x591, already signed in, no message sent) verified only
 * accessible facts: the composer is a textbox named "Message DeepSeek",
 * empty, with DeepThink/Search toggles, an attach button (tooltip about
 * uploads), and a send button whose empty tooltip reads "Message is
 * empty"; user messages are right-aligned bubbles with Copy/Edit,
 * assistant messages are left-aligned with Copy/Regenerate/Like/
 * Dislike/Read aloud/share/Usage cost; the profile menu holds only
 * Download mobile app, Settings, Help & Feedback, Log out, and the
 * Settings tabs hold no native memory item. Tag names, id/class/data
 * attributes, endpoints, payload shapes, and storage names remain
 * UNVERIFIED because DevTools/console/network did not open in that
 * browser. The chain exists so a DeepSeek change degrades
 * to the next selector instead of failing silently, and diagnostics
 * report (selector + tag only, never text) which one matched.
 *
 * Order matters: the most specific, stable selector first, the most
 * generic last. Never rely on a single selector.
 */

export const COMPOSER_SELECTORS = [
  "textarea#chat-input",
  ".ds-textarea textarea",
  '[role="textbox"][contenteditable="true"]',
  '[role="textbox"]',
  'div[contenteditable="true"]',
  "textarea",
];

export const MESSAGE_SELECTORS = [
  ".ds-message",
  '[data-message-id]',
  '[class*="message"]',
  "article",
];

export const EDIT_SELECTORS = [
  'textarea[class*="edit"]',
  'textarea[class*="message"]',
  '[class*="edit"] textarea',
  '[class*="edit"] [contenteditable="true"]',
];

/** Return the first matching composer element, or null. */
export function findComposer(doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.querySelector !== "function") return null;
  for (const selector of COMPOSER_SELECTORS) {
    try {
      const el = root.querySelector(selector);
      if (el) return el;
    } catch {
      // Invalid selector on this page; try the next one.
    }
  }
  return null;
}

/** Return the selector that matched the composer, or null. */
export function findComposerSelector(doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.querySelector !== "function") return null;
  for (const selector of COMPOSER_SELECTORS) {
    try {
      if (root.querySelector(selector)) return selector;
    } catch {
      // Continue to the next selector.
    }
  }
  return null;
}

/** Return all message container elements for the first matching selector. */
export function findMessageContainers(doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.querySelectorAll !== "function") return [];
  for (const selector of MESSAGE_SELECTORS) {
    try {
      const nodes = root.querySelectorAll(selector);
      if (nodes && nodes.length > 0) return Array.from(nodes);
    } catch {
      // Continue to the next selector.
    }
  }
  return [];
}

/** Return the selector that matched message containers, or null. */
export function findMessageSelector(doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.querySelectorAll !== "function") return null;
  for (const selector of MESSAGE_SELECTORS) {
    try {
      if (root.querySelectorAll(selector).length > 0) return selector;
    } catch {
      // Continue to the next selector.
    }
  }
  return null;
}

/** All edit-box candidates, in fallback order. */
export function findEditBoxes(doc) {
  const root = doc || (typeof document !== "undefined" ? document : null);
  if (!root || typeof root.querySelectorAll !== "function") return [];
  const seen = new Set();
  const found = [];
  for (const selector of [...EDIT_SELECTORS, ...COMPOSER_SELECTORS]) {
    try {
      const nodes = root.querySelectorAll(selector);
      for (const node of nodes) {
        if (!seen.has(node)) {
          seen.add(node);
          found.push(node);
        }
      }
    } catch {
      // Continue to the next selector.
    }
  }
  return found;
}

/** Describe an element for diagnostics: selector + tag only, no text. */
export function describeElement(el, selector) {
  if (!el) return null;
  return {
    selector: selector || null,
    tag: el.tagName || null,
    id: el.id || null,
  };
}

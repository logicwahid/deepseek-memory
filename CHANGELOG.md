# Changelog

All notable changes to DeepSeek Memory are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.7.1] — 2026-12-10

### Fixed

- The **Memory & Skills** menu entry no longer shares DeepSeek's dropdown-option
  classes, so hovering it no longer also highlights DeepSeek's native
  **Settings** row. Pointer and mouse events on the entry are isolated from
  DeepSeek's delegated menu handling, and the entry is inserted as a direct
  child of the menu instead of potentially nesting inside another option.
- Settings dropdowns (injection frequency and language) now show a single
  chevron: the native `<select>` arrow is hidden with `appearance: none`,
  leaving only the custom chevron. Keyboard navigation and native select
  behaviour are unchanged.

## [1.7.0] — 2026-12-10

### Added

- Support for both chat payload forms: `messages` arrays and single `prompt`
  strings (including a `prompt` nested under `data` or `chat`).
- First-message edit detection via `message_id` / `parent_message_id`, so
  editing and resending the first message still applies the system prompt
  without duplicating it in the visible history. A later-message edit does
  not re-inject (except in `always` mode).
- System-prompt injection frequency setting: `first` (default), `always`,
  or `every_x` with a configurable interval, backed by per-chat injection
  state kept locally (capped at 50 chats) so a reload does not re-inject.
- Composer/message selector fallback chain
  (`textarea#chat-input` → `.ds-textarea textarea` → contenteditable
  textbox → generic `textarea`, with `.ds-message` for edit detection)
  instead of a single hard-coded selector.
- Panel-visibility diagnosis: a console-only `[DSM] diagnostics` boot line
  (selector/tag/counts only, no values), mount retry if the panel root is
  missing, and menu re-injection when DeepSeek re-renders the profile menu,
  with role-based and text-based fallbacks.

### Changed

- Telemetry-length alignment is implemented but kept last in priority and
  **off by default**, behind the `telemetryAlignmentEnabled` setting. Its
  ON path was not unit-tested and its live behaviour was not verified;
  leave it off unless testing with a harmless message.

### Verified

- Payload-mutator unit checks: 14/14 passed (first/second turn, prompt
  first-edit vs. later edit, history stripping, `every_x`, `always`,
  persisted state surviving a reload, flag-off and frequency defaults).
- Build passes; Manifest V3, permissions unchanged (`storage` and
  `https://chat.deepseek.com/*` only), no `eval` / `new Function` in the
  built bundles.
- Live test by the maintainer (10 Dec 2026): the **Memory & Skills** entry
  appeared in the profile menu and DeepSeek correctly recalled a saved
  name, confirming memory injection works against the live site. Live
  selectors, endpoints, payload shapes, and telemetry behaviour were not
  otherwise verified against a live session for this release.

## [1.6.0] and earlier

See the git history for changes before v1.7.0. v1.6.0 was the previous
released version; v1.7.0 is the first release updated against DeepSeek's
current chat page.

[1.7.1]: https://github.com/logicwahid/deepseek-memory/releases
[1.7.0]: https://github.com/logicwahid/deepseek-memory/releases

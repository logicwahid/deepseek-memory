# DeepSeek Memory

A browser extension that gives [DeepSeek](https://chat.deepseek.com) persistent memory and custom skills. Your memories and skills are stored only in your browser and injected into your own chat requests, so DeepSeek can remember who you are, what you are working on, and how you want it to respond — across conversations.

> Unofficial, community-driven project. Not affiliated with DeepSeek.

<img width="1366" height="640" alt="DeepSeek chat with the Memory & Skills menu open" src="https://github.com/user-attachments/assets/ead72b36-68c8-4548-ace7-8b5cff49264a" />

<img width="1366" height="643" alt="Memory & Skills settings panel" src="https://github.com/user-attachments/assets/25c8c3aa-7439-4845-8870-9315b5197261" />

## How it works

1. You add memories (facts, preferences, project context) and skills (custom instructions) in the panel.
2. When you send a message, the extension prepends them as a system prompt to that chat request. They never appear in the visible chat history.
3. Everything stays in `chrome.storage.local` on your machine. Nothing is sent to any server other than DeepSeek, as part of your own chat request.

## Features

- **Persistent memory** — key/value memories with two levels of importance: `always` for core identity and directives, and `called` for contextual projects and facts. Add, edit, delete, search, import, and export memories from the Memory tab.
- **Custom skills** — upload `.md` or `.json` skill files, enable or disable each one, and export or import your skill set from the Skills tab.
- **Injection frequency** — choose when the system prompt is injected: first message only (default), every message, or every N messages. Per-chat state is kept locally, so reloading a chat does not re-inject the prompt.
- **DeepSeek-native panel** — open **Memory & Skills** from DeepSeek's profile menu (or press `Alt+M`). The panel matches DeepSeek's own settings style, in light and dark themes.
- **Multi-language** — interface available in English, Bengali, Japanese, Russian, Turkish, and Simplified Chinese, with an option to follow DeepSeek's language automatically.
- **Experimental telemetry alignment (off by default)** — an opt-in setting that aligns separately sent prompt-length telemetry with the mutated payload. Leave it off unless you are testing it with a harmless message; see [CHANGELOG.md](CHANGELOG.md).

## Install

### Microsoft Edge (recommended)

Install from the Edge Add-ons Store:

**[DeepSeek Memory on Edge Store](https://microsoftedge.microsoft.com/addons/detail/deepseek-memory/cbcgjipiofodmhmhfgobniohnpjdlfoi)**

Store listings can lag behind this repository. For the latest version, use the unpacked install below.

### Chrome / other Chromium browsers

1. Download or clone this repository.
2. Go to `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `dist/` folder from this repository.
5. Open [chat.deepseek.com](https://chat.deepseek.com) and reload the page.

To update an unpacked install, pull the latest code, run `npm run build`, and reload the extension.

## Usage

1. Visit [chat.deepseek.com](https://chat.deepseek.com).
2. Open the profile menu (bottom-left, your name) and click **Memory & Skills**, or press `Alt+M`.
3. In the **Memory** tab, add a memory — for example, your name and what you work on. In the **Skills** tab, upload a skill file if you have one.
4. In the **Settings** tab, make sure **Persistent Memory** is on, then start a new chat. DeepSeek should now remember what you saved, without the saved text showing in the chat.

If the **Memory & Skills** entry does not appear in the profile menu, reload the page and try again. If the panel opens but DeepSeek does not seem to remember anything, check the browser console for a single `[DSM] diagnostics` line — it reports only which selector matched, with no message text or values — and open an issue with that line.

## Settings

| Setting | What it does |
| --- | --- |
| Persistent Memory | When on, saved memories and enabled skills are injected into your chats. |
| System prompt injection frequency | `First message only` (default), `Every message`, or `Every N messages` with a configurable interval. |
| Telemetry length alignment | Experimental, off by default. Only for testing; see above. |
| Sync locale / Language | Follow DeepSeek's language, or pick the panel language manually. |

## Privacy and security

- All memories and skills are stored locally via `chrome.storage.local`. No external servers, no tracking, no analytics.
- The extension requests only two permissions: `storage`, and access to `https://chat.deepseek.com/*`.
- It never reads, logs, or sends tokens, cookies, passwords, or storage values. Diagnostics log only element selectors and counts, never message text.
- Because the extension modifies chat requests in the page, keep it updated: DeepSeek can change its page markup or API at any time, and an outdated injection may silently stop working.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full history. The latest release is **v1.7.1**:

- Hovering **Memory & Skills** in DeepSeek's menu no longer also highlights the native **Settings** row.
- Settings dropdowns show a single chevron instead of two.

## Development

```bash
git clone https://github.com/logicwahid/deepseek-memory.git
cd deepseek-memory
npm install
npm run build
```

The build output goes to `dist/`. After each build, reload the extension from `chrome://extensions`.

## License

MIT — developed by [logicwahid](https://github.com/logicwahid).

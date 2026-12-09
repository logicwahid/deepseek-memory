/**
 * DeepSeek Settings Integration
 *
 * Injects a "Memory & Skills" entry into DeepSeek's native settings/user dropdown
 * (the menu that opens from the user/settings icon at the bottom of the sidebar or top of the page).
 * Clicking the entry dispatches a `dsm:open` event, which App.svelte
 * picks up to open our DSM drawer panel.
 *
 * Robust Multi-Language Support (fixes Issue #1):
 * - Checks comprehensive multi-lingual labels for "Download App", "Settings", and "Log out".
 * - Smart multi-tier fallback placement (after App Download, after Settings, or before Log out).
 * - Structural heuristics to ensure it only attaches to the user/settings dropdown.
 * - Dynamic entry label localization based on active language.
 */

const ENTRY_ID = "dsm-settings-entry";
const ENTRY_CLASS = "dsm-settings-entry";

import { logDiagnostics } from "../diagnostics.js";

// Multi-language keywords for the "Download mobile App" item
const APP_ANCHOR_KEYWORDS = [
  // English
  "download mobile app", "get app", "download app", "mobile app",
  // Japanese (Issue #1 fix)
  "モバイルアプリをダウンロード", "モバイルアプリ", "アプリを取得", "アプリのダウンロード", "アプリをダウンロード", "アプリ",
  // Chinese
  "下载手机 app", "下载移动端 app", "下载 app", "下载客户端", "下载手机", "移动端 app", "移动端", "手机 app",
  // Russian
  "скачать мобильное приложение", "скачать приложение", "мобильное приложение",
  // Turkish
  "mobil uygulamayı indir", "uygulamayı indirin", "uygulama indir", "mobil uygulama",
  // Spanish
  "descargar app móvil", "descargar aplicación", "obtener app", "app móvil",
  // French
  "télécharger l'application", "télécharger l'app", "application mobile",
  // German
  "mobile app herunterladen", "app herunterladen", "app holen",
  // Korean
  "모바일 앱 다운로드", "앱 다운로드", "모바일 앱", "앱 받기",
  // Bengali
  "মোবাইল অ্যাপ ডাউনলোড", "অ্যাপ ডাউনলোড", "মোবাইল অ্যাপ",
  // Portuguese & Italian
  "baixar aplicativo móvel", "baixar app", "scarica l'app", "app per dispositivi mobili"
];

// Multi-language keywords for "Settings" or "Profile"
const SETTINGS_ANCHOR_KEYWORDS = [
  "settings", "user settings", "preferences", "my profile", "profile", "account",
  "設定", "ユーザー設定", "環境設定", "マイプロフィール", "プロフィール", "アカウント",
  "设置", "系统设置", "偏好设置", "个人中心", "个人资料", "账号",
  "настройки", "параметры", "профиль", "аккаунт",
  "ayarlar", "tercihler", "profil", "hesap",
  "configuración", "ajustes", "perfil", "cuenta",
  "paramètres", "profil", "compte",
  "einstellungen", "profil", "konto",
  "설정", "환경설정", "프로필", "계정",
  "সেটিংস", "প্রোফাইল", "অ্যাকাউন্ট"
];

// Multi-language keywords for "Log out" / "Sign out" (we insert BEFORE logout)
const LOGOUT_ANCHOR_KEYWORDS = [
  "log out", "logout", "sign out", "signout",
  "ログアウト", "サインアウト",
  "退出登录", "退出",
  "выйти", "выход",
  "çıkış yap", "çıkış", "oturumu kapat",
  "cerrar sesión", "desconectar",
  "déconnexion",
  "abmelden", "ausloggen",
  "로그아웃",
  "লগআউট", "সাইনআউট"
];

// Keywords indicating this is a chat conversation context menu or model picker (DO NOT INJECT)
const EXCLUDED_MENU_KEYWORDS = [
  "rename", "delete", "pin", "unpin", "share",
  "重命名", "删除", "置顶", "分享",
  "名前の変更", "削除", "ピン留め", "共有",
  "переименовать", "удалить", "закрепить",
  "yeniden adlandır", "sil", "sabitle",
  "deepseek-v3", "deepseek-r1", "deepseek-chat"
];

// SVG icon (brain + bookmark glyph) sized for DeepSeek dropdown rows.
const ICON_SVG = `
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
     stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M9.5 2A2.5 2.5 0 0 0 7 4.5v.5a3 3 0 0 0-3 3v.5A2.5 2.5 0 0 0 2 11v2a2.5 2.5 0 0 0 2 2.5v.5a3 3 0 0 0 3 3v.5A2.5 2.5 0 0 0 9.5 22h5a2.5 2.5 0 0 0 2.5-2.5V19a3 3 0 0 0 3-3v-.5A2.5 2.5 0 0 0 22 13v-2a2.5 2.5 0 0 0-2-2.5V8a3 3 0 0 0-3-3v-.5A2.5 2.5 0 0 0 14.5 2h-5z"></path>
  <path d="M12 8v8"></path>
  <path d="M9 11h6"></path>
  <path d="M9 14h6"></path>
</svg>`;

let observerStarted = false;
let diagnosticsLogged = false;

function markInjected() {
  if (diagnosticsLogged) return;
  diagnosticsLogged = true;
  // Console only, selector/tag/counts only — no values. Lets Wahid
  // distinguish "menu never appears" from "menu appears, memory fails".
  logDiagnostics("settings-menu");
}

/**
 * Public API used by content/index.js — starts the integration once and only once.
 */
export function initSettingsIntegration() {
  if (observerStarted) return;
  observerStarted = true;

  // Run once on init in case the dropdown is already mounted.
  scanAndInject();

  // The profile menu is re-rendered on every open (desktop inspection,
  // 10 Dec 2026: the menu is a plain container of clickable text rows,
  // with no stable id/class/data attribute in the exposed tree), so a
  // one-time scan is not enough. Re-check after clicks too: React
  // renders the menu asynchronously after the click that opens it.
  let clickTimer = 0;
  document.addEventListener("click", () => {
    if (clickTimer) return;
    clickTimer = window.setTimeout(() => {
      clickTimer = 0;
      scanAndInject();
    }, 150);
  }, true);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.classList && (node.classList.contains("ds-dropdown-menu") || node.classList.contains("ds-dropdown"))) {
          injectEntry(node);
          continue;
        }
        const nested = node.querySelector && node.querySelector(".ds-dropdown-menu, .ds-dropdown, [role='menu'], [role='listbox']");
        if (nested) injectEntry(nested);
        // Fallback: a newly added subtree that itself looks like the
        // profile menu (Settings + Log out rows) even without a
        // recognised menu class. UNVERIFIED: text-based, fragile to
        // localisation; only used when no class-based menu matched.
        if (node.querySelector) {
          const text = (node.textContent || "").toLowerCase();
          if (text.includes("settings") && text.includes("log out") && !text.includes("rename")) {
            injectEntry(node);
          }
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Scan visible dropdowns once. Useful right after the content script boots.
 */
function scanAndInject() {
  const menus = document.querySelectorAll(".ds-dropdown-menu, .ds-dropdown, [role='menu'], [role='listbox']");
  menus.forEach((menu) => injectEntry(menu));
}

/**
 * Insert `entry` as a direct child of `menu`, next to the top-level
 * child that contains `anchor`. Inserting via `anchor.parentNode`
 * could nest our entry inside another menu option when DeepSeek
 * wraps options in a container, which also made hover state leak
 * into the neighbouring native row.
 */
function topLevelChild(menu, anchor) {
  let el = anchor;
  while (el && el.parentNode && el.parentNode !== menu) el = el.parentNode;
  return el && el.parentNode === menu ? el : anchor;
}

function insertEntryAfter(menu, anchor, entry) {
  const top = topLevelChild(menu, anchor);
  menu.insertBefore(entry, top.nextSibling);
}

function insertEntryBefore(menu, anchor, entry) {
  const top = topLevelChild(menu, anchor);
  menu.insertBefore(entry, top);
}

/**
 * Inject the DSM entry into a settings dropdown menu.
 */
function injectEntry(menu) {
  if (!menu || menu.querySelector("." + ENTRY_CLASS)) return;

  // UNVERIFIED: option selectors are source-based assumptions. The
  // desktop inspection (10 Dec 2026) exposed only clickable text rows
  // with no stable class/data attribute, so fall back to direct
  // children with short text when no recognised option matches.
  let options = Array.from(menu.querySelectorAll(".ds-dropdown-menu-option, [class*='dropdown-menu-option'], [role='menuitem'], [role='option']"));
  if (options.length === 0) {
    options = Array.from(menu.children || []).filter((el) => {
      const text = (el.textContent || "").trim();
      return text.length > 0 && text.length < 80;
    });
  }
  if (options.length === 0) return;

  // Check if this menu should be excluded (e.g. chat rename/delete menu or model selector)
  const allMenuText = options.map((opt) => (opt.textContent || "").toLowerCase()).join(" ");
  if (EXCLUDED_MENU_KEYWORDS.some((kw) => allMenuText.includes(kw))) {
    return;
  }

  // Multi-tier placement strategy:
  // Tier 1: Match "Download App" option -> insert right after it
  const appOption = findOptionMatching(options, APP_ANCHOR_KEYWORDS);
  if (appOption) {
    const entry = buildEntry();
    insertEntryAfter(menu, appOption, entry);
    markInjected();
    return;
  }

  // Tier 2: Match "Settings" or "Profile" option -> insert right after it
  const settingsOption = findOptionMatching(options, SETTINGS_ANCHOR_KEYWORDS);
  if (settingsOption) {
    const entry = buildEntry();
    insertEntryAfter(menu, settingsOption, entry);
    markInjected();
    return;
  }

  // Tier 3: Match "Log out" / "Sign out" option -> insert right BEFORE it
  const logoutOption = findOptionMatching(options, LOGOUT_ANCHOR_KEYWORDS);
  if (logoutOption) {
    const entry = buildEntry();
    insertEntryBefore(menu, logoutOption, entry);
    markInjected();
    return;
  }

  // Tier 4: Fallback heuristic — if menu has >= 2 options and is in a popover/dropdown,
  // insert before the last option (which is typically logout) or at the end
  if (options.length >= 2) {
    const lastOpt = options[options.length - 1];
    const entry = buildEntry();
    insertEntryBefore(menu, lastOpt, entry);
    markInjected();
  }
}

/**
 * Find an option element whose text or title contains any of the given keywords.
 */
function findOptionMatching(options, keywords) {
  for (const opt of options) {
    const text = (opt.textContent || "").toLowerCase().trim();
    if (keywords.some((kw) => text.includes(kw))) {
      return opt;
    }
  }
  return null;
}

/**
 * Determine the localized label for the dropdown menu entry.
 */
function getLocalizedMenuLabel() {
  const lang = (
    document.documentElement.lang ||
    navigator.language ||
    "en"
  ).toLowerCase();

  if (lang.startsWith("ja")) return "メモリー＆スキル";
  if (lang.startsWith("zh")) return "记忆与技能";
  if (lang.startsWith("ru")) return "Память и навыки";
  if (lang.startsWith("tr")) return "Hafıza ve Beceriler";
  if (lang.startsWith("bn")) return "মেমরি ও স্কিলস";
  if (lang.startsWith("es")) return "Memoria y Habilidades";
  if (lang.startsWith("fr")) return "Mémoire et Compétences";
  if (lang.startsWith("de")) return "Gedächtnis & Fähigkeiten";
  if (lang.startsWith("ko")) return "메모리 및 스킬";

  return "Memory & Skills";
}

/**
 * Build the menu option DOM node.
 *
 * Deliberately uses ONLY our own `dsm-settings-entry` class — never
 * DeepSeek's dropdown-option classes. Sharing DeepSeek's classes made
 * DeepSeek's own hover handling highlight the neighbouring native
 * "Settings" row as well when the pointer was over our entry. Our own
 * hover background is defined in content.css for `.dsm-settings-entry`
 * alone, and pointer/mouse events are stopped in the capture phase so
 * DeepSeek's delegated menu hover handling does not treat this entry
 * as one of its own options. CSS :hover still applies to this node
 * itself even when JS propagation is stopped.
 */
function buildEntry() {
  const opt = document.createElement("div");
  opt.id = ENTRY_ID;
  opt.className = ENTRY_CLASS;
  opt.setAttribute("role", "menuitem");
  opt.setAttribute("tabindex", "0");

  const icon = document.createElement("div");
  icon.className = "dsm-settings-entry__icon";
  icon.innerHTML = ICON_SVG;

  const label = document.createElement("div");
  label.className = "dsm-settings-entry__label";
  label.textContent = getLocalizedMenuLabel();

  opt.appendChild(icon);
  opt.appendChild(label);

  // Keep DeepSeek's delegated hover/focus handling off this entry:
  // without this, hovering our row could also highlight a native row.
  // Capture phase, before any ancestor listener runs. Click handling
  // below is separate and unchanged in behaviour.
  for (const type of ["mouseover", "mouseout", "pointerover", "pointerout", "focusin", "focusout"]) {
    opt.addEventListener(type, (e) => e.stopPropagation(), true);
  }

  opt.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    // Close the DeepSeek dropdown by clicking the body — lets React unmount it
    // naturally without ripping nodes out of the virtual DOM.
    document.body.click();

    // Ask App.svelte to open the settings modal.
    window.dispatchEvent(new CustomEvent("dsm:open"));
  });

  return opt;
}
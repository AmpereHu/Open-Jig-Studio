// Open Jig Studio — i18n runtime.
// All user-facing strings live in js/locales/<code>.js; see js/locales/index.js
// for the registry and how to add a language. Static markup uses
// data-i18n="key" (text) and data-i18n-attr="title:key;aria-label:key";
// dynamic rendering calls t(key, {0: value}) with {0}-style placeholders.
import { FALLBACK_LOCALE, LOCALES, localeByCode, localeForBrowser } from './locales/index.js';
import { $, S, hooks } from './state.js';

export function currentLocale() { return localeByCode(S.locale).code; }
function interpolate(str, params) {
  if (!params) return str;
  return str.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
}
// Translate in a specific locale; fallback chain: locale -> zh-TW -> key.
export function tIn(code, key, params) {
  const loc = localeByCode(code);
  const fb = localeByCode(FALLBACK_LOCALE);
  const str = loc.messages[key] ?? fb.messages[key] ?? key;
  return interpolate(str, params);
}
export function t(key, params) { return tIn(S.locale, key, params); }
// Join items with the locale's list separator (、 / , ); unique=true drops duplicates.
// For other punctuation assembled in code use t('punct.open'|'close'|'comma'|'colon'|'period'|'clauseSep').
export function listJoin(items, unique = false) {
  return (unique ? [...new Set(items)] : items).join(t('punct.listSep'));
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-attr]').forEach(el => {
    el.dataset.i18nAttr.split(';').forEach(pair => {
      const i = pair.indexOf(':');
      if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
    });
  });
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('meta.description'));
}

export function setLocale(code, opts = {}) {
  const loc = localeByCode(code);
  S.locale = loc.code;
  document.documentElement.lang = loc.htmlLang;
  document.title = t('html.023');
  const sel = $('#langSelect');
  if (sel && sel.value !== loc.code) sel.value = loc.code;
  applyI18n(document);
  if (!opts.silent) {
    try { localStorage.setItem('open-jig-studio-locale', loc.code); } catch (e) { /* file:// may block storage */ }
  }
  hooks.localeChange();
  if (!opts.noRefresh) hooks.refresh();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initI18n(){
  // language selector, generated from the registry
  const langSel = $('#langSelect');
  langSel.innerHTML = LOCALES.map(l => '<option value="' + l.code + '">' + l.label + '</option>').join('');
  langSel.value = currentLocale();
  langSel.onchange = () => setLocale(langSel.value);
  // start in the language the user picked, else follow the browser; that guess is not stored
  let stored = null;
  try { stored = localStorage.getItem('open-jig-studio-locale'); } catch (e) { /* ignore */ }
  setLocale(stored || localeForBrowser(navigator.languages || [navigator.language || '']), { silent: true, noRefresh: true });
}

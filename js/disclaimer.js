// Open Jig Studio — disclaimer modal and first-visit consent gate.
//
// The disclaimer text is rendered from locale messages (disclaimer.001–019),
// with a language tab per entry in js/locales/index.js.
//
// Consent gate: on first visit — or after CONSENT_VERSION is bumped — the same
// modal opens in "gate" mode. The close button, Esc and backdrop click are
// disabled and the rest of the page is inert until the user ticks the
// personal / non-commercial checkbox and accepts. Acceptance is stored in
// localStorage; where storage is blocked (some file:// setups) the gate simply
// asks again on the next load.
import { LOCALES, localeByCode } from './locales/index.js';
import { $, $$, S } from './state.js';
import { setLocale, tIn } from './i18n.js';

// Bump when the disclaimer or usage terms change materially: every user is asked again.
export const CONSENT_VERSION = '1';
const CONSENT_STORAGE_KEY = 'open-jig-studio-consent';

// [tag, className, messageKey] — one entry per rendered block.
const DISC_STRUCTURE = [
  ['p', 'disc-lead', 'disclaimer.001'], ['h3', '', 'disclaimer.002'], ['p', '', 'disclaimer.003'],
  ['h3', '', 'disclaimer.004'], ['p', '', 'disclaimer.005'], ['h3', '', 'disclaimer.006'],
  ['p', '', 'disclaimer.007'], ['h3', '', 'disclaimer.008'], ['p', '', 'disclaimer.009'],
  ['h3', '', 'disclaimer.010'], ['p', '', 'disclaimer.011'], ['h3', '', 'disclaimer.012'],
  ['p', '', 'disclaimer.013'], ['h3', '', 'disclaimer.014'], ['p', '', 'disclaimer.015'],
  ['h3', '', 'disclaimer.016'], ['p', '', 'disclaimer.017'], ['h3', '', 'disclaimer.018'],
  ['p', '', 'disclaimer.019'],
];
const ATTRIBUTION_HANDLE = '@gomiaru';
const ATTRIBUTION_URL = 'https://x.com/gomiaru';

let discLang = null;
let gateMode = false;

/* ---------- rendering ---------- */
// Text node(s) for one message, with the data author's handle turned into a link.
function appendWithAttribution(el, text) {
  text.split(ATTRIBUTION_HANDLE).forEach((part, j) => {
    if (j > 0) {
      const a = document.createElement('a');
      a.href = ATTRIBUTION_URL; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = ATTRIBUTION_HANDLE;
      el.appendChild(a);
    }
    el.appendChild(document.createTextNode(part));
  });
}

export function renderDisclaimer(code) {
  discLang = localeByCode(code).code;
  const box = $('#discContent');
  if (box) {
    box.lang = localeByCode(discLang).htmlLang;
    box.replaceChildren(...DISC_STRUCTURE.map(([tag, cls, key]) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      appendWithAttribution(el, tIn(discLang, key));
      return el;
    }));
  }
  const tabs = $('#discTabs');
  if (tabs) {
    tabs.innerHTML = LOCALES.map(l =>
      '<button role="tab" data-disc-lang="' + l.code + '" aria-selected="' +
      String(l.code === discLang) + '" class="' + (l.code === discLang ? 'on' : '') + '">' +
      l.label + '</button>').join('');
    tabs.querySelectorAll('[data-disc-lang]').forEach(b => {
      b.onclick = () => { renderDisclaimer(b.dataset.discLang); const body = $('#discBody'); if (body) body.scrollTop = 0; };
    });
  }
  // Consent footer follows the tab language so a first-time visitor can read it in their own language.
  const foot = $('#discFoot');
  if (foot) {
    foot.lang = localeByCode(discLang).htmlLang;
    $('#consentNote').textContent = tIn(discLang, 'consent.001');
    $('#consentLabel').textContent = tIn(discLang, 'consent.002');
    $('#consentAccept').textContent = tIn(discLang, 'consent.003');
  }
}

/* ---------- open / close ---------- */
// While the modal is open everything else on the page is inert (no focus, no clicks).
function setBackgroundInert(on) {
  Array.from(document.body.children).forEach(el => {
    if (el.id === 'discOverlay' || el.id === 'toast' || el.tagName === 'SCRIPT') return;
    el.inert = on;
  });
}

export function openDisclaimer(opts = {}) {
  gateMode = !!opts.gate;
  S.discLastFocus = document.activeElement;
  renderDisclaimer(S.locale);
  $('#discClose').hidden = gateMode;
  $('#discFoot').hidden = !gateMode;
  if (gateMode) { $('#consentCheck').checked = false; $('#consentAccept').disabled = true; }
  $('#discOverlay').classList.add('open');
  setBackgroundInert(true);
  S.discOpen = true;
  (gateMode ? $('#consentCheck') : $('#discClose')).focus();
}

export function closeDisclaimer() {
  if (gateMode) return; // the consent gate closes only through acceptConsent()
  $('#discOverlay').classList.remove('open');
  setBackgroundInert(false);
  S.discOpen = false;
  if (S.discLastFocus && S.discLastFocus.focus) S.discLastFocus.focus();
}

/* ---------- consent gate ---------- */
export function hasConsent() {
  try { return localStorage.getItem(CONSENT_STORAGE_KEY) === CONSENT_VERSION; }
  catch (e) { return false; }
}

function acceptConsent() {
  if (!$('#consentCheck').checked) return;
  try { localStorage.setItem(CONSENT_STORAGE_KEY, CONSENT_VERSION); } catch (e) { /* storage blocked: ask again next load */ }
  const chosen = discLang;
  gateMode = false;
  closeDisclaimer();
  // A visitor who switched the disclaimer tab on first entry gets that UI language.
  if (chosen && chosen !== S.locale) setLocale(chosen);
}

// Called once from app.js after the app has initialised.
export function initConsentGate() {
  if (!hasConsent()) openDisclaimer({ gate: true });
}

/* ---------- wiring ---------- */

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initDisclaimer(){
  $$('.js-open-disclaimer').forEach(b => b.onclick = () => openDisclaimer());
  $('#discClose').onclick = closeDisclaimer;
  $('#discOverlay').addEventListener('click', e => { if (e.target.id === 'discOverlay') closeDisclaimer(); });
  $('#consentCheck').onchange = e => { $('#consentAccept').disabled = !e.target.checked; };
  $('#consentAccept').onclick = acceptConsent;
  document.addEventListener('keydown', e => {
    if (S.discOpen && e.key === 'Escape') closeDisclaimer();
  });
}

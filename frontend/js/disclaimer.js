// Open Jig Studio — disclaimer modal and first-visit consent gate.
//
// The disclaimer text is rendered from locale messages (disclaimer.001–025; 020–021, built-in chassis, and 024–025, exact cuts, come right after the DXF section;
// 022–023, the maintainer's request, right after the licence and use section),
// with a language tab per entry in js/locales/index.js.
//
// Consent gate: on first visit — or after CONSENT_VERSION is bumped — the same
// modal opens in "gate" mode. The close button, Esc and backdrop click are
// disabled and the rest of the page is inert until the user ticks the
// read-and-understood checkbox and accepts. Acceptance is stored in
// localStorage; where storage is blocked (some file:// setups) the gate simply
// asks again on the next load.
import { LOCALES, localeByCode } from './locales/index.js';
import { $, $$, S, closeModal, openModal } from './state.js';
import { setLocale, tIn } from './i18n.js';

// Bump when the disclaimer or usage terms change materially: every user is asked again.
export const CONSENT_VERSION = '4';
const CONSENT_STORAGE_KEY = 'open-jig-studio-consent';

// [tag, className, messageKey] — one entry per rendered block.
const DISC_STRUCTURE = [
  ['p', 'disc-lead', 'disclaimer.001'], ['h3', '', 'disclaimer.002'], ['p', '', 'disclaimer.003'],
  ['h3', '', 'disclaimer.004'], ['p', '', 'disclaimer.005'], ['h3', '', 'disclaimer.020'],
  ['p', '', 'disclaimer.021'], ['h3', '', 'disclaimer.024'], ['p', '', 'disclaimer.025'], ['h3', '', 'disclaimer.006'],
  ['p', '', 'disclaimer.007'], ['h3', '', 'disclaimer.008'], ['p', '', 'disclaimer.009'],
  ['h3', '', 'disclaimer.010'], ['p', '', 'disclaimer.011'], ['h3', '', 'disclaimer.022'],
  ['p', '', 'disclaimer.023'], ['h3', '', 'disclaimer.012'],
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
export function openDisclaimer(opts = {}) {
  gateMode = !!opts.gate;
  renderDisclaimer(S.locale);
  $('#discClose').hidden = gateMode;
  $('#discFoot').hidden = !gateMode;
  if (gateMode) { $('#consentCheck').checked = false; $('#consentAccept').disabled = true; }
  openModal($('#discOverlay'), gateMode ? $('#consentCheck') : $('#discClose'));
}

export function closeDisclaimer() {
  if (gateMode) return; // the consent gate closes only through acceptConsent()
  closeModal($('#discOverlay'));
}

/* ---------- consent gate ---------- */
export function hasConsent() {
  try { return localStorage.getItem(CONSENT_STORAGE_KEY) === CONSENT_VERSION; }
  catch (e) { return false; }
}

// The gate is open: nothing may be done in the app before the user has agreed.
export function consentAsked() { return gateMode; }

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
    if (e.key === 'Escape' && S.modalOpen === $('#discOverlay')) closeDisclaimer();
  });
}

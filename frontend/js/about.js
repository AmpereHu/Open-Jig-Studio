// Open Jig Studio — about dialog: running version, source repository, author contact.
// The content is static markup in index.html; only the version and its tag link are filled in here.
import { $, bindModal } from './state.js';
import { APP_VERSION } from './version.js';

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initAbout(){
  const link = $('#aboutVersion');
  $('#aboutBtnVer').textContent = link.textContent = APP_VERSION;
  link.href = $('#aboutRepo').href + '/releases/tag/' + APP_VERSION;
  bindModal($('#aboutBtn'), $('#aboutOverlay'), $('#aboutClose'));
}

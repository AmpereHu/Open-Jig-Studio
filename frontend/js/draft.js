// Open Jig Studio — the draft: the design on the board, kept in this browser so that a reload, or a phone that drops the tab, does not lose it.
import { designData, loadDesign, settingsData } from './exporters.js';
import { DESIGN_LISTS, S, toast } from './state.js';
import { t } from './i18n.js';

/* One draft, in the form of a project file. The undo history is not part of it. With the app open in
   two tabs the last change wins: a tab writes only when its own design changed. */
const DRAFT_STORE='open-jig-studio-draft';
let draftOn=false,draftTimer=0,draftSaved='',draftFailed=false; // off until the stored draft has been read
function draftText(){
  const meta=S.projectMeta,empty=!meta.name&&!meta.notes&&!S.jigSet.pieces.length&&DESIGN_LISTS.every(d=>!S[d.key].length);
  return empty?'':JSON.stringify({design:designData(),settings:settingsData(),meta});
}
function saveDraft(){
  clearTimeout(draftTimer);
  const text=draftOn?draftText():draftSaved;
  if(text===draftSaved)return;
  try{
    if(text)localStorage.setItem(DRAFT_STORE,text);else localStorage.removeItem(DRAFT_STORE);
    draftSaved=text;
  }catch(e){ // storage blocked or full: say so once, or the user counts on it
    if(!draftFailed)toast(t('draft.failed'),6000);
    draftFailed=true;
  }
}
// Called on every refresh; writes once the changes pause.
export function queueDraft(){if(!draftOn)return;clearTimeout(draftTimer);draftTimer=setTimeout(saveDraft,400);}
export function restoreDraft(){
  let text=null;
  try{text=localStorage.getItem(DRAFT_STORE);}catch(e){/* storage blocked: saveDraft() reports it */}
  if(text)try{
    const data=JSON.parse(text),meta=data.meta||{},str=v=>typeof v==='string'?v:'';
    const lost=loadDesign(data.design,data.settings||{},{name:str(meta.name).slice(0,60),notes:str(meta.notes).slice(0,500),
      createdAt:str(meta.createdAt)||null,modifiedAt:str(meta.modifiedAt)||null});
    toast(t('draft.restored')+lost,lost?8000:4000);
  }catch(err){console.error('Open Jig Studio: the draft could not be read',err);}
  draftOn=true;draftSaved=draftText();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initDraft(){
  // fields that write into the design without a refresh
  ['input','change'].forEach(type=>document.addEventListener(type,queueDraft));
  // the last moment a phone gives a page it is about to drop
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveDraft();});
  window.addEventListener('pagehide',saveDraft);
}

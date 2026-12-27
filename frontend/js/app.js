// Open Jig Studio — entry point: color themes, page-wide shortcuts, init. Imports all feature modules.
import { initBuildGuide } from './build-guide.js';
import { $, $$, S, hooks, initHistoryButtons, isTypingTarget, syncUndoBtns, toast } from './state.js';
import { initI18n, t } from './i18n.js';
import { draw, fitView, initCanvas, nudgeSelection, refresh, renderLibrary, resizeCanvas } from './canvas2d.js';
import { initLayout } from './layout.js';
import { currentPage, initPages } from './pages.js';
import { initToolBar } from './tool-bar.js';
import { initGuideLines, penStepBack, renderCutModeHint, setTool } from './guide-lines.js';
import { initFitTools } from './fit-tools.js';
import { initChassis } from './chassis.js';
import { initSlots } from './slots.js';
import { initJigSet } from './jig-set.js';
import { initPlateItems } from './plate-items.js';
import { initExporters, saveProject } from './exporters.js';
import { initDraft, restoreDraft } from './draft.js';
import { initStlExport } from './stl-export.js';
import { initGizmo } from './gizmo.js';
import { initMove3D, nudge3D } from './move3d.js';
import { initOutline3D } from './outline3d.js';
import { initClear3D } from './clear3d.js';
import { initPocket3D } from './pocket3d.js';
import { initTree3D } from './tree3d.js';
import { initTools3D } from './tools3d.js';
import { initMeasure3D } from './measure3d.js';
import { initCoils } from './coils.js';
import { initMotion2D } from './motion2d.js';
import { initMotion3D } from './motion3d.js';
import { initScrews3D } from './screws3d.js';
import { initRollers3D } from './rollers3d.js';
import { initBrakes } from './brakes.js';
import { initBrakes3D } from './brakes3d.js';
import { initSpringDialog } from './spring-dialog.js';
import { initCornerPanel } from './corner-panel.js';
import { initTrackEditor } from './track-editor.js';
import { build3D, initView3D, loadThree } from './view3d.js';
import { initConsentGate, initDisclaimer } from './disclaimer.js';
import { initAbout } from './about.js';
import { initAlignPanel } from './align-panel.js';
import { initAgentLink } from './agent-link.js';

/* ---------- color themes ---------- */
export const THEME_META={
  slate:{scheme:'dark'}, forest:{scheme:'dark'}, plum:{scheme:'dark'},
  paper:{scheme:'light'}, mist:{scheme:'light'}, classic:{scheme:'dark'}
};
const THEME_STORE='open-jig-studio-theme';

export const CV={};
export function refreshCanvasColors(){
  const cs=getComputedStyle(document.documentElement),v=n=>cs.getPropertyValue(n).trim();
  CV.mat=v('--mat');CV.gridMinor=v('--cv-grid-minor');CV.gridMajor=v('--cv-grid-major');
  CV.axis=v('--cv-axis');CV.front=v('--cv-front');CV.rear=v('--cv-rear');
  CV.jigFill=v('--cv-jig-fill');CV.jigStroke=v('--cv-jig-stroke');CV.plateStroke=v('--cv-plate-stroke');
  CV.holeRim=v('--cv-hole-rim');CV.curve=v('--cv-curve');CV.labelBg=v('--cv-label-bg');
  CV.sel=v('--cv-sel');CV.selBox=v('--cv-sel-box');CV.pillAccent=v('--cv-pill-accent');
  CV.keep=v('--cv-keep');CV.keepPill=v('--cv-keep-pill');
  CV.remove=v('--cv-remove');CV.removeInk=v('--cv-remove-ink');CV.removeRGB=v('--cv-remove-rgb');
  CV.removeFill=v('--cv-remove-fill');CV.removeFillStrong=v('--cv-remove-fill-strong');CV.removeLine=v('--cv-remove-line');
  CV.warn=v('--cv-warn');CV.warnFill=v('--cv-warn-fill');
  CV.cutout=v('--cv-cutout');CV.cutoutStrong=v('--cv-cutout-strong');CV.machineStrong=v('--cv-machine-strong');
  CV.pillNeutral=v('--cv-pill-neutral');CV.chassis=v('--cv-chassis');CV.chassis3d=v('--cv-chassis3d');CV.tire3d=v('--cv-tire3d');
  CV.glBg=v('--cv-gl-bg');CV.glGrid1=v('--cv-gl-grid1');CV.glGrid2=v('--cv-gl-grid2');
  CV.jig3d=v('--cv-jig3d');CV.jig3dSide=v('--cv-jig3d-side');
}
export function applyTheme(name,silent=false){
  if(!THEME_META[name])name='slate';
  S.currentTheme=name;
  document.documentElement.dataset.theme=name;
  const meta=document.querySelector('meta[name="color-scheme"]');
  if(meta)meta.setAttribute('content',THEME_META[name].scheme);
  $('meta[name="theme-color"]').content=getComputedStyle(document.documentElement).getPropertyValue('--topbar').trim(); // the bar of the phone above the app
  $$('#themeMenu [data-theme-choice]').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.themeChoice===name)));
  refreshCanvasColors();
  draw();
  if(S.gl){
    S.gl.scene.background.set(CV.glBg);
    if(S.gl.scene.fog)S.gl.scene.fog.color.set(CV.glBg);
    if(S.gl.frame)S.gl.frame.material.color.set(CV.remove);
    if(S.gl.grid){
      const old=S.gl.grid;
      const grid=new THREE.GridHelper(400,40,new THREE.Color(CV.glGrid1),new THREE.Color(CV.glGrid2));
      grid.rotation.copy(old.rotation);grid.position.copy(old.position);
      grid.material.transparent=true;grid.material.opacity=0.55;
      S.gl.scene.remove(old);old.geometry.dispose();old.material.dispose();
      S.gl.scene.add(grid);S.gl.grid=grid;
    }
    if($('#glOverlay').classList.contains('open'))build3D();
  }
  if(!silent)toast(t('theme.switched', { 0: t('theme.'+name) }));
}
function initThemeMenu(){
  $$('#themeMenu [data-theme-choice]').forEach(b=>b.onclick=()=>{
    applyTheme(b.dataset.themeChoice);
    try{localStorage.setItem(THEME_STORE,S.currentTheme);}catch(e){/* storage blocked: this visit only */}
  });
}
function storedTheme(){try{return localStorage.getItem(THEME_STORE);}catch(e){return null;}}

/* List rows drawn as <div role="button"> (they hold their own buttons, so they cannot be a
   <button>): Enter and Space activate them like a button, and focus moves to the row that the
   click re-rendered so keyboard users stay in place. */
function onRowKey(e){
  const el=e.target;
  if(S.modalOpen||(e.key!=='Enter'&&e.key!==' ')||!(el instanceof HTMLElement))return;
  if(el.getAttribute('role')!=='button'||el.tagName==='BUTTON')return;
  e.preventDefault();
  const key=Array.from(el.attributes).find(a=>a.name.startsWith('data-'));
  el.click();
  if(key){const again=document.querySelector('['+key.name+'="'+CSS.escape(key.value)+'"]');if(again)again.focus();}
}

/* ---------- page-wide shortcuts ----------
   Ctrl/Cmd+S saves the project, Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z (or Ctrl+Y) undo and redo, and the
   arrow keys move the selected plate or object by the step of its panel. Text fields keep their own keys. */
const ARROW_DIRS={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
function onShortcut(e){
  if(S.modalOpen||currentPage()==='export'||e.defaultPrevented||e.altKey)return;
  const key=e.key.toLowerCase(),overlay=!!$('.overlay.open');
  if(e.ctrlKey||e.metaKey){
    if(key==='s'&&!e.shiftKey){e.preventDefault();saveProject(false);return;} // not the browser's "save page"
    if(isTypingTarget(e.target)||S.drag)return;
    if(key==='z'){e.preventDefault();$(e.shiftKey?'#redoBtn':'#undoBtn').click();}
    else if(key==='y'&&!e.shiftKey){e.preventDefault();$('#redoBtn').click();}
    return;
  }
  // only while nothing has the focus, so that arrows still scroll panels and move between tabs
  const dir=ARROW_DIRS[e.key];
  if(!dir||S.drag||S.pages.length&&currentPage()!=='view3d'||document.activeElement!==document.body)return;
  if(overlay?nudge3D(dir[0],dir[1],!e.repeat):S.tool==='move'&&nudgeSelection(dir[0],dir[1],!e.repeat))e.preventDefault();
}

/* ---------- init ---------- */
function initShell(){
  document.addEventListener('keydown',onRowKey);
  document.addEventListener('keydown',onShortcut);
}
/* Every module binds its own controls in its init function; none touches the page while it is
   being evaluated. A module that fails (say, an element id that no longer exists) is reported
   and the others still start. The locale comes first so the rest renders in the right language. */
[['i18n',initI18n],['pages',initPages],['layout',initLayout],['tool bar',initToolBar],['history',initHistoryButtons],['canvas',initCanvas],['guide lines',initGuideLines],
  ['fit tools',initFitTools],['chassis',initChassis],['align panel',initAlignPanel],['slots',initSlots],['plate items',initPlateItems],['jig set',initJigSet],['exporters',initExporters],['draft',initDraft],
  ['STL export',initStlExport],['3D view',initView3D],['moving in 3D',initMove3D],['outline in 3D',initOutline3D],['clearance in 3D',initClear3D],['pockets in 3D',initPocket3D],['tools in 3D',initTools3D],['measuring in 3D',initMeasure3D],['springs',initSpringDialog],['screws in 3D',initScrews3D],['rollers in 3D',initRollers3D],['brakes',initBrakes],['brakes in 3D',initBrakes3D],['motion in 3D',initMotion3D],['motion in 2D',initMotion2D],['springs on the plates',initCoils],['tree in 3D',initTree3D],['axis gizmo',initGizmo],['disclaimer',initDisclaimer],['about',initAbout],
  ['build guide',initBuildGuide],['cornering',initCornerPanel],['track editor',initTrackEditor],['theme menu',initThemeMenu],['shell',initShell]].forEach(([name,init])=>{
  try{init();}catch(err){console.error('Open Jig Studio: '+name+' failed to start',err);}
});
hooks.refresh=refresh;
hooks.undoDraft=penStepBack;
hooks.localeChange=()=>{ renderLibrary(); renderCutModeHint(); };
applyTheme(storedTheme(),true);
hooks.localeChange();
setTool('move');
refresh();
restoreDraft();
new ResizeObserver(()=>resizeCanvas()).observe($('#canvasWrap'));
resizeCanvas();fitView();
syncUndoBtns();
initConsentGate();
initAgentLink();
loadThree(); // in the background: the 3D view and STL export are ready sooner

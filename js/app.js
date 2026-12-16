// Open Jig Studio — entry point: color themes, mobile panels, init. Imports all feature modules.
import { $, $$, S, hooks, initHistoryButtons, syncUndoBtns, toast } from './state.js';
import { initI18n, t } from './i18n.js';
import { draw, fitView, initCanvas, refresh, renderLibrary, resizeCanvas } from './canvas2d.js';
import { announceTool, initGuideLines, penStepBack, renderCutModeHint, setTool } from './guide-lines.js';
import { initFitTools } from './fit-tools.js';
import { initChassis } from './chassis.js';
import { initChassisFormat } from './chassis-format.js';
import { initSlots } from './slots.js';
import { initJigSet } from './jig-set.js';
import { initPlateItems } from './plate-items.js';
import { initExporters } from './exporters.js';
import { initNesting, openNest } from './nesting.js';
import { build3D, initView3D, loadThree, open3D } from './view3d.js';
import { initConsentGate, initDisclaimer } from './disclaimer.js';
import { initAbout } from './about.js';

/* ---------- mobile nav / panels ---------- */
export function closePanels(){$('#libPanel').classList.remove('open');$('#editPanel').classList.remove('open');}
function onNavButton(b){
  const nav=b.dataset.nav;
  if(nav==='nest'){closePanels();openNest();return;}
  if(nav==='3d'){closePanels();open3D();return;}
  if(nav==='lib'){
    const open=$('#libPanel').classList.contains('open');
    closePanels();if(!open)$('#libPanel').classList.add('open');
    $$('#bottomNav button').forEach(x=>x.classList.toggle('on',x===b&&!open));
    return;
  }
  const wasOpen=$('#editPanel').classList.contains('open');
  const sameTool=S.tool===nav;
  setTool(nav);
  closePanels();
  if(!(wasOpen&&sameTool))$('#editPanel').classList.add('open');
  announceTool(nav); // after the panel opened: a hidden panel can neither scroll nor animate
}



/* ---------- color themes ---------- */
export const THEME_META={
  slate:{scheme:'dark'}, forest:{scheme:'dark'}, plum:{scheme:'dark'},
  paper:{scheme:'light'}, mist:{scheme:'light'}, classic:{scheme:'dark'}
};
export function themeName(name){ return t('theme.'+name); }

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
  CV.pillNeutral=v('--cv-pill-neutral');CV.chassis=v('--cv-chassis');
  CV.glBg=v('--cv-gl-bg');CV.glGrid1=v('--cv-gl-grid1');CV.glGrid2=v('--cv-gl-grid2');
  CV.jig3d=v('--cv-jig3d');CV.jig3dSide=v('--cv-jig3d-side');
}
export function applyTheme(name,silent=false){
  if(!THEME_META[name])name='slate';
  S.currentTheme=name;
  document.documentElement.dataset.theme=name;
  const meta=document.querySelector('meta[name="color-scheme"]');
  if(meta)meta.setAttribute('content',THEME_META[name].scheme);
  const label=$('#themeBtnLabel');if(label)label.textContent=themeName(name);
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
  if(!silent)toast(t('theme.switched', { 0: themeName(name) }));
}
function initThemeMenu(){
  const btn=$('#themeBtn'),menu=$('#themeMenu');
  const close=()=>{menu.classList.remove('open');btn.setAttribute('aria-expanded','false');};
  btn.onclick=e=>{e.stopPropagation();const open=menu.classList.toggle('open');btn.setAttribute('aria-expanded',String(open));
    if(open)menu.style.top=(btn.getBoundingClientRect().bottom+6)+'px';};
  menu.addEventListener('click',e=>e.stopPropagation());
  $$('#themeMenu [data-theme-choice]').forEach(b=>b.onclick=()=>{applyTheme(b.dataset.themeChoice);close();btn.focus();});
  document.addEventListener('click',e=>{if(!menu.contains(e.target)&&e.target!==btn)close();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.classList.contains('open')){close();btn.focus();}});
}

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

/* ---------- init ---------- */
function initShell(){
  $$('#bottomNav button').forEach(b=>b.onclick=()=>onNavButton(b));
  document.addEventListener('keydown',onRowKey);
}
/* Every module binds its own controls in its init function; none touches the page while it is
   being evaluated. A module that fails (say, an element id that no longer exists) is reported
   and the others still start. The locale comes first so the rest renders in the right language. */
[['i18n',initI18n],['history',initHistoryButtons],['canvas',initCanvas],['guide lines',initGuideLines],
  ['fit tools',initFitTools],['chassis',initChassis],['chassis format',initChassisFormat],['slots',initSlots],['plate items',initPlateItems],['jig set',initJigSet],['exporters',initExporters],
  ['nesting',initNesting],['3D view',initView3D],['disclaimer',initDisclaimer],['about',initAbout],
  ['theme menu',initThemeMenu],['shell',initShell]].forEach(([name,init])=>{
  try{init();}catch(err){console.error('Open Jig Studio: '+name+' failed to start',err);}
});
hooks.refresh=refresh;
hooks.undoDraft=penStepBack;
hooks.localeChange=()=>{ const label=$('#themeBtnLabel'); if(label)label.textContent=themeName(S.currentTheme); renderLibrary(); renderCutModeHint(); };
applyTheme('slate',true);
hooks.localeChange();
refresh();
new ResizeObserver(()=>resizeCanvas()).observe($('#canvasWrap'));
resizeCanvas();fitView();
syncUndoBtns();
initConsentGate();
loadThree(); // in the background: the 3D view and STL export are ready sooner

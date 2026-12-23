// Open Jig Studio — the tools of the 3D view.
// S.gl.tool is the one in use (not saved): it decides what a drag does and which pane the panel of the
// picked item shows. The other modules ask tool3D() and keep no flag of their own.
import { chassisHasModel, storeChassis } from './chassis.js';
import { refresh } from './canvas2d.js';
import { startClear, stopClear } from './clear3d.js';
import { syncLoopPreview } from './guide-lines.js';
import { pickChassis, syncMove3D } from './move3d.js';
import { $, $$, S, isTypingTarget, sel, toast } from './state.js';
import { t } from './i18n.js';

// model: works on the 3D model of the chassis; plate: on one plate
const TOOLS3D={select:{},move:{},cut:{model:true},clear:{model:true,plate:true},outline:{model:true,plate:true}};
export function tool3D(){return S.gl&&S.gl.tool||'select';}
// Why the tool cannot be used now (a text key), or ''.
function toolProblem(name){
  const need=TOOLS3D[name];
  return need.model&&!chassisHasModel()?'tool3d.needChassis':need.plate&&!sel()?'tool3d.needPlate':'';
}
export function setTool3D(name){
  const problem=toolProblem(name);if(problem){toast(t(problem));return false;}
  const again=tool3D()===name;
  leaveTool3D();S.gl.tool=name;
  if(name==='cut'){pickChassis();return true;}
  if(TOOLS3D[name].plate){
    S.gl.pick='plates';
    if(name==='clear'){if(again)syncMove3D();else startClear();return true;}
    if(!S.chassisOn){S.chassisOn=true;storeChassis();refresh();return true;} // nothing to follow while it is hidden
  }
  syncLoopPreview();syncMove3D();return true;
}
function leaveTool3D(){if(tool3D()==='clear')stopClear();S.gl.tool='select';}
// Another item was picked, or an undo took it away: a tool that needs it ends. Called by syncMove3D().
export function settleTool(){
  const name=tool3D(),need=TOOLS3D[name];
  if(name==='cut'?S.gl.pick!=='chassis':need.plate&&(S.gl.pick!=='plates'||toolProblem(name)))leaveTool3D();
}
export function syncTools3D(){
  const now=tool3D();
  $$('[data-gl-tool]').forEach(b=>{
    const on=b.dataset.glTool===now;
    b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.tabIndex=on?0:-1;
    b.setAttribute('aria-disabled',String(!!toolProblem(b.dataset.glTool))); // not disabled: a press tells why
  });
}
// Esc and the back key: first out of the tool. False when there is none to leave.
export function escapeTool3D(){
  if(!S.gl||tool3D()==='select')return false;
  return setTool3D('select');
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initTools3D(){
  const bar=$('#glTools'),keys=$$('[data-gl-tool]');
  keys.forEach(b=>{b.onclick=()=>setTool3D(b.dataset.glTool);});
  bar.addEventListener('keydown',e=>{
    const i=keys.indexOf(document.activeElement),step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
    if(i<0||!step)return;
    e.preventDefault();e.stopPropagation();keys[(i+step+keys.length)%keys.length].focus(); // the arrows move the picked plate elsewhere
  });
  // on a phone the view is a page, whose own handler asks escapeTool3D() (pages.js)
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||S.pages.length||S.modalOpen||isTypingTarget(e.target)||!$('#glOverlay').classList.contains('open'))return;
    if(!escapeTool3D())$('[data-close=glOverlay]').click();
  });
}

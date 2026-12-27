// Open Jig Studio — the tools of the 3D view.
// S.gl.tool is the one in use (not saved): it decides what a drag does and which pane the panel of the
// picked item shows. The other modules ask tool3D() and keep no flag of their own.
import { selBrake } from './brakes.js';
import { braking } from './brakes3d.js';
import { chassisHasModel, storeChassis } from './chassis.js';
import { refresh } from './canvas2d.js';
import { startClear, stopClear } from './clear3d.js';
import { syncLoopPreview } from './guide-lines.js';
import { clearMeasure, measuring } from './measure3d.js';
import { motioning, resetMotion } from './motion3d.js';
import { openProps, pickChassis, syncMove3D } from './move3d.js';
import { screwing, selScrew } from './screws3d.js';
import { rollering } from './rollers3d.js';
import { selRoller } from './fit-tools.js';
import { $, $$, COMPACT, S, isTypingTarget, sel, toast } from './state.js';
import { t } from './i18n.js';
import { showTree } from './tree3d.js';
import { centreView } from './view3d.js';

// model: works on the 3D model of the chassis; plate: on one plate
const TOOLS3D={select:{},move:{},cut:{model:true},clear:{model:true,plate:true},outline:{model:true,plate:true},measure:{},screw:{},roller:{},brake:{},motion:{}};
export const hasSettings=name=>name!=='select'&&name!=='move';
export function tool3D(){return S.gl&&S.gl.tool||'select';}
// Why the tool cannot be used now (a text key), or ''.
function toolProblem(name){
  const need=TOOLS3D[name];
  return need.model&&!chassisHasModel()?'tool3d.needChassis':need.plate&&!sel()?'tool3d.needPlate':'';
}
export function setTool3D(name){
  const problem=toolProblem(name);if(problem){toast(t(problem));return false;}
  const again=tool3D()===name;
  leaveTool3D();S.gl.tool=name;S.gl.narrowTree=false;
  S.gl.pan=false;
  if(hasSettings(name))openProps(name!=='motion'||!COMPACT.matches||!S.motions.length); // its settings are in the panel; motions are mostly tried out, which takes little of a phone
  useTool(name,again);centreView(true);
  const bar=$('#glTools'),a=bar.getBoundingClientRect(),b=$('[data-gl-tool='+name+']').getBoundingClientRect(); // the bar of a phone scrolls: its middle does not fade
  bar.scrollBy((b.left+b.right-a.left-a.right)/2,(b.top+b.bottom-a.top-a.bottom)/2);
  return true;
}
function useTool(name,again){
  if(name==='cut'){pickChassis();return;}
  if(TOOLS3D[name].plate){
    S.gl.pick='plates';
    if(name==='clear'){if(again)syncMove3D();else startClear();return;}
    if(!S.chassisOn){S.chassisOn=true;storeChassis();refresh();return;} // nothing to follow while it is hidden
  }
  syncLoopPreview();syncMove3D();
}
function leaveTool3D(){
  if(tool3D()==='clear')stopClear();else if(measuring())clearMeasure();else if(motioning()){resetMotion();S.gl.motion.ask=null;}
  if(COMPACT.matches&&hasSettings(tool3D()))openProps(false); // the scene gets its room back
  S.gl.tool='select';
}
// Another item was picked, or an undo took it away: a tool that needs it ends. Called by syncMove3D().
export function settleTool(){
  const name=tool3D(),need=TOOLS3D[name];
  if(name==='cut'?S.gl.pick!=='chassis':need.plate&&(S.gl.pick!=='plates'||toolProblem(name)))leaveTool3D();
}
// Which ends of the tool bar have more to scroll to: they fade out.
function syncToolEnds(){
  const bar=$('#glTools'),before=Math.max(bar.scrollLeft,bar.scrollTop),after=Math.max(bar.scrollWidth-bar.clientWidth-bar.scrollLeft,bar.scrollHeight-bar.clientHeight-bar.scrollTop);
  bar.classList.toggle('more-before',before>4);bar.classList.toggle('more-after',after>4);
}
export function syncTools3D(){
  const now=tool3D();$('#glDock').classList.toggle('using',hasSettings(now)); // on an upright phone its panel takes the place of the tools
  $$('[data-gl-tool]').forEach(b=>{
    const on=b.dataset.glTool===now;
    b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.tabIndex=on?0:-1;
    b.setAttribute('aria-disabled',String(!!toolProblem(b.dataset.glTool))); // not disabled: a press tells why
  });
}
// Esc and the back key of a phone: first the menu, then the tree over the scene, then what was measured or moved, then the tool. False when
// there is none of them to leave.
export function stepBack3D(){
  if($('#glShowMenu').classList.contains('open')){$('#glShowBtn').click();$('#glShowBtn').focus();return true;}
  if(S.gl&&S.gl.narrowTree){showTree(false);$('#glTreeHead').focus();return true;}
  if(S.gl&&measuring()&&clearMeasure())return true;
  if(S.gl&&screwing()&&selScrew()){S.selectedScrewId=null;syncMove3D();return true;}
  if(S.gl&&rollering()&&selRoller()){S.selectedRollerId=null;syncMove3D();return true;}
  if(S.gl&&braking()&&selBrake()){S.selectedBrakeId=null;syncMove3D();return true;}
  if(S.gl&&motioning()&&S.gl.motion.ask){S.gl.motion.ask=null;syncMove3D();return true;}
  if(S.gl&&motioning()&&resetMotion())return true;
  return!['select',S.gl&&S.gl.openedWith].includes(tool3D())&&setTool3D('select'); // opened for its cuts: straight back
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initTools3D(){
  const bar=$('#glTools'),keys=$$('[data-gl-tool]');
  keys.forEach(b=>{b.onclick=()=>setTool3D(b.dataset.glTool);});
  bar.addEventListener('scroll',syncToolEnds,{passive:true});new ResizeObserver(syncToolEnds).observe(bar);
  bar.addEventListener('keydown',e=>{
    const i=keys.indexOf(document.activeElement),step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
    if(i<0||!step)return;
    e.preventDefault();e.stopPropagation();keys[(i+step+keys.length)%keys.length].focus(); // the arrows move the picked plate elsewhere
  });
  // on a phone the view is a page, whose own handler asks stepBack3D() (pages.js); before the menu closes itself
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||S.pages.length||S.modalOpen||isTypingTarget(e.target)||!$('#glOverlay').classList.contains('open'))return;
    e.preventDefault();e.stopPropagation();
    if(!stepBack3D())$('[data-close=glOverlay]').click();
  },true);
}

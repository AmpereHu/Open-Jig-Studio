// Open Jig Studio — springs, handled like items on a plate: picked, dragged, copied, deleted and set, on the board
// and in the 3D view. A spring lies on a plate (its coordinates are those of the plate) and is pressed by the motion
// it is given to, or by none. "spring" is taken by the openings for springs; here it is a coil.
import { S2W, refresh, renderSel } from './canvas2d.js';
import { setTool } from './guide-lines.js';
import { MOTION_LIMITS, boardToPlate, coilAt, coilEnds, coilsOf, freeCoils, joinedCoil, motionFor, openingAt } from './motion.js';
import { selMotion } from './motion-panel.js';
import { askMotion } from './motion2d.js';
import { drawOrder, plateLabel } from './objects.js';
import { coilName } from './spring-dialog.js';
import { $, COMPACT, D2R, S, clamp, escapeHTML, fmt, fmtDeg, invXform, isTypingTarget, normDeg, pointInPoly, pushHistory, selCoil, selectCoil, selectPlate, signedDeg, toast, xform } from './state.js';
import { t } from './i18n.js';
import { tool3D } from './tools3d.js';

const COIL_COPY=6; // mm a copy lies beside the spring
const cent=v=>Math.round(v*100)/100;
export function coilPlate(q){return S.instances.find(i=>i.uid===q.uid);}
export function coilSpec(q){return S.springTable.coils.find(s=>s.key===q.spec);}
// Without the item number, which the list of types shows; a name given by the user stays as it is.
export function shortCoil(q){const s=coilSpec(q);return s.name||coilName(s).replace(/ (AO-)?\d+$/,'');}
export function coilTitle(q){return t('motion.coilNo',{0:q.id})+' '+shortCoil(q);}
export function coilMotion(q){return S.motions.find(m=>m.id===q.motion)||null;}
function changeCoil(change){const q=selCoil();if(!q)return;pushHistory();change(q);refresh();}

/* ---------- use ---------- */
// Gives a spring to a motion and turns the right end; says so when that is full or cannot press it.
function join(q,m){
  if(coilsOf(m,S.coils).length>=MOTION_LIMITS.coils){toast(t('coil.full',{0:m.name,1:MOTION_LIMITS.coils}));return;}
  const{coil,pressed}=joinedCoil(q,m,S.instances,S.springTable);Object.assign(q,coil);
  if(!pressed)toast(t('motion.notPressed'));
}
// The springs that wait for a motion and are carried or covered by what this one moves.
export function claimCoils(m){freeCoils(m,S.coils,S.instances).slice(0,MOTION_LIMITS.coils-coilsOf(m,S.coils).length).forEach(q=>join(q,m));}
export function claimAll(m){S.coils.filter(q=>q.motion===null).slice(0,MOTION_LIMITS.coils-coilsOf(m,S.coils).length).forEach(q=>join(q,m));}
export function putCoil(inst,p){
  if(S.coils.length>=MOTION_LIMITS.all){toast(t('coil.max',{0:MOTION_LIMITS.all}));return;}
  pushHistory();
  const spec=S.springTable.coils[0],q={id:S.coilSeq++,spec:spec.key,uid:inst.uid,...coilAt(inst,p,spec),moving:'both',motion:null};
  S.coils.push(q);
  const m=motionFor(q,S.motions,S.instances,S.selectedMotionId);if(m)join(q,m);
  selectCoil(q.id);refresh();
}
export function deleteCoil(){const q=selCoil();if(!q)return;pushHistory();S.coils=S.coils.filter(o=>o!==q);S.selectedCoilId=null;refresh();toast(t('coil.deleted',{0:coilTitle(q)}));}
export function duplicateCoil(){
  const q=selCoil();if(!q)return;if(S.coils.length>=MOTION_LIMITS.all){toast(t('coil.max',{0:MOTION_LIMITS.all}));return;}
  pushHistory();const m=coilMotion(q),full=m&&coilsOf(m,S.coils).length>=MOTION_LIMITS.coils;
  const copy={...q,id:S.coilSeq++,x:cent(q.x+COIL_COPY),y:cent(q.y-COIL_COPY),motion:full?null:q.motion};
  S.coils.push(copy);selectCoil(copy.id);refresh();
}
// With a copy of their plate; no motion presses them, or the copy would press the first plate.
export function copyCoilsTo(from,to){S.coils.push(...S.coils.filter(q=>q.uid===from).slice(0,Math.max(0,MOTION_LIMITS.all-S.coils.length)).map(q=>({...q,id:S.coilSeq++,uid:to,motion:null})));}
// Moves it by a step of the board.
export function shiftCoil(q,dx,dy){const inst=coilPlate(q),[x,y]=xform(inst,[q.x,q.y]);[q.x,q.y]=boardToPlate(inst,[x+dx,y+dy]);}

/* ---------- pointer ---------- */
// The springs in reach (mm) of a point of the board, unless a plate above covers it there.
function coilsNear(w,reach){
  const order=drawOrder();
  return S.coils.filter(q=>{
    const inst=coilPlate(q),spec=coilSpec(q);if(!inst||!inst.visible||!spec)return false;
    const p=boardToPlate(inst,w),c=Math.cos(q.deg*D2R),s=Math.sin(q.deg*D2R),dx=p[0]-q.x,dy=p[1]-q.y;
    if(Math.abs(dx*c+dy*s)>q.len/2+reach||Math.abs(dy*c-dx*s)>spec.od/2+reach)return false;
    return!coveredAt(inst,w,order);
  });
}
function coveredAt(inst,w,order=drawOrder()){
  return order.slice(order.indexOf(inst)+1).some(i=>{
    if(!i.visible)return false;const p=invXform(i,w);
    return pointInPoly(...p,i.outline)&&!openingAt(i,p)&&!i.holes.some(h=>Math.hypot(p[0]-h[0],p[1]-h[1])<h[2]);
  });
}
export function coilHidden(q){const inst=coilPlate(q);return coveredAt(inst,xform(inst,[q.x,q.y]));}
// The spring under a point of the screen; the picked one first. pad: px around it that count as well
export function coilUnder(x,y,pad=0){const near=coilsNear(S2W(x,y),pad/S.view.scale),now=selCoil();return near.includes(now)?now:near.at(-1)||null;}
export function coilDrag(q,w){return{start:boardToPlate(coilPlate(q),w),orig:{...q},histPushed:false,moved:false};}
// w: where the pointer is on the board. Over an opening of its plate the spring fills that.
export function dragCoilTo(d,w){
  const q=selCoil();if(!q)return;
  const inst=coilPlate(q),p=boardToPlate(inst,w),dx=p[0]-d.start[0],dy=p[1]-d.start[1];
  if(!d.histPushed){if(Math.abs(dx)+Math.abs(dy)<=0.05)return;pushHistory();d.histPushed=d.moved=true;}
  const to=[d.orig.x+dx,d.orig.y+dy],grid=v=>S.snapOn?Math.round(v*2)/2:cent(v);
  Object.assign(q,openingAt(inst,to)?coilAt(inst,to,coilSpec(q)):{x:grid(to[0]),y:grid(to[1]),deg:d.orig.deg,len:d.orig.len});
}
// Let go beside its plate and over another one: it lies on that from now on.
export function dropCoil(){
  const q=selCoil();if(!q)return;const from=coilPlate(q);if(pointInPoly(q.x,q.y,from.outline))return;
  const at=xform(from,[q.x,q.y]),to=drawOrder().reverse().find(i=>i!==from&&i.visible&&pointInPoly(...invXform(i,at),i.outline));if(!to)return;
  const ends=coilEnds(q),[a,b]=[ends.a,ends.b].map(p=>invXform(to,xform(from,p))),p=boardToPlate(to,at);
  Object.assign(q,{uid:to.uid,x:p[0],y:p[1],deg:cent(normDeg(Math.atan2(b[1]-a[1],b[0]-a[0])/D2R))},openingAt(to,p)?coilAt(to,p,coilSpec(q)):{});
  selectCoil(q.id);toast(t('coil.moved',{0:plateLabel(to)}));
}

/* ---------- panel ---------- */
const coilNum=(key,label,value,step,lo,hi)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><input type="number" id="mo-'+key+'" data-coil-field="'+key+'" value="'+value+'" step="'+step+'" min="'+lo+'" max="'+hi+'"></div>';
const coilPick=(key,label,items,now)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><select id="mo-'+key+'" data-coil-field="'+key+'">'+items.map(([v,text])=>'<option value="'+v+'"'+(v===now?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
const coilBtn=(what,text,cls='')=>'<button class="btn'+cls+'" data-coil-do="'+what+'">'+text+'</button>';
// The fields of the picked spring. Only the panel in sight may have them: the ids are the same everywhere.
export function coilPanelHTML(q){
  const m=coilMotion(q),mixed=m&&coilsOf(m,S.coils).some(c=>c.spec!==q.spec),name=escapeHTML(shortCoil(q));
  return'<div class="coil-pane"><b class="coil-head">'+escapeHTML(coilTitle(q))+'</b>'+coilBtn('plate',t('coil.on',{0:escapeHTML(plateLabel(coilPlate(q)))}))
    +coilPick('spec',t('motion.spec'),S.springTable.coils.map(s=>[s.key,coilName(s)]),q.spec)+(mixed?coilBtn('all',t('motion.allCoils',{0:name})):'')
    +coilPick('motion',t('coil.motion'),[['',t('coil.free')],...S.motions.map(o=>[String(o.id),o.name])],m?String(m.id):'')
    +'<div class="grid2">'+coilNum('len',t('motion.len'),q.len,0.1,...MOTION_LIMITS.len)+coilNum('deg',t('motion.deg'),fmtDeg(signedDeg(q.deg)),1,-180,180)+coilNum('x','X (mm)',q.x,0.1,-1000,1000)+coilNum('y','Y (mm)',q.y,0.1,-1000,1000)+coilNum('rise',t('coil.rise'),q.rise||0,0.25,...MOTION_LIMITS.rise)+'</div>'
    +(m?'<div class="seg" role="group" aria-label="'+t('motion.press')+'">'+[['both',q.moving==='both'],['one',q.moving!=='both']].map(([k,on])=>'<button data-motion-press="'+k+'" class="'+(on?'on':'')+'" aria-pressed="'+on+'">'+t('motion.press.'+k)+'</button>').join('')+'</div>'
      +(q.moving==='both'?'':coilBtn('swap',t('motion.swap'))):'')
    +'<div class="grid2">'+coilBtn('copy',t('canvas.040'))+coilBtn('del',t('motion.delCoil'),' danger')+'</div></div>';
}
// The fields of a spring that was just picked are below those of the motion: they come into view.
let coilShown=null;
export function revealCoilPane(box){
  const pane=box.querySelector('.coil-pane');if(!pane){coilShown=null;return;}
  if(coilShown!==S.selectedCoilId&&!COMPACT.matches)pane.scrollIntoView({block:'nearest'});
  coilShown=S.selectedCoilId;
}
function setCoilField(key,text){
  const v=parseFloat(text);
  if(key==='spec'){changeCoil(q=>{q.spec=text;});return;}
  if(key==='motion'){changeCoil(q=>{const m=S.motions.find(o=>String(o.id)===text);if(m)join(q,m);else q.motion=null;S.selectedMotionId=q.motion??S.selectedMotionId;});return;}
  if(!Number.isFinite(v)){refresh();return;}
  if(key==='rise'){changeCoil(q=>{const to=clamp(Math.round(v*100)/100,...MOTION_LIMITS.rise);if(to)q.rise=to;else delete q.rise;});return;}
  changeCoil(q=>{q[key]=key==='deg'?normDeg(v):clamp(v,...key==='len'?MOTION_LIMITS.len:[-1000,1000]);});
}
export function bindCoilPanel(box){
  box.addEventListener('change',e=>{const el=e.target.closest('[data-coil-field]');if(el)setCoilField(el.dataset.coilField,el.value);});
  box.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||!selCoil())return;const{motionPress,coilDo}=b.dataset;
    if(motionPress&&motionPress==='both'!==(selCoil().moving==='both'))changeCoil(q=>{q.moving=motionPress==='both'?'both':joinedCoil(q,coilMotion(q),S.instances,S.springTable,true).coil.moving;});
    if(coilDo)({plate:()=>{selectPlate(selCoil().uid);refresh();},copy:duplicateCoil,del:deleteCoil,swap:()=>changeCoil(q=>{q.moving=q.moving==='a'?'b':'a';}),
      all:()=>changeCoil(q=>{coilsOf(coilMotion(q),S.coils).forEach(o=>{o.spec=q.spec;});})})[coilDo]();
  });
}
// A row of the lists. sub: below a plate of an object
export function coilRowsHTML(inst){
  return S.coils.filter(q=>q.uid===inst.uid).map(q=>{
    const m=coilMotion(q);
    return'<div class="layer sub coil'+(q===selCoil()?' sel':'')+(inst.visible?'':' hidden-plate')+'" data-coil="'+q.id+'" role="button" tabindex="0"><i class="coil-dot" style="background:'+coilSpec(q).color+'"></i>'
      +'<div class="ltext"><div class="lid"><span class="lhead">'+escapeHTML(coilTitle(q))+'</span></div><div class="lmeta">'+escapeHTML(m?m.name:t('coil.free'))+'</div></div></div>';
  }).join('');
}
// From the list of layers: the tools that cut do not work on springs.
export function pickCoilRow(id){if(!['move','motion'].includes(S.tool))setTool('move');selectCoil(id);}
// The fields go where the spring is being worked on: the 2D panel of the move tool, or that of the 3D view.
export function syncCoilPanes(){
  if(!selCoil())return;
  renderSel();const box=$('#glCoil');if(!$('#glOverlay').classList.contains('open'))box.innerHTML='';
}
export function coilPane2D(){return S.tool==='move'&&!$('#glOverlay').classList.contains('open')?selCoil():null;}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initCoils(){
  bindCoilPanel($('#selBody'));bindCoilPanel($('#glCoil'));
  $('#selBody').addEventListener('click',e=>{if(e.target.closest('#plateCoil')){setTool('motion');askMotion('coil');}});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace'||S.modalOpen||S.drag||S.pick||isTypingTarget(e.target)||!selCoil())return;
    if($('#glOverlay').classList.contains('open')?['select','move','motion'].includes(tool3D()):['move','motion'].includes(S.tool)){e.preventDefault();deleteCoil();}
  });
}

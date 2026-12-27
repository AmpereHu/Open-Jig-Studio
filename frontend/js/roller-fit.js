// Open Jig Studio — the rollers and the car as they are now: what is round them (for fit-check.js), the size against
// the inspection box, and the settings of a roller, which the 2D page and the 3D view share.
import { brakeCorners, brakePlace } from './brake-shape.js';
import { brakeName } from './brakes.js';
import { refresh } from './canvas2d.js';
import { chassisHasModel, chassisShown, packText } from './chassis.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { tireFacing, tirePlaces } from './chassis-tires.js';
import { coilTitle } from './coils.js';
import { BOX_HIGH, ROLLER_LIFT, fitRoller, rollerMiddle, rollerSpans } from './fit-check.js';
import { selRoller } from './fit-tools.js';
import { listJoin, t } from './i18n.js';
import { isPocket } from './jig-pocket.js';
import { linkIds, linkedPoint, restPoint, startLink } from './linkage.js';
import { coilSpan } from './motion.js';
import { linksNow, motionNow } from './motion-panel.js';
import { objectName, plateLabel } from './objects.js';
import { redrawRoller } from './rollers3d.js';
import { SCREW_SIZE, screwAt, screwTip } from './screws.js';
import { chassisBodies } from './flex-car.js';
import { screwTitle } from './screws3d.js';
import { D2R, FRAME_H, FRAME_W, S, clamp, escapeHTML, fmt, pushHistory, toast, worldOutline, xform } from './state.js';

/* ---------- what there is ---------- */
const chassisCache={part:null,key:'',models:[],box:null};
// The parts of the chassis that are shown, as they stand on the board (mm).
function chassisHere(){
  if(!chassisShown()||!chassisHasModel())return{models:[],tires:[],box:null};
  const{x,y,z,rot}=S.chassisPos,c=Math.cos(rot*D2R),s=Math.sin(rot*D2R),key=[x,y,z,rot,...S.chassisHidden,JSON.stringify([S.chassisCuts,S.chassisSeats])].join();
  if(chassisCache.part!==S.chassisPart||chassisCache.key!==key){
    const box=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity];
    const models=chassisBodies().map(({part:p,mesh})=>{
      const from=mesh.xyz,xyz=new Float64Array(from.length);
      for(let i=0;i<from.length;i+=3){const u=from[i]*MESH_UNIT,v=from[i+1]*MESH_UNIT;xyz[i]=c*u-s*v+x;xyz[i+1]=s*u+c*v+y;xyz[i+2]=from[i+2]*MESH_UNIT+z;for(let k=0;k<3;k++){box[k*2]=Math.min(box[k*2],xyz[i+k]);box[k*2+1]=Math.max(box[k*2+1],xyz[i+k]);}}
      return{xyz,tri:mesh.tri,name:packText(p.name)||t('fit.chassis')};
    });
    Object.assign(chassisCache,{part:S.chassisPart,key,models,box:models.length?box:null});
  }
  const tires=tirePlaces(S.chassisPart.axles||[],S.chassisTires,tireFacing(S.chassisBase.pack,rot)).map(w=>({x:c*w.x-s*w.y+x,y:s*w.x+c*w.y+y,z:w.z+z,d:w.d,w:w.w,rot:rot*D2R,name:t('chassis.039')}));
  return{models:chassisCache.models,tires,box:chassisCache.box};
}
const nameOf=inst=>(inst.objId??null)===null?plateLabel(inst):objectName(S.objects.find(o=>o.id===inst.objId))+t('punct.colon')+plateLabel(inst);
// The carbon plates, not the jigs that are printed for them.
const platesHere=()=>S.instances.filter(i=>i.visible&&!isPocket(i)).map(inst=>({inst,z:inst.z,thick:inst.thick,name:nameOf(inst)}));
function screwsHere(plates){
  return S.screws.flatMap(s=>{
    const at=screwAt(s,S.instances),on=plates.filter(p=>s.holes.some(h=>h.uid===p.inst.uid));if(!at||!on.length)return[];
    const lo=Math.min(...on.map(p=>p.z)),hi=Math.max(...on.map(p=>p.z+p.thick)),{head,nut}=SCREW_SIZE,tip=screwTip(s,S.instances),down=s.head==='bottom';
    const up=down?nut:head,low=down?head:nut;
    return[{uid:on[0].inst.uid,uids:on.map(p=>p.inst.uid),at,name:screwTitle(s),parts:[{r:up.r,lo:hi,hi:hi+up.h},{r:low.r,lo:lo-low.h,hi:lo},{r:1,lo:lo-(down?0:nut.h+tip),hi:hi+(down?nut.h+tip:0)}]}];
  });
}
function coilsHere(plates){
  return S.coils.flatMap(q=>{
    const p=plates.find(o=>o.inst.uid===q.uid),spec=S.springTable.coils.find(o=>o.key===q.spec);if(!p||!spec)return[];
    const{a,b}=coilSpan(p.inst,q),r=Math.max(spec.od,spec.end)/2,by=q.stand?0:r;return[{uid:q.uid,a,b,lo:Math.min(a[2],b[2])-by,hi:Math.max(a[2],b[2])+by,r,name:coilTitle(q)}];
  });
}
const brakesHere=plates=>S.brakes.flatMap(b=>{const p=plates.find(o=>o.inst.uid===b.uid);if(!p)return[];const q=brakePlace(b,p.inst);return[{uid:b.uid,poly:brakeCorners(b,q),lo:q.low,hi:q.top,name:brakeName(b)}];});
const rollersHere=plates=>S.rollers.filter(r=>plates.some(p=>p.inst.uid===r.uid&&p.inst.holes[r.holeIdx])).map(r=>({r,name:rollerName(r)}));
export function rollerName(r){return'R'+(S.rollers.indexOf(r)+1);}
// The ends of the travel of everything that moves together: every pairing of them, or for a long chain one at a time.
// What tips stays where it lies: only places seen from above are looked at.
function posesNow(){
  if(!S.motions.length)return[];
  const links=linksNow(),models=new Map(S.motions.map(m=>[m.id,motionNow(m,links)]));
  return S.motions.filter(m=>links.get(m.id).parent===null).flatMap(m=>{
    const sim=startLink(m.id,links,models,S.instances,S.motions),ends=sim.list.map(({model})=>model.tilt?[0]:[...new Set([0,model.lo,model.hi])]);
    const all=linkIds(links,m.id).length<=3?ends.reduce((rows,e)=>rows.flatMap(row=>e.map(q=>[...row,q])),[[]])
      :[...ends.flatMap((e,k)=>e.map(q=>ends.map((_,j)=>j===k?q:0))),ends.map(e=>Math.min(...e)),ends.map(e=>Math.max(...e))];
    return all.filter(q=>q.some(Boolean)).map(q=>{
      const at={...sim,q},of=uid=>at.list.findIndex(b=>b.uids.includes(uid));
      return{to:(uid,p)=>linkedPoint(at,of(uid),p),back:(uid,p)=>of(uid)<0?p:restPoint(at,of(uid),p)};
    });
  });
}

/* ---------- the size ---------- */
/* What takes room: {x0, x1, y0, y1, lo, hi, base: the ground, or the lowest point when there are no tyres, grounded,
   w, l, h, over: names of the sides of the box it sticks out of}, or null. only: the plates to look at, without the
   chassis; without: a roller left out. */
export function sizeNow(only=null,without=null){
  const plates=platesHere().filter(p=>!only||only.includes(p.inst)),b={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity,lo:Infinity,hi:-Infinity};
  const add=(x0,x1,y0,y1,lo,hi)=>{b.x0=Math.min(b.x0,x0);b.x1=Math.max(b.x1,x1);b.y0=Math.min(b.y0,y0);b.y1=Math.max(b.y1,y1);b.lo=Math.min(b.lo,lo);b.hi=Math.max(b.hi,hi);};
  const round=([x,y],r,lo,hi)=>add(x-r,x+r,y-r,y+r,lo,hi);
  (only||S.instances.filter(i=>i.visible)).filter(i=>i.visible).forEach(i=>{const p=plates.find(o=>o.inst===i);worldOutline(i).forEach(([x,y])=>add(x,x,y,y,p?p.z:Infinity,p?p.z+p.thick:-Infinity));});
  screwsHere(plates).forEach(s=>s.parts.forEach(q=>round(s.at,q.r,q.lo,q.hi)));
  rollersHere(plates).forEach(({r})=>{
    if(r===without)return;const p=plates.find(o=>o.inst.uid===r.uid),at=xform(p.inst,p.inst.holes[r.holeIdx]),{wheel,hub}=rollerSpans(r,p);round(at,r.dia/2,...wheel);round(at,1,...hub);
  });
  brakesHere(plates).forEach(q=>q.poly.forEach(([x,y])=>add(x,x,y,y,q.lo,q.hi)));
  let ground=null;
  if(!only){
    const{tires,box}=chassisHere();if(box)add(...box);
    tires.forEach(q=>{const c=Math.abs(Math.cos(q.rot)),s=Math.abs(Math.sin(q.rot)),dx=(q.w*c+q.d*s)/2,dy=(q.w*s+q.d*c)/2;add(q.x-dx,q.x+dx,q.y-dy,q.y+dy,q.z-q.d/2,q.z+q.d/2);ground=Math.min(ground??Infinity,q.z-q.d/2);});
  }
  if(b.x1<b.x0)return null;
  const flat=b.hi<b.lo,base=ground??(flat?0:b.lo),over=[],e=0.005;
  if(b.x0<-FRAME_W/2-e)over.push('left');if(b.x1>FRAME_W/2+e)over.push('right');if(b.y0<-FRAME_H/2-e)over.push('back');if(b.y1>FRAME_H/2+e)over.push('front');
  if(!flat&&b.hi>base+BOX_HIGH+e)over.push('top');if(!flat&&b.lo<base-e)over.push('bottom');
  return{...b,base,grounded:ground!==null,over,w:b.x1-b.x0,l:b.y1-b.y0,h:flat?0:b.hi-Math.min(b.lo,base)};
}

/* ---------- the rollers ---------- */
const fitHeld={key:null,rollers:new Map(),fresh:false};
export function forgetFit(){fitHeld.fresh=false;}
// Map of roller id → what fitRoller() finds. Kept until something changes, and while a drag goes on.
export function fitNow(){
  if(fitHeld.fresh||S.drag&&fitHeld.key!==null)return fitHeld.rollers;
  const{part}=chassisCache,key=!S.rollers.length?'':JSON.stringify([S.instances.map(i=>[i.uid,i.x,i.y,i.z,i.rot,i.flip,i.thick,i.visible,i.objId,i.jigName,i.outline,i.holes,i.slots]),S.objects,S.rollers,S.screws,S.coils,S.brakes,S.motions,S.springTable,S.chassisOn,S.chassisPos,S.chassisTires,[...S.chassisHidden],t('fit.chassis')]);
  if(key!==fitHeld.key||part!==S.chassisPart){fitHeld.key=key;fitHeld.rollers=key?fitAll():new Map();}
  fitHeld.fresh=true;queueMicrotask(forgetFit);
  return fitHeld.rollers;
}
function fitAll(){
  const plates=platesHere(),{models,tires}=chassisHere(),rollers=rollersHere(plates),world={plates,rollers,screws:screwsHere(plates),coils:coilsHere(plates),brakes:brakesHere(plates),models,tires,poses:posesNow()};
  return new Map(rollers.map(({r})=>{
    const rest=sizeNow(null,r),within=([lo,hi])=>!rest||(rest.grounded?lo>=rest.base&&hi<=rest.base+BOX_HIGH:Math.max(hi,rest.hi)-Math.min(lo,rest.lo)<=BOX_HIGH);
    return[r.id,fitRoller(r,world,within)];
  }));
}
export function rollerHits(r){return fitNow().get(r.id)?.hits||[];}
export function hitText(r){
  const say=(key,list)=>list.length?t(key,{0:listJoin([...new Set(list.map(h=>h.name))])}):'',hits=rollerHits(r);
  return[say('fit.hit',hits.filter(h=>!h.moving)),say('fit.hitMoving',hits.filter(h=>h.moving))].filter(Boolean);
}
export function placeAt(r,{side,lift}){forgetFit();if(side==='bottom')r.side='bottom';else delete r.side;if(lift)r.lift=lift;else delete r.lift;}
// A roller just put on a hole goes to the nearest free height by itself. What to say about it, or ''.
export function settleRoller(r){
  forgetFit();fitHeld.key=null;const drag=S.drag;S.drag=null;const fit=fitNow().get(r.id);S.drag=drag;forgetFit();
  if(!fit||!fit.hits.length)return'';
  if(!fit.auto)return t('fit.noRoom');
  placeAt(r,fit.auto);return t('fit.moved',{0:whereText(fit.auto)});
}
const whereText=p=>t(p.side==='bottom'?'fit.whereBottom':'fit.whereTop',{0:fmt(p.lift,1)});

/* ---------- the settings of a roller, drawn in both places ---------- */
export function rollerSetHTML(r){
  const fit=fitNow().get(r.id),side=r.side||'top',lift=r.lift||0,warn=hitText(r),plate=S.instances.find(i=>i.uid===r.uid),size=sizeNow();
  const b=(act,text,off=false,more='')=>'<button class="btn'+more+'" data-rl="'+act+'"'+(off?' disabled':'')+'>'+text+'</button>';
  return'<div class="seg" role="group" aria-label="'+t('fit.side')+'">'+['top','bottom'].map(k=>'<button data-rl="'+k+'" class="'+(k===side?'on':'')+'" aria-pressed="'+(k===side)+'">'+t('fit.'+k)+'</button>').join('')+'</div>'
    +'<div class="field slide-field"><div class="slide-head"><label>'+t('fit.lift')+'</label><div class="stepper">'+'<button class="btn" data-rl="dec" aria-label="'+t('fit.lift')+' −">−</button><input type="number" data-rl="num" min="0" max="'+ROLLER_LIFT+'" step="0.5" value="'+fmt(lift)+'" aria-label="'+t('fit.lift')+'"><button class="btn" data-rl="inc" aria-label="'+t('fit.lift')+' ＋">＋</button></div></div>'
    +'<input type="range" data-rl="range" min="0" max="'+ROLLER_LIFT+'" step="0.1" value="'+lift+'" aria-label="'+t('fit.lift')+'"></div>'
    +(plate&&size&&size.grounded?'<p class="note must">'+t('fit.centre',{0:fmt(rollerMiddle(r,plate)-size.base,1)})+'</p>':'')
    +warn.map(w=>'<p class="note bad" role="status">'+escapeHTML(w)+'</p>').join('')
    +(!warn.length?'<p class="note must">'+t('fit.clear')+'</p>':!fit.raise&&!fit.lower?'<p class="note bad">'+t('fit.noRoom')+'</p>':'<div class="gl-cuts">'+b('auto',t('fit.auto'),!fit.auto,' primary')
      +(fit.raise?b('raise',t('fit.raise',{0:whereText(fit.raise)})):'')+(fit.lower?b('lower',t('fit.lower',{0:whereText(fit.lower)})):'')+'</div>');
}
// Draws the settings again and leaves the keyboard where it was.
export function drawRollerSet(box,html){
  const held=box.contains(document.activeElement)?document.activeElement.dataset.rl:null;box.innerHTML=html;
  if(held){const el=box.querySelector('[data-rl="'+held+'"]:not(:disabled)');if(el)el.focus({preventScroll:true});}
}
export function bindRollerSet(box){
  let sliding=false;
  const set=(r,to)=>{pushHistory();placeAt(r,to);refresh();},limit=v=>clamp(Math.round(v*10)/10,0,ROLLER_LIFT);
  box.addEventListener('click',e=>{
    const act=e.target.closest('button')?.dataset.rl,r=selRoller();if(!act||!r)return;const side=r.side||'top',lift=r.lift||0;
    if(act==='top'||act==='bottom'){if(act!==side)set(r,{side:act,lift});return;}
    if(act==='dec'||act==='inc'){const v=limit(lift+(act==='inc'?0.5:-0.5));if(v!==lift)set(r,{side,lift:v});return;}
    const to=fitNow().get(r.id)?.[act];if(to){set(r,to);toast(t('fit.moved',{0:whereText(to)}));}
  });
  box.addEventListener('input',e=>{
    const r=selRoller();if(e.target.dataset.rl!=='range'||!r)return;
    if(!sliding){pushHistory();sliding=true;}
    placeAt(r,{side:r.side,lift:limit(Number(e.target.value))});box.querySelector('[data-rl=num]').value=fmt(r.lift||0);redrawRoller(r);
  });
  box.addEventListener('change',e=>{
    const r=selRoller();if(!r)return;
    if(e.target.dataset.rl==='range'){sliding=false;refresh();}
    if(e.target.dataset.rl==='num'){const v=parseFloat(e.target.value);if(Number.isFinite(v)&&limit(v)!==(r.lift||0))set(r,{side:r.side,lift:limit(v)});else e.target.value=fmt(r.lift||0);}
  });
}

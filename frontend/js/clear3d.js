// Open Jig Studio — cutting a plate to fit a recess of the chassis, in the outline pane of the 3D view.
// The user frames a part of the chassis and sets the height of the plate; js/chassis-clear.js works out
// what is left of the plate there. The piece chosen becomes an outline loop (guide-lines.js) like any other.
// New screw holes for the chassis are planned here too: S.chassisDrills, in chassis coordinates.
// A cut applied from here is kept in inst.diff (diff.js): the tool then shows the plate as it was before that cut,
// and applies a new one in its place.
// S.clear: {step, side: 'under' or 'over' the chassis, box, sym, gap, min, skip: Set of the parts that are not in
// the way, exact, at: a point (chassis mm) in the piece picked, piece: its id, framing, placing, chassis, from: the
// plate and cut the settings belong to, failed: what a cut would leave out, res: {key, shape} last worked out,
// slab: {at, part, meshes} its slice of the chassis}. Not saved.
import { CV } from './app.js';
import { cadCut, cadReady, closestPiece, setUploadAgreed, uploadAgreed } from './cad-client.js';
import { refresh } from './canvas2d.js';
import { blockedCells, CHASSIS_DRILL, CLEAR, clearSlab, drillPath, freeShape, insidePiece, obstacles, pieceAtPoint, recessFloor } from './chassis-clear.js';
import { cutRange } from './chassis-cut.js';
import { chassisKey, chassisName, chassisStepBytes, chassisToWorld, chassisTrims, packText, renderChassisUI, storeChassis, worldToChassis } from './chassis.js';
import { axleTreads, tireFacing, tirePlaces } from './chassis-tires.js';
import { diffIntact, diffSource, lostRollers, replacePlate, runDiff } from './diff.js';
import { stlThickness } from './exporters.js';
import { auxInst, defaultJigName, ensureAuxTarget, fitsChassis } from './guide-lines.js';
import { isM2 } from './jig-hold.js';
import { isPocket } from './jig-pocket.js';
import { levelPoint, setMark } from './move3d.js';
import { outlinePane3D, ringBar } from './outline3d.js';
import { tool3D } from './tools3d.js';
import { pocketPane3D, stopPocket, syncPocket3D } from './pocket3d.js';
import { DRILL_PITCH } from './slots.js';
import { $, $$, S, bboxOf, clamp, escapeHTML, fmt, invXform, polyArea, pushHistory, sel, toast, worldOutline, xform } from './state.js';
import { listJoin, t } from './i18n.js';
import { frameSpot, showView } from './view3d.js';

const CLEAR_WAIT=140;  // ms after the last change before the shape is worked out
const CLEAR_REACH=200; // mm; how far the frame can go from the origin of the chassis
const clearJob={timer:0};

export function clearOn(){return!!S.clear&&tool3D()==='clear';}
const clearShown=()=>clearOn()&&outlinePane3D()&&!!sel()&&!pocketPane3D();
const tenth=v=>Math.round(v*10)/10;

/* ---------- state ---------- */
// The plate the shape is worked out from: as it was before the cut that can be changed, if it has one.
export function clearPlate(inst){return inst.diff?{...inst,...inst.diff.from}:inst;}
// Was the cut of the plate made on the chassis that is loaded?
export function diffHere(inst){return!!S.chassisBase&&inst.diff.params.chassis===chassisKey();}
export function chassisOver(){return!!((S.chassisBase.pack||S.chassisBase.cad||{}).over);}
// How the plate lies in the chassis, to tell whether the cut still belongs there.
export function diffPlace(inst){
  const n=v=>Math.round(v*100)/100+0,turn=n((((inst.rot-S.chassisPos.rot)%360)+360)%360);
  return JSON.stringify([...worldToChassis([inst.x,inst.y]).map(n),turn===360?0:turn,!!inst.flip,n(inst.z-S.chassisPos.z),inst.thick,Math.max(inst.thick,stlThickness(inst)),chassisOver(),
    chassisTrims().map(({dir,tilt,at,keep})=>[dir,n(tilt),n(at),keep])]);
}
export function diffStale(inst){return!!inst.diff&&diffHere(inst)&&inst.diff.place!==diffPlace(inst);}
// Is the pocket jig no longer where its pocket was worked out? Without that chassis there is no telling.
export function pocketStale(inst){return isPocket(inst)&&!!S.chassisBase&&inst.pocket.params.chassis===chassisKey()&&inst.pocket.place!==diffPlace(inst);}
// The parts of the chassis the plate keeps clear of, and those at its height, which are listed.
const cutterParts=()=>S.chassisBase.parts.filter(p=>!S.clear.skip.has(p.id));
const partHeights=new WeakMap();
function partsAt(inst){
  const{z0,z1}=clearHeights(inst);
  return S.chassisBase.parts.filter(p=>{
    if(!partHeights.has(p.mesh))partHeights.set(p.mesh,cutRange([p],{dir:'z',tilt:0}));
    const[lo,hi]=partHeights.get(p.mesh);return hi>z0+CLEAR.skin&&lo<z1-CLEAR.skin;
  });
}
const freshClear=inst=>{
  const[lo,hi]=cutRange(S.chassisBase.parts,{dir:'z',tilt:0}),z=inst.z+inst.thick/2-S.chassisPos.z;
  return{side:z<(lo+hi)/2?'under':'over',...firstBox(inst),gap:CLEAR.gap[0],min:CLEAR.width[0],skip:new Set(),path:false,at:null,piece:null};
};
// Where the plate comes from when it is put in.
const wayIn=()=>S.clear.side==='under'?'below':'above';
const clearFrom=inst=>JSON.stringify([inst.uid,inst.diff?inst.diff.params:null]);
// Another plate, or another cut of it (undo): the settings of its cut, or fresh ones after those of another.
function takeSettings(inst){
  const c=S.clear,from=clearFrom(inst);if(c.from===from)return;
  const had=c.from&&JSON.parse(c.from)[1],old=inst.diff&&inst.diff.params;
  if(old){
    const turned=old.over!==chassisOver(),b=old.box;
    Object.assign(c,{side:old.side,box:turned?{...b,x0:-b.x1,x1:-b.x0}:{...b},sym:old.sym,gap:old.gap,min:old.min,skip:new Set(old.skip),path:!!old.path,exact:old.exact,at:turned?[-old.at[0],old.at[1]]:old.at.slice(),piece:null});
  }else if(had&&JSON.parse(c.from)[0]!==inst.uid)Object.assign(c,freshClear(inst));
  c.from=from;c.failed=c.res=null;
}
// The frame starts round the plate, as far as the chassis goes there.
function firstBox(inst){
  const plate=bboxOf(worldOutline(clearPlate(inst)).map(worldToChassis)),[cx0,cx1]=cutRange(S.chassisBase.parts,{dir:'x',tilt:0}),[cy0,cy1]=cutRange(S.chassisBase.parts,{dir:'y',tilt:0});
  let x0=Math.max(plate.x0,cx0),x1=Math.min(plate.x1,cx1),y0=Math.max(plate.y0,cy0),y1=Math.min(plate.y1,cy1);
  if(x1-x0<2){x0=cx0;x1=cx1;}
  if(y1-y0<2){y0=cy0;y1=cy1;}
  const sym=x0<0&&x1>0;if(sym){x1=Math.max(-x0,x1);x0=-x1;}
  return{sym,box:{x0:tenth(x0),y0:tenth(y0),x1:tenth(x1),y1:tenth(y1)}};
}
// The subtract tool was taken, with a plate picked.
export function startClear(){
  const inst=sel();
  const chassis=chassisKey();
  if(!S.clear||S.clear.chassis!==chassis){
    S.clear={step:'range',exact:true,...freshClear(inst),framing:false,placing:false,chassis,from:null,failed:null,res:null,slab:null};
  }
  if(!isPocket(inst))takeSettings(inst);
  if(!S.chassisOn){S.chassisOn=true;storeChassis();}
  refresh();lookAtChassis();
}
export function stopClear(){
  if(S.clear){S.clear.framing=S.clear.placing=false;S.clear.failed=null;}
  stopExact();stopPocket();
  clearTimeout(clearJob.timer);
}
const lookAtChassis=()=>showView(S.clear.side==='under'?'bottom':'top');
// From the side the plate is on, close enough to work inside the frame.
function lookAtBox(){
  const{box:b}=S.clear,ring=[[b.x0,b.y0],[b.x1,b.y0],[b.x1,b.y1],[b.x0,b.y1]].map(chassisToWorld),q=bboxOf(ring);
  lookAtChassis();frameSpot(q.x1-q.x0,q.y1-q.y0,[(q.x0+q.x1)/2,(q.y0+q.y1)/2,S.chassisPos.z]);
}
/* The heights (chassis mm) the plate takes, or its template where that is thicker: both rest with the same
   face against the chassis. level: that face. */
function clearHeights(inst){
  const T=Math.max(inst.thick,stlThickness(inst)),under=S.clear.side==='under';
  const level=inst.z+(under?inst.thick:0)-S.chassisPos.z;
  return under?{level,z0:level-T,z1:level}:{level,z0:level,z1:level+T};
}
function clearKey(inst){
  const{x,y,rot}=S.chassisPos,{z0,z1}=clearHeights(inst),{side,box,gap,min,skip,path}=S.clear,{outline}=clearPlate(inst);
  return JSON.stringify([inst.uid,inst.diff?inst.diff.steps.length:-1,outline.length,polyArea(outline),inst.x,inst.y,inst.rot,!!inst.flip,z0,z1,x,y,rot,side,box,gap,min,[...skip].sort(),path]);
}
// The shape for the plate as it lies now, or null while it is still to be worked out.
function clearShape(inst){
  const r=S.clear.res;
  return r&&r.key===clearKey(inst)&&r.part===S.chassisPart&&r.outline===clearPlate(inst).outline?r.shape:null;
}
function workOut(inst){
  const c=S.clear,plate=clearPlate(inst),{z0,z1}=clearHeights(inst),at=[z0.toFixed(3),z1.toFixed(3),[...c.skip].sort(),c.side].join('|');
  if(!c.slab||c.slab.at!==at||c.slab.part!==S.chassisPart)c.slab={at,part:S.chassisPart,meshes:clearSlab(cutterParts(),chassisTrims(),z0,z1),way:clearSlab(cutterParts(),chassisTrims(),z0,z1,wayIn())};
  let shape;
  try{
    const over=meshes=>obstacles(S.chassisBase,chassisTrims(),c.box,z0,z1,meshes);
    shape=freeShape(worldOutline(plate).map(worldToChassis),over(c.path?c.slab.way:c.slab.meshes),c.gap,c.min);
    shape.stuck=c.path?null:blockedCells(shape,over(c.slab.way)); // null: the way in is clear
  }
  catch(err){console.warn('clearance failed',err);return;}
  c.res={key:clearKey(inst),part:S.chassisPart,outline:plate.outline,shape};
  const id=c.at?pieceAtPoint(shape,...c.at):0;c.piece=shape.pieces.some(p=>p.id===id)?id:null; // null: the largest
}
function queueShape(inst){
  if(clearShape(inst))return;
  clearTimeout(clearJob.timer);
  clearJob.timer=setTimeout(()=>{
    const now=clearShown()&&sel();if(!now||S.drag&&S.drag.type!=='clear3d')return;
    if(!clearShape(now))workOut(now);
    syncClear3D(now);
  },CLEAR_WAIT);
}
// A point well inside the piece, by which it is found again when the shape is worked out anew.
function pointInPiece(shape,id){
  const{cell,x0,y0,W}=shape.blocks,cells=[];shape.label.forEach((v,k)=>{if(v===id)cells.push(k);});
  const every=Math.max(1,Math.floor(cells.length/300)),spots=cells.filter((k,i)=>i%every===0).map(k=>[x0+(k%W+0.5)*cell,y0+(Math.floor(k/W)+0.5)*cell]);
  for(const r of[5,3,2,1,0.5]){const p=spots.find(q=>insidePiece(shape,id,...q,r));if(p)return p;}
  return spots[0];
}
const pickPiece=(shape,id)=>{S.clear.piece=id;S.clear.at=pointInPiece(shape,id);};
// How much of the piece cannot be put in (mm²); less than 1 is only the grid.
function stuckArea(shape,piece){
  if(!shape||!piece||!shape.stuck)return 0;
  const n=shape.stuck.reduce((s,v,k)=>v&&shape.label[k]===piece.id?s+1:s,0)*shape.blocks.cell**2;
  return n>=1?n:0;
}
const pickedPiece=shape=>shape&&(shape.pieces.find(p=>p.id===S.clear.piece)||shape.pieces[0])||null;
// A side of the frame at v: kept 2 mm from the other one, and with symmetry the other side follows.
function setBoxSide(side,v){
  const b={...S.clear.box},lo=side[1]==='0';v=tenth(clamp(v,-CLEAR_REACH,CLEAR_REACH));
  if(side[0]==='x'&&S.clear.sym){const x=Math.max(1,Math.abs(v));b.x0=-x;b.x1=x;}
  else{const other=b[side[0]+(lo?'1':'0')];b[side]=lo?Math.min(v,other-2):Math.max(v,other+2);}
  S.clear.box=b;
}

/* ---------- new screw holes of the chassis ---------- */
// Kept for a built-in chassis as it is before it is turned over; other chassis have theirs turned with them.
const drillSide=()=>S.chassisBase.pack&&S.chassisBase.pack.over?-1:1;
export function chassisDrillsHere(){return S.chassisBase?S.chassisDrills.filter(d=>d.chassis===chassisKey()):[];}
// Its places (chassis mm): two with symmetry, unless it lies on the centre line.
export function drillSpots(d){
  const x=d.x*drillSide();
  return d.mirror&&Math.abs(d.x)>0.01?[[x,d.y],[-x,d.y]]:[[x,d.y]];
}
const pickedDrill=()=>{const list=chassisDrillsHere();return list.find(d=>d.id===S.selectedChassisDrillId)||list.at(-1)||null;};
export function dropLinkedDrills(){
  S.marks=S.marks.filter(m=>!m.drill);
  if(!S.marks.some(m=>m.id===S.selectedMarkId))S.selectedMarkId=S.marks.length?S.marks.at(-1).id:null;
}
/* The holes that lie in the piece become drill items of the plate, at least as wide as an M2 screw. They are
   made anew whenever a hole or the cut line changes. */
function linkDrills(inst,shape,piece){dropLinkedDrills();S.marks.push(...drillMarks(inst,shape,piece));}
function drillMarks(inst,shape,piece){
  const marks=[];
  chassisDrillsHere().forEach(d=>drillSpots(d).forEach(p=>{
    if(!insidePiece(shape,piece.id,...p,Math.max(d.d,2)/2+0.1))return;
    const[x,y]=invXform(inst,chassisToWorld(p)).map(v=>Math.round(v*1000)/1000);
    marks.push({id:S.markSeq++,type:'drill',x,y,dia:Math.max(d.d,2),mirror:false,cols:1,rows:1,px:DRILL_PITCH[0],py:DRILL_PITCH[1],drill:d.id,chassis:d.d});
  }));
  return marks;
}
const clearLine=()=>auxInst()?S.auxLines.find(fitsChassis)||null:null;
function changeDrills(act){
  const inst=sel(),shape=inst&&clearShape(inst),piece=pickedPiece(shape);
  pushHistory();act();
  if(piece&&clearLine())linkDrills(inst,shape,piece);
  refresh();
}
function addChassisDrill([x,y]){
  if(S.chassisDrills.length>=CHASSIS_DRILL.max){toast(t('clear.drillMax',{0:CHASSIS_DRILL.max}));return;}
  const last=pickedDrill();
  changeDrills(()=>{
    const d={id:S.chassisDrillSeq++,x:x*drillSide(),y,d:last?last.d:CHASSIS_DRILL.d[0],mirror:last?last.mirror:true,chassis:chassisKey()};
    S.chassisDrills.push(d);S.selectedChassisDrillId=d.id;
  });
}
function editChassisDrill(change){
  const d=pickedDrill();if(!d)return;
  if(Object.keys(change).every(k=>d[k]===change[k])){syncClear3D(sel());return;}
  changeDrills(()=>Object.assign(d,change));
}
// What to know about a hole: {info: the material it goes through, warns}.
function drillReport(inst,d,shape){
  const spots=drillSpots(d),r=d.d/2,{level}=clearHeights(inst),warns=[],warn=key=>{const s=t(key,{0:fmt(CHASSIS_DRILL.edge,0),1:fmt(CHASSIS_DRILL.rim,1)});if(!warns.includes(s))warns.push(s);};
  const piece=pickedPiece(shape),meshes=S.chassisPart.parts.map(p=>p.mesh),{axles}=S.chassisPart,treads=axleTreads(axles);
  let info='';
  spots.forEach((p,i)=>{
    const{spans,edge}=drillPath(meshes,...p,r,level,CHASSIS_DRILL.edge);
    if(!i)info=spans.length?t('clear.through',{0:listJoin(spans.map(s=>fmt(s[1]-s[0],1)+' mm'+t('punct.open')+'Z '+fmt(s[0],1)+' – '+fmt(s[1],1)+t('punct.close')))}):'';
    if(!spans.length)warn('clear.warnNone');else if(edge)warn('clear.warnEdge');
    if(axles.some(a=>Math.abs(p[1]-a.y)<r+2&&Math.abs(p[0])<Math.max(treads.front||0,treads.rear||0,40)/2)
      ||tirePlaces(axles,S.chassisTires,tireFacing(S.chassisBase.pack,S.chassisPos.rot)).some(w=>Math.abs(p[0]-w.x)<w.w/2+r&&Math.abs(p[1]-w.y)<w.d/2+r))warn('clear.warnAxle');
    if(piece&&!insidePiece(shape,piece.id,...p,Math.max(r,1)+CHASSIS_DRILL.rim))warn('clear.warnRim');
    const w=chassisToWorld(p);
    if(clearPlate(inst).holes.some(h=>{const q=xform(inst,h);return Math.hypot(q[0]-w[0],q[1]-w[1])<h[2]+Math.max(r,1);}))warn('clear.warnHole');
  });
  const near=Math.min(...S.chassisPart.data.holes.map(h=>Math.hypot(h[0]-spots[0][0],h[1]-spots[0][1])));
  return{info:[info,Number.isFinite(near)&&t('clear.nearest',{0:fmt(near,2)})].filter(Boolean).join(t('punct.clauseSep')),warns};
}

/* ---------- the cut line ---------- */
// The shape and the piece picked, worked out now if need be; null with a word to the user when there is none.
function readyPiece(inst){
  if(!clearShape(inst))workOut(inst);
  const shape=clearShape(inst),piece=pickedPiece(shape);
  if(!piece){toast(t('clear.none'));return null;}
  return{shape,piece};
}
function addClearLine(){
  const inst=sel(),got=inst&&readyPiece(inst);if(!got)return;
  const old=clearLine();
  putClearLine(inst,got,got.piece,'clear');toast(t(old?'clear.updated':'clear.added'));
}
// Makes cut {pts, voids} (chassis mm) the cut line of the plate, in place of the one before. face: 'clear' or 'cad'.
function clearCutLine(inst,cut,face){
  const c=S.clear;
  const local=pts=>{const out=pts.map(p=>invXform(inst,chassisToWorld(p)).map(v=>Math.round(v*1e6)/1e6));return polyArea(out)<0?out.reverse():out;};
  const pts=local(cut.pts),{level}=clearHeights(inst);
  const line={id:1,kind:'loop',base:pts,inset:0,pts:pts.map(p=>p.slice()),removeSign:1,mirror:false,datumIdx:null,tag:null,
    src:{face,z:Math.round(level*100)/100,side:c.side,thick:inst.thick,gap:c.gap}};
  if(cut.voids.length)line.voids=cut.voids.map(local);
  return line;
}
function putClearLine(inst,{shape,piece},cut,face){
  const line=clearCutLine(inst,cut,face);
  pushHistory();ensureAuxTarget(true);
  const old=clearLine();S.auxLines=S.auxLines.filter(l=>l!==old);line.id=old?old.id:S.auxSeq++;
  S.auxLines.push(line);S.selectedAuxId=line.id;S.auxNode=null;
  linkDrills(inst,shape,piece);
  refresh();
  $('#glLoopApply').scrollIntoView({block:'nearest'});
}

/* ---------- the cut itself, in one step ---------- */
const skipOf=(items,lost)=>new Set([...items.map(q=>q.key),...lost.map(r=>'roller:'+r.id)]);
/* Runs the cut (or none: cut null) and all that was done to the plate since. When something no longer fits the
   plate stays as it is, and the user is asked whether to leave that out: go(skip) goes on. True once it is done. */
function runOnPlate(inst,cut,params,skip,go){
  const from=inst.diff?inst.diff.from:diffSource(inst),run=runDiff(from,cut,inst.diff?inst.diff.steps:[],skip,inst);
  const lost=lostRollers(inst,run.plate),news=lost.filter(r=>!skip.has('roller:'+r.id));
  if(run.failed.some(q=>q.key.startsWith('cut:lines'))){toast(t('diff.cannot'),6000);return false;}
  if(run.failed.length||news.length){
    S.clear.failed={key:clearKey(inst),items:[...run.failed.map(q=>q.step?t('diff.step',{0:q.step})+t('punct.colon')+q.text:q.text),...news.map(r=>t('diff.roller',{0:fmt(r.dia,0)}))],go:()=>go(new Set([...skip,...skipOf(run.failed,news)]))};
    syncClear3D(inst);const box=$('#glDiffFail');box.scrollIntoView({block:'nearest'});$('#glDiffSkip').focus();return false;
  }
  pushHistory();
  if(clearLine()&&auxInst()===inst){S.auxLines=S.auxLines.filter(l=>!fitsChassis(l));if(!S.auxLines.some(l=>l.id===S.selectedAuxId))S.selectedAuxId=S.auxLines.length?S.auxLines.at(-1).id:null;dropLinkedDrills();}
  replacePlate(inst,run.plate);
  inst.diff=cut?{from,cut:{line:cut.line,marks:cut.marks.filter((m,i)=>!skip.has('cut:marks'+i))},params,place:diffPlace(inst),steps:run.steps}:null;
  if(inst.isJig&&!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  Object.assign(S.clear,{from:clearFrom(inst),failed:null});
  refresh();return true;
}
// The shape worked out becomes the cut of the plate, in place of the one before.
function applyDiff(inst,got,cut,face,said=t('diff.applied',{0:fmt(cut.area,0)}),skip=new Set()){
  const c=S.clear,at=c.at||pointInPiece(got.shape,got.piece.id);
  const params={chassis:chassisKey(),name:chassisName(),over:chassisOver(),side:c.side,box:{...c.box},sym:c.sym,gap:c.gap,min:c.min,skip:[...c.skip],path:c.path,at,exact:c.exact};
  if(runOnPlate(inst,{line:clearCutLine(inst,cut,face),marks:drillMarks(inst,got.shape,got.piece)},params,skip,more=>applyDiff(inst,got,cut,face,said,more)))toast(said,6000);
}
function dropDiff(inst,skip=new Set()){
  if(runOnPlate(inst,null,null,skip,more=>dropDiff(inst,more)))toast(t('diff.dropped'));
}
// Why the cut of the plate cannot be changed now, or ''.
function diffProblem(inst){
  return!inst.diff?'':!diffHere(inst)?t('diff.other',{0:inst.diff.params.name||inst.diff.params.chassis}):!diffIntact(inst)?t('diff.broken'):'';
}
const wantsExact=()=>exact.there&&S.clear.exact;
// want: 'apply' cuts the plate, 'line' adds a cut line to the design.
function cutNow(want){
  if(exact.job){stopExact();syncClear3D(sel());return;}
  if(wantsExact()){cutExactly(want);return;}
  if(want==='line'){addClearLine();return;}
  const inst=sel(),got=inst&&readyPiece(inst);if(got)applyDiff(inst,got,got.piece,'clear');
}

/* ---------- the exact cut ----------
   The same shape from the CAD backend (js/cad-client.js), where there is one. exact.job: the cut under way,
   {stop, want, key, part, outline}; it is given up when anything it was asked for changes. */
const exact={there:false,asking:null,job:null};
export function cadHere(){return exact.there;}
export function stopExact(){if(exact.job)exact.job.stop.abort();exact.job=null;exact.asking=null;}
const exactHolds=(job,inst)=>!!inst&&clearKey(inst)===job.key&&S.chassisPart===job.part&&inst.outline===job.outline;
async function cutExactly(want){
  const inst=sel(),got=inst&&readyPiece(inst),base=S.chassisBase;if(!got)return;
  if(!base.pack){
    if(!base.cad||!base.cad.sha256){toast(t('cad.needFile'),6000);return;}
    if(!uploadAgreed()){exact.asking=want;syncClear3D(inst);$('#glCadYes').focus();return;}
  }
  const{box,gap,min}=S.clear,{z0,z1}=clearHeights(inst),job=exact.job={stop:new AbortController(),want,key:clearKey(inst),part:S.chassisPart,outline:inst.outline};
  exact.asking=null;S.clear.failed=null;syncClear3D(inst);
  let found=null,said='';
  try{
    const res=await cadCut(base,chassisTrims(),{outline:worldOutline(clearPlate(inst)).map(worldToChassis),z0,z1,box,gap,min,path:S.clear.path?wayIn():null,parts:cutterParts().map(p=>p.id)},{bytes:chassisStepBytes(),signal:job.stop.signal});
    found=closestPiece(res.pieces,got.shape,got.piece.id);
    said=found?t(want==='apply'?'diff.exactly':'cad.added',{0:fmt(found.area,0),1:fmt(got.piece.area,0)})+(res.removed?'':t('punct.clauseSep')+t('cad.untouched')):t('cad.noPiece');
  }catch(e){
    if(!e.key)e.code!=='aborted'&&console.warn('exact cut failed',e);
    said=t(e.key||'cad.failed');
  }
  if(exact.job!==job)return; // cancelled, or overtaken
  exact.job=null;
  if(found&&exactHolds(job,sel())){
    if(want==='apply'){applyDiff(inst,got,found,'cad',said);return;}
    putClearLine(inst,got,found,'cad');
  }else syncClear3D(sel());
  toast(said,6000);
}
function syncExact(inst){
  if(exact.job&&!exactHolds(exact.job,inst)){stopExact();toast(t('cad.changed'),6000);}
  const busy=!!exact.job;
  $('#glCad').hidden=!exact.there;$('#glCad').setAttribute('aria-busy',String(busy));
  $('#glCadAsk').hidden=!exact.asking;$('#glCadBusy').hidden=!busy;
  $$('[data-cut-exact]').forEach(b=>{const on=(b.dataset.cutExact==='1')===S.clear.exact;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.disabled=busy;});
}
// The buttons that cut; the one whose exact cut is under way cancels it.
function syncApply(inst,piece){
  const c=S.clear,job=exact.job,stop=diffProblem(inst),at=partsAt(inst),none=at.length>0&&at.every(p=>c.skip.has(p.id)),off=!piece||!!stop||none||!!exact.asking;
  if(c.failed&&c.failed.key!==clearKey(inst))c.failed=null;
  const list=S.chassisBase.parts.length>1?at:[];
  $('#glDiffParts').hidden=!list.length;
  const html=list.map(p=>'<label class="check-row"><input type="checkbox" data-cutter="'+escapeHTML(p.id)+'"'+(c.skip.has(p.id)?'':' checked')+'> <span>'+escapeHTML(packText(p.name)||p.id)+'</span></label>').join('');
  if($('#glDiffPartList').innerHTML!==html&&!$('#glDiffPartList').contains(document.activeElement))$('#glDiffPartList').innerHTML=html;
  $$('[data-cutter]').forEach(b=>{b.checked=!c.skip.has(b.dataset.cutter);});
  const again=$('#glDiffApply'),line=$('#glClearAdd'),name=t(inst.diff?'diff.again':'diff.apply');
  again.textContent=job&&job.want==='apply'?t('cad.cancel'):wantsExact()?name:t('diff.roughly',{0:name});again.disabled=job?job.want!=='apply':off||!!c.failed;
  line.textContent=job&&job.want==='line'?t('cad.cancel'):t(clearLine()?'clear.update':'clear.add');line.disabled=job?job.want!=='line':off;line.hidden=!!inst.diff;
  $('#glPocketMake').hidden=!exact.there||!!clearPlate(inst).template;$('#glPocketMake').disabled=!!job||!!c.failed||none;
  $('#glDiffDrop').hidden=!inst.diff;$('#glDiffDrop').disabled=!!stop||!!job||!!c.failed;
  const note=stop||(none?t('diff.noParts'):diffStale(inst)?t('diff.stale'):'');$('#glDiffNote').textContent=note;$('#glDiffNote').hidden=!note;
  $('#glDiffFail').hidden=!c.failed;$('#glDiffFails').innerHTML=c.failed?c.failed.items.map(q=>'<li>'+escapeHTML(q)+'</li>').join(''):'';
}
function lookForBackend(){
  if(!exact.there&&(S.clear.step==='cut'||pocketPane3D()))cadReady().then(ok=>{if(ok&&!exact.there){exact.there=true;if(clearOn()&&outlinePane3D()&&sel())syncClear3D(sel());}});
}
// Holes of the plate that can hold it onto the template: whole M2 holes with material around them.
function wholeHoles(inst,shape,piece){
  return clearPlate(inst).holes.filter(h=>isM2(h)&&insidePiece(shape,piece.id,...worldToChassis(xform(inst,h)),h[2]+CHASSIS_DRILL.rim)).length;
}
function clearWarnings(inst,shape){
  if(!shape.pieces.length)return[t(shape.offer<1?'clear.off':shape.failed?'clear.failed':'clear.none')];
  const piece=pickedPiece(shape),free=shape.pieces.reduce((s,p)=>s+p.area,0),n=wholeHoles(inst,shape,piece);
  const stuck=stuckArea(shape,piece);
  return[stuck&&t('clear.stuck',{0:fmt(stuck,0)}),free<shape.offer*0.2&&t('clear.little'),shape.short>=1&&t('clear.short',{0:fmt(shape.short,0)}),n<2&&t('clear.fewHoles',{0:n})].filter(Boolean);
}

/* ---------- panel ---------- */
export function syncClear3D(inst){
  const pocket=syncPocket3D(inst&&clearOn()&&outlinePane3D()?inst:null),open=!!inst&&!pocket&&clearShown(),c=S.clear;
  if(pocket)lookForBackend();
  $('#glClear').hidden=!open;$('#gl').style.cursor=open&&(c.framing||c.placing)?'crosshair':'';
  if(!open){stopExact();markClear(null);return;}
  takeSettings(inst);
  const wrong=!!inst.diff&&!diffHere(inst),shape=wrong?null:clearShape(inst),press=(el,on)=>{el.classList.toggle('on',on);el.setAttribute('aria-pressed',String(on));};
  $$('[data-clear-step]').forEach(b=>press(b,b.dataset.clearStep===c.step));
  $$('[data-clear-side]').forEach(b=>press(b,b.dataset.clearSide===c.side));
  $('#glClearRange').hidden=c.step!=='range';$('#glClearHoles').hidden=c.step!=='holes';$('#glClearCut').hidden=c.step!=='cut';
  const set=(el,v)=>{if(document.activeElement!==el||el.value==='')el.value=v;};
  $$('[data-clear-side-of]').forEach(el=>set(el,fmt(c.box[el.dataset.clearSideOf],1)));
  press($('#glClearSym'),c.sym);press($('#glClearFrame'),c.framing);press($('#glDrillAdd'),c.placing);
  set($('#glClearGap'),fmt(c.gap,1));set($('#glClearMin'),fmt(c.min,1));
  if(c.step==='holes')syncDrills(inst,shape);
  const piece=pickedPiece(shape);
  $('#glClearPieces').innerHTML=(shape?shape.pieces:[]).map((p,i)=>'<button class="btn'+(p===piece?' on':'')+'" data-clear-piece="'+p.id+'" aria-pressed="'+(p===piece)+'">'+(i+1)+t('punct.sep')+fmt(p.area,0)+' mm²</button>').join('');
  $('#glClearPieces').hidden=!shape||shape.pieces.length<2;
  if(shape)$('#glClearPathRow').hidden=!c.path&&!stuckArea(shape,piece); // while it is worked out: as before
  $('#glClearPath').checked=c.path;
  syncExact(inst);syncApply(inst,piece);lookForBackend();
  const info=$('#glClearInfo'),warn=$('#glClearWarn'),bad=shape&&c.step!=='holes'?clearWarnings(inst,shape):[];
  info.textContent=wrong?'':!shape?t('clear.working'):piece&&c.step!=='holes'?t('clear.area',{0:fmt(piece.area,0),1:shape.pieces.length}):'';info.hidden=!info.textContent;
  warn.textContent=bad.join(t('punct.clauseSep'));warn.hidden=!bad.length;
  markClear(inst,shape);if(!wrong)queueShape(inst);
}
function syncDrills(inst,shape){
  const list=chassisDrillsHere(),d=pickedDrill(),others=S.chassisDrills.length-list.length,set=(id,v)=>{const el=$(id);if(document.activeElement!==el)el.value=v;};
  $('#glDrillList').innerHTML=list.map((q,i)=>'<button class="btn'+(q===d?' on':'')+'" data-chassis-drill="'+q.id+'" aria-pressed="'+(q===d)+'">H'+(i+1)+t('punct.sep')+'Ø'+fmt(q.d,1)+(drillSpots(q).length>1?' ×2':'')+'</button>').join('');
  $('#glDrillList').hidden=$('#glDrillEdit').hidden=!d;
  const rep=d?drillReport(inst,d,shape):{info:'',warns:[]};
  if(d){
    set('#glDrillX',fmt(d.x*drillSide(),2));set('#glDrillY',fmt(d.y,2));set('#glDrillD',fmt(d.d,1));
    $('#glDrillSym').classList.toggle('on',d.mirror);$('#glDrillSym').setAttribute('aria-pressed',String(d.mirror));
  }
  const info=$('#glDrillInfo'),warn=$('#glDrillWarn'),note=$('#glDrillNote');
  info.textContent=rep.info;info.hidden=!rep.info;
  warn.textContent=[...rep.warns,others&&t('clear.drillOther',{0:others})].filter(Boolean).join(t('punct.clauseSep'));warn.hidden=!warn.textContent;
  note.textContent=t('clear.drillNote',{0:fmt(S.clear.gap,1)});
}

/* ---------- drawing ---------- */
const clearDrawn={shape:null,piece:null,tex:null}; // the picture of the shape, kept while it stays the same
// One pixel per cell: obstacles red, the piece green, other pieces paler, what the plate does not reach striped
// yellow, what cannot be put in striped red.
function shapeTexture(shape,piece){
  if(clearDrawn.tex&&clearDrawn.shape===shape&&clearDrawn.piece===piece)return clearDrawn.tex;
  if(clearDrawn.tex)clearDrawn.tex.dispose();
  const{W,H,pad,block}=shape.blocks,data=new Uint8Array(W*H*4),ids=new Set(shape.pieces.map(p=>p.id));
  const rgb=v=>{const q=new THREE.Color(v);return[q.r,q.g,q.b].map(k=>Math.round(k*255));},red=rgb('#e5484d'),green=rgb('#30a46c'),yellow=rgb('#f5b301');
  for(let j=pad;j<H-pad;j++)for(let i=pad;i<W-pad;i++){
    const k=j*W+i,id=shape.label[k],px=block[k]||shape.stuck&&shape.stuck[k]&&(i+j)%14<7?[...red,block[k]?190:235]:ids.has(id)?[...green,piece&&id===piece.id?205:90]:shape.missing[k]&&(i+j)%14<6?[...yellow,220]:null;
    if(px)data.set(px,k*4);
  }
  const tex=new THREE.DataTexture(data,W,H,THREE.RGBAFormat);
  tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;
  Object.assign(clearDrawn,{shape,piece,tex});return tex;
}
function markClear(inst,shape){
  if(!inst){if(S.gl&&S.gl.clearMark)setMark('clearMark',null);return;}
  const mark=new THREE.Group(),{x,y,z,rot}=S.chassisPos,{level}=clearHeights(inst),{box,step}=S.clear,color=new THREE.Color(CV.sel);
  const see=(geo,mat,order)=>{const m=new THREE.Mesh(geo,mat);m.renderOrder=order;mark.add(m);};
  if(shape){
    const{x0,y0,W,H,cell}=shape.blocks,geo=new THREE.PlaneGeometry(W*cell,H*cell);geo.translate(x0+W*cell/2,y0+H*cell/2,level);
    see(geo,new THREE.MeshBasicMaterial({map:shapeTexture(shape,pickedPiece(shape)),transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}),3);
  }
  const bar=(ring,c,order,opacity=1)=>see(ringBar(ring,level),new THREE.MeshBasicMaterial({color:c,opacity,depthTest:false,transparent:true}),order);
  bar([[box.x0,box.y0],[box.x1,box.y0],[box.x1,box.y1],[box.x0,box.y1]],color,4);
  if(inst.diff)bar(worldOutline(clearPlate(inst)).map(worldToChassis),new THREE.Color(CV.plateStroke),2,0.35); // the plate before the cut
  const picked=pickedDrill();
  chassisDrillsHere().forEach(d=>drillSpots(d).forEach(([cx,cy])=>{
    const r=d.d/2+0.35,ring=Array.from({length:24},(_,k)=>[cx+Math.cos(k*Math.PI/12)*r,cy+Math.sin(k*Math.PI/12)*r]);
    bar(ring,step==='holes'&&d===picked?color:new THREE.Color(CV.remove),5);
  }));
  mark.position.set(x,y,z);mark.rotation.z=rot*Math.PI/180;
  setMark('clearMark',mark);
}

/* ---------- pointer ---------- */
// The pointer on the level of the plate, in chassis mm, or null.
function clearPoint(e){
  const inst=sel(),w=levelPoint(e,S.chassisPos.z+clearHeights(inst).level);
  return w&&worldToChassis(w);
}
const inBox=([x,y],m=0)=>{const b=S.clear.box;return x>=b.x0-m&&x<=b.x1+m&&y>=b.y0-m&&y<=b.y1+m;};
// A drag draws the frame anew after 拖曳框選, or moves the sides under the pointer.
export function clearGrab(e){
  if(!clearShown()||S.clear.step!=='range')return false;
  const p=clearPoint(e);if(!p)return false;
  const c=S.clear,was={box:c.box};
  if(c.framing){S.drag={type:'clear3d',from:p,was};return true;}
  const off=e.pointerType==='touch'?20:9,q=clearPoint({clientX:e.clientX+off,clientY:e.clientY}),near=q?Math.hypot(q[0]-p[0],q[1]-p[1]):0,b=c.box;
  if(!inBox(p,near))return false;
  const pick=(v,lo,hi,a)=>Math.abs(v-hi)<=near&&Math.abs(v-hi)<=Math.abs(v-lo)?a+'1':Math.abs(v-lo)<=near?a+'0':null;
  const sides=[pick(p[0],b.x0,b.x1,'x'),pick(p[1],b.y0,b.y1,'y')].filter(Boolean);
  if(!sides.length)return false;
  S.drag={type:'clear3d',sides,was};return true;
}
export function clearDrag(e){
  const p=clearPoint(e),d=S.drag,c=S.clear;if(!p)return;
  const snap=v=>S.snapOn?Math.round(v*2)/2:v;
  if(d.sides)d.sides.forEach(side=>setBoxSide(side,snap(p[side[0]==='x'?0:1])));
  else{
    const lim=v=>tenth(clamp(snap(v),-CLEAR_REACH,CLEAR_REACH)),xs=[lim(d.from[0]),lim(p[0])].sort((a,b)=>a-b),ys=[lim(d.from[1]),lim(p[1])].sort((a,b)=>a-b);
    if(c.sym){const x=Math.max(Math.abs(xs[0]),Math.abs(xs[1]));xs[0]=-x;xs[1]=x;}
    if(xs[1]-xs[0]<2||ys[1]-ys[0]<2)return;
    c.box={x0:xs[0],y0:ys[0],x1:xs[1],y1:ys[1]};d.drawn=true;
  }
  syncClear3D(sel());
}
export function clearDrop(back=false){
  const d=S.drag;S.drag=null;
  if(back)S.clear.box=d.was.box;else if(d.drawn)S.clear.framing=false;
  syncClear3D(sel());
}
// A tap puts a hole down, or picks a hole or a piece. True when it was meant for this pane.
export function clearTap(e){
  if(!clearShown())return false;
  const p=clearPoint(e),c=S.clear;if(!p)return false;
  if(c.step==='holes'){
    if(c.placing){c.placing=false;addChassisDrill(p.map(v=>S.snapOn?Math.round(v*2)/2:Math.round(v*100)/100));return true;}
    const hit=chassisDrillsHere().find(d=>drillSpots(d).some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<d.d/2+1.5));
    if(hit){S.selectedChassisDrillId=hit.id;syncClear3D(sel());return true;}
  }
  if(c.step==='cut'){
    const shape=clearShape(sel()),id=shape&&pieceAtPoint(shape,...p);
    if(id&&shape.pieces.some(q=>q.id===id)){pickPiece(shape,id);syncClear3D(sel());return true;}
  }
  return inBox(p); // not a pick of the chassis behind the frame
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initClear3D(){
  const again=()=>syncClear3D(sel());
  $$('[data-clear-step]').forEach(b=>b.onclick=()=>{S.clear.step=b.dataset.clearStep;S.clear.framing=S.clear.placing=false;refresh();if(S.clear.step!=='range')lookAtBox();});
  $$('[data-clear-side]').forEach(b=>b.onclick=()=>{S.clear.side=b.dataset.clearSide;again();lookAtChassis();});
  $('#glClearFrame').onclick=()=>{
    const c=S.clear;c.framing=!c.framing;again();
    if(c.framing){lookAtChassis();toast(t('clear.frameHint'));}
  };
  $('#glClearFit').onclick=()=>{
    const inst=sel(),c=S.clear,up=c.side==='under',floor=recessFloor(cutterParts(),chassisTrims(),c.box,up);
    if(floor===null){toast(t('clear.noFloor'));return;}
    const z=Math.round((S.chassisPos.z+floor-(up?inst.thick:0))*100)/100;
    if(z!==inst.z){pushHistory();inst.z=z;refresh();}
    toast(t('clear.fitted',{0:fmt(z,2)}));
  };
  $$('[data-clear-side-of]').forEach(el=>el.addEventListener('change',()=>{
    const v=parseFloat(el.value),side=el.dataset.clearSideOf;if(Number.isFinite(v))setBoxSide(side,v);
    el.value=fmt(S.clear.box[side],1);again();
  }));
  $('#glClearSym').onclick=()=>{const c=S.clear;c.sym=!c.sym;if(c.sym)setBoxSide('x1',Math.max(Math.abs(c.box.x0),Math.abs(c.box.x1)));again();};
  const num=(id,key,[,lo,hi])=>$(id).addEventListener('change',e=>{
    const v=parseFloat(e.target.value);if(Number.isFinite(v))S.clear[key]=tenth(clamp(v,lo,hi));
    e.target.value=fmt(S.clear[key],1);again();
  });
  num('#glClearGap','gap',CLEAR.gap);num('#glClearMin','min',CLEAR.width);
  $('#glClearPieces').onclick=e=>{const b=e.target.closest('[data-clear-piece]');const shape=b&&clearShape(sel());if(shape){pickPiece(shape,Number(b.dataset.clearPiece));again();}};
  const cutButton=want=>$(want==='apply'?'#glDiffApply':'#glClearAdd');
  $('#glClearAdd').onclick=()=>cutNow('line');$('#glDiffApply').onclick=()=>cutNow('apply');
  $('#glDiffDrop').onclick=()=>dropDiff(sel());
  $('#glDiffSkip').onclick=()=>{const{go}=S.clear.failed;S.clear.failed=null;go();};
  $('#glDiffKeep').onclick=()=>{S.clear.failed=null;again();$('#glDiffApply').focus();};
  $('#glDiffPartList').onchange=e=>{const id=e.target.dataset.cutter;if(!S.clear.skip.delete(id))S.clear.skip.add(id);again();};
  $('#glClearPath').onchange=e=>{S.clear.path=e.target.checked;again();};
  $$('[data-cut-exact]').forEach(b=>b.onclick=()=>{S.clear.exact=b.dataset.cutExact==='1';again();});
  $('#glCadYes').onclick=()=>{const want=exact.asking;setUploadAgreed(true);renderChassisUI();cutExactly(want);cutButton(want).focus();};
  $('#glCadNo').onclick=()=>{const want=exact.asking;exact.asking=null;again();cutButton(want).focus();};
  $('#glDrillAdd').onclick=()=>{
    const c=S.clear;c.placing=!c.placing;again();
    if(c.placing){lookAtBox();toast(t('clear.drillHint'));}
  };
  $('#glDrillList').onclick=e=>{const b=e.target.closest('[data-chassis-drill]');if(b){S.selectedChassisDrillId=Number(b.dataset.chassisDrill);again();}};
  $$('[data-drill3d]').forEach(el=>el.addEventListener('change',()=>{
    const v=parseFloat(el.value),key=el.dataset.drill3d,d=pickedDrill();if(!d)return;
    if(Number.isFinite(v))editChassisDrill(key==='d'?{d:tenth(clamp(v,CHASSIS_DRILL.d[1],CHASSIS_DRILL.d[2]))}:{[key]:Math.round(clamp(v,-CLEAR_REACH,CLEAR_REACH)*100)/100*(key==='x'?drillSide():1)});
    el.value=key==='d'?fmt(d.d,1):fmt(key==='x'?d.x*drillSide():d.y,2);
  }));
  $('#glDrillSym').onclick=()=>{const d=pickedDrill();if(d)editChassisDrill({mirror:!d.mirror});};
  $('#glDrillDel').onclick=()=>{
    const d=pickedDrill();if(!d)return;
    changeDrills(()=>{S.chassisDrills=S.chassisDrills.filter(q=>q!==d);S.selectedChassisDrillId=null;});$('#glDrillAdd').focus();
  };
}

// Open Jig Studio — what an AI agent can do in the app: the tools of mcp/tools.json, carried out with the functions
// behind the panels. No network here: agent-link.js brings the calls and takes the answers back.
import { canvas, draw, fitView, refresh } from './canvas2d.js';
import { chassisName } from './chassis.js';
import { pocketStale } from './clear3d.js';
import { curveNode, linePath, MAX_CURVE_NODES } from './curves.js';
import { consentAsked } from './disclaimer.js';
import { applyProjectData, buildProjectObject, holdGap, newProject, projectFileName, stlThickness } from './exporters.js';
import { BOX_HIGH, ROLLER_LIFT } from './fit-check.js';
import { ROLLER_SIZES, rollerWarnings, selRoller } from './fit-tools.js';
import { holeInSlot, pointInPolyInclusive, pointSegDist } from './geometry.js';
import { mirrorTurns } from './groups.js';
import { applyDesignCut, auxKeepRegions, designPreview, designProblem, setCutMode, setTool } from './guide-lines.js';
import { JIG_HOLD } from './jig-hold.js';
import { isPocket } from './jig-pocket.js';
import { insertPlate, objectBounds, objectName, plateLabel, removePlates } from './objects.js';
import { PLATE_COLORS } from './plate-colors.js';
import { fitNow, placeAt, rollerHits, rollerName, settleRoller, sizeNow } from './roller-fit.js';
import { applyOpenings, cutoutStatus, drillHoles, markStatuses, pendingOpenings, pickOpening, springEffective, springSlotStatus, DRILL_PITCH, DRILL_RANGE } from './slots.js';
import { stlFileBase } from './stl-export.js';
import { makeSTLBlob } from './stl-solid.js';
import { $, FRAME_H, FRAME_W, GROUP_KEYS, PLATE_THICKS, S, bboxOf, category, clearPendingDesign, fixListSelections, makeInstance, normDeg, plateById, polyArea, restore, selectPlate, snapshot, syncUndoBtns, xform } from './state.js';
import { t } from './i18n.js';
import { GL_VIEWS, endTurn, needThree, open3D, resizeGL, showView, updateCam } from './view3d.js';
import { PLATES } from './data/plates.js';

/* ---------- errors and arguments ---------- */
// code is for the program, message (English) for the agent to correct itself with.
function agentFail(code,message){return Object.assign(new Error(message),{agentCode:code});}
const badArg=message=>agentFail('bad_arguments',message);
/* The kinds of arguments, the same as the schemas in mcp/tools.json. Each takes a value and the name it is
   reported by, and returns the clean value. need(kind): it must be given. */
const aNum=(lo,hi)=>(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)throw badArg(name+' must be a number from '+lo+' to '+hi);return v;};
const aInt=(lo=1,hi=1e9)=>(v,name)=>{if(!Number.isInteger(v)||v<lo||v>hi)throw badArg(name+' must be a whole number from '+lo+' to '+hi);return v;};
const aBool=(v,name)=>{if(typeof v!=='boolean')throw badArg(name+' must be true or false');return v;};
const aText=max=>(v,name)=>{if(typeof v!=='string'||v.length>max)throw badArg(name+' must be text of at most '+max+' characters');return v;};
const aOne=(...list)=>(v,name)=>{if(!list.includes(v))throw badArg(name+' must be one of '+list.join(', '));return v;};
const aPoint=(v,name)=>{if(!Array.isArray(v)||v.length!==2)throw badArg(name+' must be [x, y]');return v.map(n=>aNum(-300,300)(n,name));};
const aList=(kind,lo,hi)=>(v,name)=>{if(!Array.isArray(v)||v.length<lo||v.length>hi)throw badArg(name+' must be a list of '+lo+' to '+hi+' items');return v.map((q,i)=>kind(q,name+'['+i+']'));};
const need=kind=>Object.assign((v,name)=>kind(v,name),{need:true});
function readArgs(kinds,args){
  if(!args||typeof args!=='object'||Array.isArray(args))throw badArg('arguments must be an object');
  const extra=Object.keys(args).filter(k=>!Object.hasOwn(kinds,k)),out={};
  if(extra.length)throw badArg('unknown argument: '+extra.join(', '));
  Object.entries(kinds).forEach(([k,kind])=>{
    if(args[k]!==undefined)out[k]=kind(args[k],k);else if(kind.need)throw badArg(k+' is missing');
  });
  return out;
}

/* ---------- one step of undo ---------- */
/* Runs change() and refreshes the page. All of it is one undo step, however many the functions in it record, and none when the
   design stays the same. change() may return a function that makes the answer, for what is only known
   afterwards. When anything throws, the design and the undo history are as before. */
function oneStep(change){
  const before=snapshot(),undo=S.undoStack.slice(),redo=S.redoStack.slice(),meta={...S.projectMeta};
  try{
    const said=change();refresh();
    const result=typeof said==='function'?said():said;
    if(snapshot()===before){S.undoStack=undo;S.redoStack=redo;}
    else{S.undoStack=[...undo,before].slice(-60);S.redoStack=[];}
    return result;
  }catch(err){
    S.projectMeta=meta;if(snapshot()!==before)restore(before);
    S.undoStack=undo;S.redoStack=redo;throw err;
  }finally{syncUndoBtns();}
}

/* ---------- reading ---------- */
const mm=v=>Math.round(v*1000)/1000,mmPt=p=>[mm(p[0]),mm(p[1])];
function agentPlate(uid){
  const inst=S.instances.find(i=>i.uid===uid);
  if(!inst)throw agentFail('not_found','There is no plate with uid '+uid+'. get_design lists them.');
  return inst;
}
function agentRoller(id){
  const r=S.rollers.find(q=>q.id===id);
  if(!r)throw agentFail('not_found','There is no roller with id '+id+'. get_design lists them.');
  return r;
}
function tellPlate(inst){
  const bb=bboxOf(inst.outline),obj=S.objects.find(o=>o.id===inst.objId);
  return{uid:inst.uid,plate:inst.srcId,name:plateLabel(inst),kind:isPocket(inst)?'pocket jig':inst.isJig?'jig':'plate',size:[mm(bb.w),mm(bb.h)],
    x:mm(inst.x),y:mm(inst.y),z:mm(inst.z),rotation:mm(inst.rot),flipped:inst.flip,thickness:inst.thick,color:inst.color||'none',visible:inst.visible,
    ...(obj?{assembly:objectName(obj)}:{})};
}
function tellRoller(r){
  const auto=fitNow().get(r.id)?.auto,hits=rollerHits(r);
  return{id:r.id,name:rollerName(r),uid:r.uid,hole:r.holeIdx,diameter:r.dia,side:r.side||'top',lift:r.lift||0,
    hits:hits.map(h=>({name:h.name,only_while_moving:!!h.moving})),warnings:rollerWarnings(r),...(hits.length&&auto?{suggested:{side:auto.side||'top',lift:auto.lift||0}}:{})};
}
function tellSize(){
  const s=sizeNow(),limits={width:FRAME_W,length:FRAME_H,height:BOX_HIGH};
  return s?{width:mm(s.w),length:mm(s.l),height:mm(s.h),limits,ok:!s.over.length,sticks_out:s.over,height_from:s.grounded?'ground':'lowest point'}:{limits,ok:true,empty:true};
}
const pendingCount=()=>S.auxLines.length+pendingOpenings();
// Reads the pending design as if its plate were selected, as the functions of the design tool expect.
function onTarget(read){
  const was=[S.selectedUid,S.selectedObjId,S.selectedGroupId];
  [S.selectedUid,S.selectedObjId,S.selectedGroupId]=[S.auxForUid,null,null];
  try{return read(S.instances.find(i=>i.uid===S.auxForUid));}
  finally{[S.selectedUid,S.selectedObjId,S.selectedGroupId]=was;}
}
const tellStatus=st=>({ok:st.ok,errors:st.errors,warnings:st.warns,notes:st.notes});
function tellPending(){
  if(!pendingCount()||!S.instances.some(i=>i.uid===S.auxForUid))return null;
  return onTarget(inst=>{
    const p=designPreview(),eff=springEffective(inst),marks=markStatuses(inst,eff),problem=p?designProblem(p):'';
    return{uid:inst.uid,
      guide_lines:S.auxLines.map(l=>({kind:'guide_line',id:l.id,shape:l.kind,mirror:!!l.mirror,...(l.kind==='loop'?{}:{points:l.pts.map(mmPt)})})),
      openings:[
        ...S.springSlots.map(q=>({kind:'spring_slot',id:q.id,shape:q.shape,x:mm(q.cx),y:mm(q.cy),length:q.len,...(q.shape==='trap'?{length2:q.len2}:{}),width:q.wid,radius:q.radius,angle:q.angle,mirror:q.mirror,...tellStatus(springSlotStatus(inst,q,eff))})),
        ...S.cutouts.map(q=>({kind:'cutout',id:q.id,points:q.pts.map(mmPt),...tellStatus(cutoutStatus(inst,q,eff))})),
        ...S.marks.map((q,i)=>q.type==='drill'?{kind:'drill',id:q.id,x:mm(q.x),y:mm(q.y),diameter:q.dia,mirror:q.mirror,columns:q.cols,rows:q.rows,pitch_x:q.px,pitch_y:q.py,holes:drillHoles(q).length,...tellStatus(marks[i])}
          :{kind:'chamfer_note',id:q.id,x:mm(q.x),y:mm(q.y),...tellStatus(marks[i])})],
      ...(p?{problem:problem||null,removed_area:mm(p.removedArea),
        pieces:p.pieces.map(q=>({size:[mm(q.bbox.w),mm(q.bbox.h)],from:[mm(q.bbox.x0),mm(q.bbox.y0)],to:[mm(q.bbox.x1),mm(q.bbox.y1)],area:mm(q.area),holes:q.holes.length,openings:q.slots.length})),
        removed_holes:inst.holes.map((_,i)=>i).filter(i=>!p.keptHoleIndices.includes(i)),removed_openings:p.removedSlots}:{})};
  });
}
const tellItem=(kind,id)=>{const p=tellPending();return{uid:p.uid,item:[...p.guide_lines,...p.openings].find(q=>q.kind===kind&&q.id===id),problem:p.problem??null};};

/* ---------- the pending design ---------- */
// Selects the plate for designing. A pending design of another plate is dropped only when the agent says so.
function designOn({uid,discard_pending}){
  const inst=agentPlate(uid);
  if(S.auxForUid!==uid&&pendingCount()&&!discard_pending)
    throw agentFail('pending_design','Plate '+S.auxForUid+' has a pending design. Apply it, or set discard_pending to drop it.');
  selectPlate(uid);
  if(S.auxForUid!==uid)clearPendingDesign(uid);
  if(S.cutMode!=='design')setCutMode('design');
  if(S.tool!=='cut')setTool('cut'); // the user sees what is being drawn
  return inst;
}
function roomFor(list,max,what){if(list.length>=max)throw agentFail('limit','There can be at most '+max+' '+what+'.');}
const samePoint=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<0.01;
/* The removeSign with which the line cuts away the side of the point. */
function signRemoving(line,[x,y]){
  const path=linePath(line),box=[[-500,-500],[500,-500],[500,500],[-500,500]];
  const near=path.some((p,i)=>i&&[x,...(line.mirror?[-x]:[])].some(u=>pointSegDist(u,y,path[i-1],p)<0.05));
  if(line.mirror&&Math.abs(x)<0.01)x=0.01; // on the centre line, where the two halves meet
  const kept=[1,-1].map(removeSign=>{const regions=auxKeepRegions({...line,removeSign},box);return regions&&regions.some(r=>pointInPolyInclusive(x,y,r));});
  if(kept.includes(null))throw badArg('the line crosses itself once it is extended, so it has no clear sides');
  if(near||kept[0]===kept[1])throw badArg('remove_at does not tell the sides apart: give a point clearly on the side to cut away');
  return kept[0]?-1:1;
}
// Whether two sides of the polygon meet anywhere but at the corner they share.
function sidesCross(pts){
  const n=pts.length,turn=(a,b,c)=>Math.sign((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const a=pts[i],b=pts[(i+1)%n],c=pts[j],d=pts[(j+1)%n];
    if(j===i+1||(j+1)%n===i){ // neighbours: only one that folds back onto the other
      const[p,q,r]=j===i+1?[a,b,d]:[c,d,b];
      if(!turn(p,q,r)&&(p[0]-q[0])*(r[0]-q[0])+(p[1]-q[1])*(r[1]-q[1])>0)return true;
    }else if([[a,b,c],[a,b,d],[c,d,a],[c,d,b]].some(([p,q,r])=>pointSegDist(...r,p,q)<1e-6)
      ||turn(a,b,c)!==turn(a,b,d)&&turn(c,d,a)!==turn(c,d,b))return true;
  }
  return false;
}
function addOpening(kind,list,item,select){
  list.push(item);pickOpening(select,item.id);
  return()=>tellItem(kind,item.id);
}
const DESIGN_KINDS={guide_line:'auxLines',spring_slot:'springSlots',cutout:'cutouts',drill:'marks'};

/* ---------- pictures and files ---------- */
const SHOT_MAX=1280; // px, the longer side
function shotOf(source){
  const k=Math.min(1,SHOT_MAX/Math.max(source.width,source.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(source.width*k));c.height=Math.max(1,Math.round(source.height*k));
  c.getContext('2d').drawImage(source,0,0,c.width,c.height);
  return{mimeType:'image/png',data:c.toDataURL('image/png').split(',')[1]};
}
async function base64Of(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());let text='';
  for(let i=0;i<bytes.length;i+=0x8000)text+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(text);
}
const threeMissing=()=>agentFail('three_unavailable','Three.js could not be loaded: check the internet connection.');
// The 3D view as it is, or from one side. It is opened when it is closed, and left as it was.
async function shot3D(view){
  if(!await needThree())throw threeMissing();
  const was=$('#glOverlay').classList.contains('open');if(!was)await open3D();
  if(!S.gl||!$('#glOverlay').classList.contains('open'))throw agentFail('busy','The 3D view could not be opened now.');
  const{cam}=S.gl,held={...cam,target:cam.target.clone()};
  try{
    resizeGL();showView(view);endTurn();
    S.gl.renderer.render(S.gl.scene,S.gl.camera);
    return shotOf(S.gl.renderer.domElement); // in the same task: the picture is gone after it
  }finally{
    if(was){cam.target.copy(held.target);Object.assign(cam,held,{target:cam.target,turn:null});updateCam();}
    else $('[data-close=glOverlay]').click();
  }
}
function shot2D(){
  const view={...S.view};
  try{fitView();return shotOf(canvas);}finally{S.view=view;draw();}
}
// Runs make() with other export settings than those of the dialog, which stay as they are.
function withExport({thickness,holding,gap},make){
  const thick=$('#stlThick'),hold=$('#jigHold'),room=$('#jigGap'),was=[thick.value,hold.checked,room.value];
  if(thickness!==undefined)thick.value=thickness;
  if(holding!==undefined)hold.checked=holding;
  if(gap!==undefined)room.value=String(gap);
  try{return make();}finally{[thick.value,hold.checked,room.value]=was;}
}

/* ---------- the tools ---------- */
// These tables read constants of other modules while the page loads: this file is imported last, by agent-link.js only.
const PLACE_ARGS={x:aNum(-300,300),y:aNum(-300,300),z:aNum(-100,200),rotation:aNum(-360,360),flipped:aBool,thickness:aOne(...PLATE_THICKS),color:aOne('none',...Object.keys(PLATE_COLORS))};
const ROLLER_ARGS={side:aOne('top','bottom'),lift:aNum(0,ROLLER_LIFT)};
function placePlate(inst,a){
  ['x','y','z'].forEach(k=>{if(a[k]!==undefined)inst[k]=a[k];});
  if(a.rotation!==undefined)inst.rot=normDeg(a.rotation);
  if(a.thickness!==undefined)inst.thick=a.thickness;
  if(a.color!==undefined)inst.color=a.color==='none'?null:a.color;
}
/* name -> {args, edit: it changes the design, so not while the user is in the middle of something, run(args)}.
   run returns the answer, or {result, files: [{name, data}], images: [{mimeType, data}]} with parts: true. */
export const AGENT_TOOLS={
  get_design:{args:{},run:()=>({
    project:{name:S.projectMeta.name||'',notes:S.projectMeta.notes||''},plates:S.instances.map(tellPlate),pending_design:tellPending(),rollers:S.rollers.map(tellRoller),size:tellSize(),
    chassis:S.chassisBase?chassisName():null,
    other:{assemblies:S.objects.length,groups:S.groups.length,screws:S.screws.length,motions:S.motions.length,springs:S.coils.length,brakes:S.brakes.length,jig_set_pieces:S.jigSet.pieces.length},
    can_undo:S.undoStack.length>0,can_redo:S.redoStack.length>0})},
  list_plates:{args:{},run:()=>({plates:PLATES.map(p=>({plate:p.id,size:[mm(p.w),mm(p.h)],category:category(p).split('.')[1],holes:p.holes.length,openings:p.slots.length}))})},
  get_plate:{args:{uid:aInt(),plate:aText(16),outline:aBool},run:a=>{
    if((a.uid===undefined)===(a.plate===undefined))throw badArg('give either uid or plate');
    const inst=a.uid===undefined?null:agentPlate(a.uid),p=inst||plateById(a.plate);
    if(!p)throw agentFail('not_found','There is no plate '+a.plate+' in the library. list_plates lists them.');
    const bb=bboxOf(p.outline);
    return{...(inst?tellPlate(inst):{plate:p.id,size:[mm(bb.w),mm(bb.h)]}),bounds:{from:[mm(bb.x0),mm(bb.y0)],to:[mm(bb.x1),mm(bb.y1)]},
      holes:p.holes.map((h,index)=>({index,x:mm(h[0]),y:mm(h[1]),diameter:mm(h[2]*2),...(inst?{board:mmPt(xform(inst,h))}:{})})),
      openings:p.slots.map(s=>s.map(mmPt)),...(a.outline===false?{}:{outline:p.outline.map(mmPt)})};
  }},
  screenshot:{args:{view:aOne('2d',...Object.keys(GL_VIEWS))},screen:true,run:async a=>{
    const view=a.view||'2d';return{parts:true,result:{view},images:[view==='2d'?shot2D():await shot3D(view)]};
  }},
  add_plate:{args:{plate:need(aText(16)),...PLACE_ARGS},edit:true,run:a=>{
    if(!plateById(a.plate))throw agentFail('not_found','There is no plate '+a.plate+' in the library. list_plates lists them.');
    roomFor(S.instances,200,'plates');
    const n=S.instances.length,inst=makeInstance(plateById(a.plate).id,{z:n?Math.max(n*2,objectBounds(S.instances).z1):0});
    placePlate(inst,a);inst.flip=!!a.flipped;
    if(inst.z>200)inst.z=200; // a higher one would not survive saving
    insertPlate(inst);selectPlate(inst.uid);
    return()=>tellPlate(inst);
  }},
  update_plate:{args:{uid:need(aInt()),...PLACE_ARGS,name:aText(40),visible:aBool},edit:true,run:a=>{
    const inst=agentPlate(a.uid);
    if(a.name!==undefined&&!inst.isJig)throw agentFail('not_a_jig','Only jigs have a name: this plate has not been cut yet.');
    placePlate(inst,a);
    if(a.flipped!==undefined&&a.flipped!==inst.flip){inst.flip=a.flipped;mirrorTurns([inst]);}
    if(a.name!==undefined)inst.jigName=a.name.trim();
    if(a.visible!==undefined)inst.visible=a.visible;
    return()=>tellPlate(inst);
  }},
  remove_plate:{args:{uid:need(aInt())},edit:true,run:a=>{removePlates([agentPlate(a.uid)]);return{removed:a.uid,plates_left:S.instances.length};}},
  add_guide_line:{args:{uid:need(aInt()),kind:need(aOne('line','poly','curve','arc')),points:need(aList(aPoint,2,MAX_CURVE_NODES)),remove_at:need(aPoint),mirror:aBool,radius:aNum(0,100),discard_pending:aBool},edit:true,run:a=>{
    if(a.kind==='line'&&a.points.length!==2||a.kind==='arc'&&a.points.length!==3)throw badArg('a line has 2 points, an arc 3');
    if(a.points.some((p,i)=>i&&samePoint(p,a.points[i-1])))throw badArg('two points in a row are the same');
    if(a.radius!==undefined&&a.kind!=='poly')throw badArg('only a poly has a radius');
    if(isPocket(agentPlate(a.uid)))throw agentFail('not_possible','The outline of a pocket jig cannot be cut.');
    designOn(a);roomFor(S.auxLines,50,'guide lines');
    const line={id:S.auxSeq++,kind:a.kind,pts:a.points,removeSign:1,mirror:!!a.mirror,datumIdx:null,tag:null};
    if(a.radius)line.radius=a.radius;
    if(a.kind==='curve')line.nodes=a.points.map(()=>curveNode());
    line.removeSign=signRemoving(line,a.remove_at);
    S.auxLines.push(line);S.selectedAuxId=line.id;S.auxNode=null;
    return()=>tellItem('guide_line',line.id);
  }},
  add_spring_slot:{args:{uid:need(aInt()),shape:need(aOne('rect','round','trap')),x:need(aNum(-90,90)),y:need(aNum(-90,90)),length:need(aNum(0.5,80)),length2:aNum(0.5,80),width:need(aNum(0.5,40)),radius:aNum(0,10),angle:aNum(-180,180),mirror:aBool,discard_pending:aBool},edit:true,run:a=>{
    if(a.length2!==undefined&&a.shape!=='trap')throw badArg('only a trap has a length2');
    designOn(a);roomFor(S.springSlots,50,'spring slots');
    return addOpening('spring_slot',S.springSlots,{id:S.springSeq++,shape:a.shape,cx:a.x,cy:a.y,len:a.length,len2:a.length2??a.length,wid:a.width,radius:a.radius??(a.shape==='round'?2.5:2),angle:a.angle||0,mirror:!!a.mirror,datumIdx:null},'spring');
  }},
  add_cutout:{args:{uid:need(aInt()),points:need(aList(aPoint,3,200)),discard_pending:aBool},edit:true,run:a=>{
    if(a.points.some((p,i)=>samePoint(p,a.points[(i+1)%a.points.length])))throw badArg('two points in a row are the same (the last one joins the first by itself)');
    if(sidesCross(a.points))throw badArg('the sides of the cutout touch or cross each other');
    designOn(a);roomFor(S.cutouts,50,'cutouts');
    return addOpening('cutout',S.cutouts,{id:S.cutoutSeq++,pts:a.points},'cutout');
  }},
  add_drill:{args:{uid:need(aInt()),x:need(aNum(...DRILL_RANGE.x)),y:need(aNum(...DRILL_RANGE.y)),diameter:need(aNum(...DRILL_RANGE.dia)),mirror:aBool,columns:aInt(...DRILL_RANGE.cols),rows:aInt(...DRILL_RANGE.rows),pitch_x:aNum(...DRILL_RANGE.px),pitch_y:aNum(...DRILL_RANGE.py),discard_pending:aBool},edit:true,run:a=>{
    designOn(a);roomFor(S.marks,100,'drill items');
    return addOpening('drill',S.marks,{id:S.markSeq++,type:'drill',x:a.x,y:a.y,dia:a.diameter,mirror:!!a.mirror,cols:a.columns||1,rows:a.rows||1,px:a.pitch_x??DRILL_PITCH[0],py:a.pitch_y??DRILL_PITCH[1]},'mark');
  }},
  remove_design_item:{args:{kind:need(aOne(...Object.keys(DESIGN_KINDS))),id:need(aInt())},edit:true,run:a=>{
    const key=DESIGN_KINDS[a.kind];
    if(!S[key].some(q=>q.id===a.id))throw agentFail('not_found','There is no pending '+a.kind+' with id '+a.id+'. preview_design lists them.');
    S[key]=S[key].filter(q=>q.id!==a.id);if(key==='auxLines')S.auxNode=null;fixListSelections();
    return()=>({removed:a.id,pending_design:tellPending()});
  }},
  preview_design:{args:{},run:()=>{
    const p=tellPending();if(!p)throw agentFail('nothing_pending','There is no pending design.');
    return p;
  }},
  apply_design:{args:{allow_partial:aBool},edit:true,run:a=>{
    const p=tellPending();if(!p)throw agentFail('nothing_pending','There is no pending design.');
    if(p.problem)throw agentFail('cannot_cut',p.problem);
    const bad=p.openings.filter(q=>!q.ok),said=list=>list.map(q=>q.kind+' '+q.id+': '+q.errors.join(', ')).join('; ');
    if(bad.length&&!a.allow_partial)throw agentFail('opening_does_not_fit',said(bad)+'. Nothing was applied.');
    if(!p.guide_lines.length&&bad.length===p.openings.length)throw agentFail('opening_does_not_fit',said(bad)+'. Nothing was applied.');
    const uids=new Set(S.instances.map(i=>i.uid)),rollers=S.rollers.length;
    selectPlate(p.uid);
    if(p.guide_lines.length){if(!applyDesignCut())throw agentFail('cannot_cut','The cut could not be made.');}
    else applyOpenings();
    // the openings were checked one by one above; together they may still be in each other's way
    if(pendingOpenings()&&!a.allow_partial)throw agentFail('opening_does_not_fit','Some openings do not fit together. Nothing was applied.');
    return()=>({jigs:S.instances.filter(i=>i.uid===p.uid||!uids.has(i.uid)).map(tellPlate),rollers_removed:rollers-S.rollers.length,pending_design:tellPending()});
  }},
  add_roller:{args:{uid:need(aInt()),hole:need(aInt(0,10000)),diameter:need(aOne(...ROLLER_SIZES)),...ROLLER_ARGS},edit:true,run:a=>{
    const inst=agentPlate(a.uid),h=inst.holes[a.hole];
    if(!h||holeInSlot(h,inst.slots))throw agentFail('not_found','Plate '+a.uid+' has no hole '+a.hole+'. get_plate lists them.');
    const there=S.rollers.find(r=>r.uid===a.uid&&r.holeIdx===a.hole);
    if(there)throw agentFail('occupied','Roller '+there.id+' is on this hole already: change it with update_roller.');
    roomFor(S.rollers,100,'rollers');
    const r={id:S.rollerSeq++,uid:a.uid,holeIdx:a.hole,dia:a.diameter};
    S.rollers.push(r);S.selectedRollerId=r.id;
    if(a.side!==undefined||a.lift!==undefined)placeAt(r,{side:a.side||'top',lift:a.lift||0});else settleRoller(r);
    return()=>tellRoller(r);
  }},
  update_roller:{args:{id:need(aInt()),diameter:aOne(...ROLLER_SIZES),...ROLLER_ARGS},edit:true,run:a=>{
    const r=agentRoller(a.id);
    if(a.diameter!==undefined)r.dia=a.diameter;
    placeAt(r,{side:a.side??r.side,lift:a.lift??r.lift});
    return()=>tellRoller(r);
  }},
  remove_roller:{args:{id:need(aInt())},edit:true,run:a=>{
    const r=agentRoller(a.id);S.rollers=S.rollers.filter(q=>q!==r);if(!selRoller())fixListSelections();
    return{removed:a.id,rollers_left:S.rollers.length};
  }},
  check_fit:{args:{},run:()=>({size:tellSize(),rollers:S.rollers.map(tellRoller)})},
  undo:{args:{},edit:true,steps:true,run:()=>stepHistory('undoStack','#undoBtn')},
  redo:{args:{},edit:true,steps:true,run:()=>stepHistory('redoStack','#redoBtn')},
  new_project:{args:{},edit:true,run:()=>{newProject();return{plates:0};}},
  open_project:{args:{data:need(v=>v),filename:need(aText(255))},edit:true,run:a=>{
    try{applyProjectData(a.data,a.filename);}catch(err){throw agentFail('bad_file','This is not a project of Open Jig Studio: '+err.message);}
    return()=>AGENT_TOOLS.get_design.run();
  }},
  save_project:{args:{name:aText(60),notes:aText(500)},edit:true,steps:true,run:async a=>{
    if(a.name!==undefined)S.projectMeta.name=a.name.trim();
    if(a.notes!==undefined)S.projectMeta.notes=a.notes;
    const obj=buildProjectObject(),text=JSON.stringify(obj,null,1);refresh();
    return{parts:true,result:{name:obj.project.name,plates:S.instances.length},files:[{name:projectFileName(obj.project.name),data:await base64Of(new Blob([text]))}]};
  }},
  export_stl:{args:{uids:aList(aInt(),1,200),thickness:aOne('plate','2','3','4','5'),holding:aBool,gap:aNum(0,JIG_HOLD.gapMax)},edit:true,steps:true,run:async a=>{
    const plates=a.uids?[...new Set(a.uids)].map(agentPlate):S.instances.filter(i=>i.isJig&&i.visible);
    if(!plates.length)throw agentFail('nothing_to_export','There is no visible jig. Cut a plate first, or name plates in uids.');
    if(pendingCount()&&plates.some(i=>i.uid===S.auxForUid))throw agentFail('pending_design','Plate '+S.auxForUid+' has a pending design. Apply it or remove its items first.');
    if(!await needThree())throw threeMissing();
    const made=withExport(a,()=>plates.map(inst=>{
      if(pocketStale(inst))throw agentFail('export_failed','Plate '+inst.uid+': '+t('pocket.stale'));
      try{return{inst,thick:stlThickness(inst),gap:holdGap(inst),name:stlFileBase(inst)+'.stl',blob:makeSTLBlob(inst,stlThickness(inst),holdGap(inst)).blob};}
      catch(err){throw agentFail('export_failed','Plate '+inst.uid+': '+err.message+'. No file was written.');}
    }));
    return{parts:true,result:{exported:made.map(q=>({uid:q.inst.uid,name:plateLabel(q.inst),thickness:mm(q.thick),holding:q.gap!==null}))},
      files:await Promise.all(made.map(async q=>({name:q.name,data:await base64Of(q.blob)})))};
  }},
};
function stepHistory(stack,button){
  if(!S[stack].length)throw agentFail('nothing_to_do','There is no such step.');
  $(button).click();
  return AGENT_TOOLS.get_design.run();
}

/* Carries out one call and returns {result, files?, images?} or {error: {code, message}}. */
export async function runAgentTool(name,args){
  try{
    const tool=Object.hasOwn(AGENT_TOOLS,name)?AGENT_TOOLS[name]:null;
    if(!tool)throw agentFail('unknown_tool','The page does not know the tool '+name+'.');
    if(consentAsked())throw agentFail('consent_required','The user has to read and accept the disclaimer in the page first.');
    const clean=readArgs(tool.args,args);
    if((tool.edit||tool.screen)&&(S.modalOpen||S.drag||S.penDraft||S.cutoutDraft.length))
      throw agentFail('busy','The user is in the middle of something in the page: a dialog, a drag or a shape being drawn.');
    const got=await(tool.edit&&!tool.steps?oneStep(()=>tool.run(clean)):tool.run(clean));
    if(got.parts){const{parts,...answer}=got;return answer;}
    return{result:got};
  }catch(err){
    if(!err.agentCode)console.error('Open Jig Studio: the tool '+name+' failed',err);
    return{error:{code:err.agentCode||'failed',message:err.agentCode?err.message:'The tool failed: '+err.message}};
  }
}

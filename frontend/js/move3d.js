// Open Jig Studio — moving, turning and cutting in the 3D view.
// A tap picks a plate, an object or the chassis. The picked item is dragged along the board, or up
// and down when it is seen from the side, and set to exact values in the panel. Plates and objects
// change as on the 2D board, undo included; the chassis keeps its own place and cuts (chassis.js).
// S.gl holds what is picked: pick is null, 'plates' (the selection of the board) or 'chassis'; cut is the
// index of the plane cut being set. What a drag does and which pane shows is up to the tool (tools3d.js).
import { pickAs, pickedName, tapPick } from './groups.js';
import { CV } from './app.js';
import { plateHoles, refresh, snapShift } from './canvas2d.js';
import { CUT_MAX, CUT_TILT, cutCorners, cutMesh, cutRange } from './chassis-cut.js';
import { LEAN_MAX, moveSeats, splitsOf } from './chassis-saw.js';
import { forgetTry, renderAssembly, tapPiece } from './assembly3d.js';
import { CHASSIS_REACH, bindChassisTires, chassisAnchors, chassisName, chassisTiresHTML, chassisTrims, packText, cutChassisBase, placeChassis, storeChassis } from './chassis.js';
import { clearDrag, clearDrop, clearGrab, clearOn, clearTap } from './clear3d.js';
import { measureTap, measuring, syncMeasure3D } from './measure3d.js';
import { brakeDrag3D, brakeDrop3D, brakeGrab, brakeTap, braking, syncBrake3D } from './brakes3d.js';
import { rollerDrag, rollerDrop, rollerGrab, rollerTap, rollering, syncRoller3D } from './rollers3d.js';
import { screwTap, screwing, syncScrew3D } from './screws3d.js';
import { coilDrag, coilPanelHTML, coilPlate, coilTitle, dragCoilTo, dropCoil, shiftCoil } from './coils.js';
import { moveCoilMesh, motionDrag, motionDrop, motionGrab, motionTap, motioning, syncMotion3D } from './motion3d.js';
import { objectBounds, objectName, plateLabel, shiftPlates, turnObject } from './objects.js';
import { pocketPane3D } from './pocket3d.js';
import { outlinePane3D, syncHeight3D, syncOutline3D } from './outline3d.js';
import { COMPACT, $, $$, S, clamp, escapeHTML, fmt, fmtDeg, normDeg, signedDeg, objectPlates, pushHistory, restore, sel, selCoil, selObj, selectCoil, selectObject, selectPlate, toast, grpOf, pickedPlates, selGroup } from './state.js';
import { t } from './i18n.js';
import { queueDraft } from './draft.js';
import { markFeature, renderTree3D, syncTree } from './tree3d.js';
import { hasSettings, setTool3D, settleTool, syncTools3D, tool3D } from './tools3d.js';
import { applyExplode, centreView, chassisGeometry, draw3D, open3D, syncFloor } from './view3d.js';

// These tools have a panel of their own in the place of that of the picked item.
function ownPane3D(){return measuring()||motioning()||screwing()||rollering()||braking();}

/* ---------- the picked item ---------- */
export function item3D(){
  const g=S.gl;if(!g||!g.pick)return null;
  if(g.pick==='chassis'){
    if(!g.meshes.some(m=>m.userData.kind==='chassis'))return null;
    return{
      name:chassisName(),reach:CHASSIS_REACH,
      labels:['X (mm)','Y (mm)','Z (mm)'],
      place:()=>({...S.chassisPos}),
      has:m=>m.userData.kind==='chassis',
      save:()=>{},
      move:(dx,dy,dz)=>{const p=S.chassisPos;p.x+=dx;p.y+=dy;p.z+=dz;placeChassis();},
      turn:deg=>{S.chassisPos.rot=normDeg(S.chassisPos.rot+deg);placeChassis();},
      revert:from=>{Object.assign(S.chassisPos,from);placeChassis();refresh();},
      done:()=>{storeChassis();refresh();}
    };
  }
  const q=['select','move'].includes(tool3D())&&selCoil();
  if(q&&coilPlate(q).visible)return{
    coil:q,name:coilTitle(q),reach:1000,labels:['X (mm)','Y (mm)','Z (mm)'],place:()=>({x:q.x,y:q.y,z:0,rot:q.deg}),
    has:m=>m.userData.coil===q.id,save:pushHistory,move:(dx,dy)=>shiftCoil(q,dx,dy),turn:()=>{},revert:()=>restore(S.undoStack.pop()),done:refresh
  };
  const obj=selObj()||selGroup(),plates=pickedPlates(),uids=plates.map(i=>i.uid);
  if(!plates.some(i=>i.visible))return null;
  return{
    name:pickedName(),reach:Infinity,
    labels:obj?[t('object.007'),t('object.008'),t('object.009')]:['X (mm)','Y (mm)',t('move3d.plateZ')],
    place:()=>{
      if(!obj){const{x,y,z,rot}=plates[0];return{x,y,z,rot};}
      const b=objectBounds(plates);return{x:b.cx,y:b.cy,z:b.z0,rot:obj.rot||0};
    },
    has:m=>uids.includes(m.userData.uid),
    save:pushHistory,
    move:(dx,dy,dz)=>shiftPlates(plates,dx,dy,dz),
    turn:deg=>{if(obj)turnObject(obj,deg);else plates[0].rot=normDeg(plates[0].rot+deg);},
    revert:()=>restore(S.undoStack.pop()),
    done:refresh
  };
}

/* ---------- pointer ---------- */
export function rayAt(e){
  const r=$('#gl').getBoundingClientRect(),ray=new THREE.Raycaster();
  // positions are only worked out when a frame is drawn; the scene may have been rebuilt since the last one
  S.gl.scene.updateMatrixWorld();S.gl.camera.updateMatrixWorld();
  ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),S.gl.camera);
  return ray;
}
// Where the pointer meets the level z of the board, [x, y], or null.
export function levelPoint(e,z){
  const p=rayAt(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-z),new THREE.Vector3());
  return p&&Math.hypot(p.x,p.y)<1000?[p.x,p.y]:null;
}
export function hit3D(e){
  return rayAt(e).intersectObjects(S.gl.meshes.filter(m=>m.visible&&!['auxline','shaft'].includes(m.userData.kind)&&(!['screw','roller','brake'].includes(m.userData.kind)||['select','move','screw','roller','brake','motion'].includes(tool3D()))),false)[0]||null;
}
export function tap3D(e){
  if(measuring()){$('#toast').classList.remove('show');measureTap(e);return;}
  if(screwTap(e)||rollerTap(e)||brakeTap(e))return;
  if(motionTap(e)||clearTap(e))return;
  const hit=hit3D(e),g=S.gl;
  $('#toast').classList.remove('show'); // the hint has been read, and would cover the panel of a phone
  if(!hit){if(!cuttingPane3D()){g.pick=null;syncMove3D();}return;}
  const{kind,uid}=hit.object.userData;
  if(tapPiece(hit))return;
  if(kind==='chassis'){g.pick='chassis';syncMove3D();return;}
  if(kind==='coil'&&['select','move'].includes(tool3D())){g.pick='plates';selectCoil(hit.object.userData.coil);refresh();return;}
  // as on the board: the whole object, unless the plate was picked on its own or the tool works on one
  const inst=S.instances.find(i=>i.uid===uid),to=S.tool==='move'&&!outlinePane3D()?tapPick(inst):['plate',uid];
  g.pick='plates';
  pickAs(to);refresh();
}
// The view opens with the panel of what is selected on the board, or of the only plate there is.
export function pickOnOpen(){
  const shown=S.instances.filter(i=>i.visible);
  if(!pickedPlates().length&&shown.length===1){selectPlate(shown[0].uid);S.gl.pick='plates';refresh();return;}
  S.gl.pick=pickedPlates().length?'plates':null;syncMove3D(); // which drops a hidden plate again
}
function pickSingle(e){
  const hit=hit3D(e),inst=hit&&S.instances.find(i=>i.uid===hit.object.userData.uid);
  if(inst&&((inst.objId??null)!==null||grpOf(inst)!==null)&&S.tool==='move'&&!ownPane3D()){S.gl.pick='plates';pickAs(tapPick(inst,true));refresh();}
}
function fromSide(){return Math.abs(Math.cos(S.gl.cam.pol))<0.3;}
// With the move tool: true when the pointer is on the picked item, which then follows it. Any other drag turns the view.
// Seen from the side, the item moves in the upright plane that faces the viewer: across or up and down.
export function grab3D(e){
  if(motionGrab(e)||clearGrab(e)||rollerGrab(e)||brakeGrab(e))return true;
  const g=S.gl,item=item3D();if(!item||tool3D()!=='move')return false;
  const hit=hit3D(e);if(!hit||!item.has(hit.object))return false;
  if(item.coil){ // seen from the side it stays: it only moves on its plate
    const z=hit.object.position.z,at=levelPoint(e,z);if(!at||fromSide())return false;
    S.drag={type:'coil3d',z,...coilDrag(item.coil,at)};return true;
  }
  const side=fromSide(),inst=S.instances.find(i=>i.uid===hit.object.userData.uid);
  const normal=side?new THREE.Vector3(Math.sin(g.cam.az),-Math.cos(g.cam.az),0):new THREE.Vector3(0,0,1);
  const{x,y,z}=inst||S.chassisPos,plates=S.instances.filter(i=>i.visible&&!(g.pick==='plates'&&item.has({userData:{uid:i.uid}})));
  S.drag={type:'move3d',item,side,axis:null,from:hit.point.clone(),plane:new THREE.Plane().setFromNormalAndCoplanarPoint(normal,hit.point),
    lead:[x,y,z],start:item.place(),points:inst?plateHoles([inst]):chassisAnchors(),
    others:[...plateHoles(plates),...inst?chassisAnchors():[]],moved:[0,0,0],saved:false};
  return true;
}
export function drag3D(e){
  if(S.drag.type==='roller3d'){rollerDrag(e);return;}
  if(S.drag.type==='brake3d'){brakeDrag3D(e);return;}
  if(S.drag.type==='motion3d'){motionDrag(e);return;}
  if(S.drag.type==='clear3d'){clearDrag(e);return;}
  if(S.drag.type==='coil3d'){const at=levelPoint(e,S.drag.z);if(at){dragCoilTo(S.drag,at);moveCoilMesh(selCoil());markPicked();}return;}
  const d=S.drag,p=rayAt(e).ray.intersectPlane(d.plane,new THREE.Vector3());if(!p)return;
  let by=[p.x-d.from.x,p.y-d.from.y,p.z-d.from.z],snap=null;
  if(d.side){ // one direction at a time, whichever comes first
    d.axis??=Math.abs(by[2])>Math.hypot(by[0],by[1])?'z':'xy';
    by=d.axis==='z'?[0,0,by[2]]:[by[0],by[1],0];
  }
  if(Math.hypot(...by)>600)return; // towards the horizon
  if(S.snapOn){
    const half=(v,k)=>Math.round((d.lead[k]+v)*2)/2-d.lead[k];
    if(d.axis!=='z')snap=snapShift(d.points.map(([x,y])=>[x+by[0],y+by[1]]),d.others);
    by=snap?[by[0]+snap.dx,by[1]+snap.dy,0]:by.map((v,k)=>v?half(v,k):0);
  }
  const to=by.map((v,k)=>v?clamp(Math.round((d.lead[k]+v)*100)/100,-d.item.reach,d.item.reach)-d.lead[k]:0),step=to.map((v,k)=>v-d.moved[k]);
  showSnapAxis(snap&&snap.pt);
  if(!step.some(Boolean))return;
  if(!d.saved){d.item.save();d.saved=true;}
  d.item.move(...step);d.moved=to;
  moveItem3D(d.item,step);
}
// The meshes of the item follow while it moves; the scene is built again once it is let go.
export function moveItem3D(item,step){
  S.gl.meshes.forEach(m=>{
    if(!item.has(m))return;
    m.position.x+=step[0];m.position.y+=step[1];m.userData.baseZ+=step[2];
    if(m.userData.shift){m.userData.baseX+=step[0];m.userData.baseY+=step[1];}
    if(m.userData.kind==='auxline')m.position.z+=step[2];
  });
  syncFloor();applyExplode();syncFields();
}
export function drop3D(){
  if(S.drag.type==='roller3d'){rollerDrop();return;}
  if(S.drag.type==='brake3d'){brakeDrop3D();return;}
  if(S.drag.type==='motion3d'){motionDrop();return;}
  if(S.drag.type==='clear3d'){clearDrop();return;}
  if(S.drag.type==='coil3d'){const{moved}=S.drag;S.drag=null;if(moved){dropCoil();refresh();}return;}
  const{item,saved}=S.drag;S.drag=null;showSnapAxis(null);
  if(saved)item.done();
}
// A second finger landed: it was meant as a pinch.
export function cancel3D(){
  if(S.drag.type==='roller3d'){rollerDrop(true);return;}
  if(S.drag.type==='brake3d'){brakeDrop3D(true);return;}
  if(S.drag.type==='motion3d'){motionDrop();return;}
  if(S.drag.type==='clear3d'){clearDrop(true);return;}
  if(S.drag.type==='coil3d'){const{moved}=S.drag;S.drag=null;if(moved)restore(S.undoStack.pop());return;}
  const{item,saved,start}=S.drag;S.drag=null;showSnapAxis(null);
  if(saved)item.revert(start);
}

/* ---------- marks in the scene: box around the item, axis of a snapped hole, plane of a cut, outline to follow ---------- */
export function setMark(name,mark){
  const g=S.gl,old=g[name];if(!old&&!mark)return;
  if(old){g.scene.remove(old);old.traverse(o=>{if(o.geometry){o.geometry.dispose();o.material.dispose();}});}
  g[name]=mark;if(mark)g.scene.add(mark);
  draw3D(false);
}
export function markPicked(){
  markFeature();
  const item=ownPane3D()?null:item3D();if(!item){setMark('pickBox',null);return;}
  const box=new THREE.Box3();
  S.gl.meshes.forEach(m=>{if(item.has(m)&&!['auxline','screw','roller','brake'].includes(m.userData.kind))box.expandByObject(m,m.userData.kind!=='chassis'||S.chassisPos.rot%90!==0);});
  if(box.isEmpty()){setMark('pickBox',null);return;}
  setMark('pickBox',new THREE.Box3Helper(box.expandByScalar(1.5),new THREE.Color(CV.sel)));
}
function showSnapAxis(pt){
  const line=pt&&new THREE.Line(new THREE.BufferGeometry().setFromPoints([-40,80].map(z=>new THREE.Vector3(pt[0],pt[1],z))),
    new THREE.LineBasicMaterial({color:new THREE.Color(CV.sel),depthTest:false}));
  setMark('snapAxis',line||null);
}
function markCut(cut){
  if(!cut){setMark('cutPlane',null);return;}
  const corners=cutCorners(S.chassisBase.parts,cut).map(p=>new THREE.Vector3(...p)),color=new THREE.Color(CV.remove),{x,y,z,rot}=S.chassisPos;
  const sheet=new THREE.BufferGeometry().setFromPoints(corners),mark=new THREE.Group();sheet.setIndex([0,1,2,0,2,3]);
  mark.add(new THREE.Mesh(sheet,new THREE.MeshBasicMaterial({color,transparent:true,opacity:0.16,side:THREE.DoubleSide,depthWrite:false})),
    new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners),new THREE.LineBasicMaterial({color})));
  mark.position.set(x,y,z);mark.rotation.z=rot*Math.PI/180;
  setMark('cutPlane',mark);
}

/* ---------- panel ---------- */
// Opens the panel of the chassis, which is shown first when it is hidden.
export function pickChassis(){
  if(!S.chassisOn){S.chassisOn=true;storeChassis();refresh();}
  S.gl.pick='chassis';syncMove3D();
}
// From the 2D page straight to the cuts.
export async function openChassisCuts(){
  await open3D();
  if(S.gl&&$('#glOverlay').classList.contains('open')&&setTool3D('cut'))S.gl.openedWith='cut';
}
const CUT_NAMES={z:'move3d.cutZ',y:'move3d.cutY',x:'move3d.cutX'};
// The cuts of the chassis are being set.
export function cuttingPane3D(){return tool3D()==='cut'&&S.gl.pick==='chassis';}
function currentCut(){return cuttingPane3D()?S.chassisCuts[S.gl.cut]||null:null;}
// The panel of the picked item is open, or folded to its name. A phone has little room: there it starts
// folded, and opens with a tool that has settings (tools3d.js); elsewhere it is a setting that is kept.
export function propsOpen(){return COMPACT.matches?!!S.gl.props:S.glProps;}
export function openProps(on){if(COMPACT.matches)S.gl.props=on;else S.glProps=on;}
// The panels of the tools fold on a phone only: to their head, that of the motions to what trying them out needs.
function syncFolds(){
  $$('[data-gl-fold]').forEach(b=>{const open=!COMPACT.matches||propsOpen();b.closest('.gl-move').classList.toggle('folded',!open);b.setAttribute('aria-expanded',String(open));});
}
function togglePanel(){openProps(!propsOpen());queueDraft();syncMove3D();centreView(true);}
// Everything that depends on what is picked. Called after each rebuild of the scene.
export function syncMove3D(){
  const g=S.gl,item=item3D(),chassis=!!item&&g.pick==='chassis';
  if(!item)g.pick=null;
  settleTool();syncTools3D();
  $('#glBody').classList.toggle('picked',!!item||ownPane3D());$('#glMove').hidden=!item||ownPane3D();syncFolds();if(!item||motioning())$('#glCoil').innerHTML='';syncMeasure3D();syncMotion3D();syncScrew3D();syncRoller3D();syncBrake3D();
  syncTree();renderTree3D();
  applyExplode(); // puts the chassis together while its cuts are set, and marks the picked item
  if(!item){markCut(null);forgetTry();setMark('clash',null);syncOutline3D();centreView();return;}
  const cutting=cuttingPane3D(),looping=outlinePane3D(),coilBox=$('#glCoil'),held3=item.coil&&coilBox.contains(document.activeElement)?document.activeElement.id:'';$('#glMove').classList.toggle('chassis',chassis);
  $('#glMove').classList.toggle('folded',!propsOpen());$('#glFold').setAttribute('aria-expanded',String(propsOpen()));
  const using=COMPACT.matches&&hasSettings(tool3D()),end=t(using?'tool3d.end':'move3d.close');
  $('#glName').textContent=using?t('tool3d.'+tool3D()):item.name; // the tools are out of sight there
  $('#glClose').title=end;$('#glClose').setAttribute('aria-label',end);
  const plate=chassis?null:sel(),held=$('#glHoldNote');held.textContent=plate&&g.notes.get(plate.uid)||'';held.hidden=!held.textContent;
  $('#glUndo').hidden=$('#glRedo').hidden=chassis;$('#glHide').hidden=!chassis;
  $('#glUndo').disabled=$('#undoBtn').disabled;$('#glRedo').disabled=$('#redoBtn').disabled;
  const partsBox=$('#glParts'),partsHTML=chassis?chassisTiresHTML():'';
  partsBox.hidden=!partsHTML;
  if(partsBox.dataset.html!==partsHTML){partsBox.dataset.html=partsHTML;partsBox.innerHTML=partsHTML;bindChassisTires(partsBox);}
  coilBox.hidden=!item.coil;coilBox.innerHTML=item.coil?coilPanelHTML(item.coil):'';if(held3&&document.getElementById(held3))document.getElementById(held3).focus({preventScroll:true});
  $('#glPlace').hidden=cutting||looping||!!item.coil;$('#glHeight').hidden=!!item.coil||cutting||looping&&clearOn()&&!pocketPane3D()&&S.clear.step!=='range';$('#glCut').hidden=!cutting;$('#glLoop').hidden=!looping;
  $('#glHome').hidden=$('#glChassisNote').hidden=!chassis;
  ['glX','glY','glZ'].forEach((id,k)=>{$('#'+id+'Label').textContent=item.labels[k];});
  if(cutting)syncCuts();else{markCut(null);forgetTry();setMark('clash',null);}
  syncFields();syncOutline3D();centreView();
}
function syncFields(){
  const item=item3D(),cut=currentCut();if(!item)return;
  const p=item.place(),set=(id,v)=>{$(id).value=v;};
  set('#glX',fmt(p.x));set('#glY',fmt(p.y));set('#glZ',fmt(p.z));set('#glRot',fmtDeg(signedDeg(p.rot)));
  syncHeight3D(item);
  if(cut){set('#glCutLean',fmtDeg(cut.lean||0));set('#glCutAt',fmt(cut.at));set('#glCutRange',cut.at);set('#glCutTilt',fmtDeg(cut.tilt));}
}
function syncCuts(){
  const g=S.gl,cuts=S.chassisCuts;
  g.cut=clamp(g.cut||0,0,Math.max(0,cuts.length-1));
  const cut=currentCut(),empty=S.chassisPart.parts.filter(p=>!S.chassisHidden.has(p.id)).every(p=>!p.mesh.tri.length); // nothing in view
  $('#glCutList').innerHTML=cuts.map((c,i)=>'<button class="btn'+(i===g.cut?' on':'')+'" data-gl-cut="'+i+'" aria-pressed="'+(i===g.cut)+'">'+(i+1)+' '+escapeHTML(t(CUT_NAMES[c.dir]))+'</button>').join('');
  $('#glCutAdd').disabled=cuts.length>=CUT_MAX;
  $('#glCutEdit').hidden=!cut;
  $('#glCutNote').textContent=t(empty?'move3d.cutEmpty':cut?.keep===0?'saw.note':'move3d.cutNote');
  $('#glCutNote').classList.toggle('bad',empty);
  markCut(cut);renderAssembly();
  if(!cut)return;
  const saw=cut.keep===0,{parts}=S.chassisBase;$('#glCutFlip').hidden=saw;$('#glCutLeanField').hidden=!saw||cut.dir==='z';$('#glCutPartField').hidden=!saw||parts.length<2;
  $$('#glCutKeep button').forEach(b=>{const on=(b.dataset.cutKeep==='0')===saw;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  if(saw&&parts.length>1){$('#glCutPart').innerHTML='<option value="">'+t('saw.allParts')+'</option>'+parts.map(p=>'<option value="'+escapeHTML(p.id)+'">'+escapeHTML(packText(p.name)||p.id)+'</option>').join('');$('#glCutPart').value=cut.part||'';}
  const[lo,hi]=cutRange(S.chassisBase.parts,cut),range=$('#glCutRange');
  range.min=Math.floor(lo*10)/10;range.max=Math.ceil(hi*10)/10;
  $('#glCutTiltField').hidden=cut.dir==='z';
  $$('#glCutDir button').forEach(b=>{b.classList.toggle('on',b.dataset.cutDir===cut.dir);b.setAttribute('aria-pressed',b.dataset.cutDir===cut.dir);});
}
const middleOfCut=cut=>{const[lo,hi]=cutRange(S.chassisBase.parts,cut);return Math.round(lo+hi)/2;};
function commitCuts(){cutChassisBase();storeChassis();refresh();}
// Changes the list of cuts, or which of them saw the chassis apart; what was chosen for its pieces goes along.
export function changeCuts(change){const before=splitsOf(S.chassisCuts);change(S.chassisCuts);S.chassisSeats=moveSeats(S.chassisSeats,before,splitsOf(S.chassisCuts));commitCuts();}
// While the slider moves only the model follows; the plan view is worked out when it is let go.
let cutFrame=0;
function previewCut(){
  if(cutFrame)return;
  cutFrame=requestAnimationFrame(()=>{
    cutFrame=0;
    const models=S.gl.meshes.filter(m=>m.userData.kind==='chassis'),cut=currentCut();if(!models.length||!cut)return;
    if(splitsOf(S.chassisCuts).length){markCut(cut);return;} // the pieces are made again when it is let go
    S.chassisPart={...S.chassisPart,parts:S.chassisBase.parts.map(p=>({...p,mesh:cutMesh(p.mesh,chassisTrims())}))};
    for(const m of models){
      if(m.userData.tire)continue; // tyres are not cut
      const part=S.chassisPart.parts.find(p=>p.id===m.userData.part);if(!part)continue;
      m.geometry.dispose();m.geometry=chassisGeometry(part.mesh);
    }
    markPicked();markCut(cut);draw3D();
  });
}
// axis: x, y, z, rot of the item, or at, tilt of the cut
function setValue(axis,value,newStep=true){
  const cut=currentCut();
  if(axis==='at'||axis==='tilt'||axis==='lean'){
    const max=axis==='at'?CHASSIS_REACH:axis==='lean'?LEAN_MAX:CUT_TILT;
    cut[axis]=clamp(Math.round(value*100)/100,-max,max);commitCuts();return;
  }
  const item=item3D(),from=item.place()[axis],by=axis==='rot'?signedDeg(value-from):clamp(value,-item.reach,item.reach)-from;
  if(!by){syncFields();return;}
  if(newStep)item.save();
  if(axis==='rot')item.turn(by);else item.move(axis==='x'?by:0,axis==='y'?by:0,axis==='z'?by:0);
  item.done();
}
function valueOf(axis){const cut=currentCut();return axis==='at'||axis==='tilt'||axis==='lean'?cut[axis]||0:item3D().place()[axis];}
// Arrow keys: along the axis that points that way in the current view, so up and down change Z when it
// is seen from the side. False when nothing is picked.
export function nudge3D(dx,dy,newStep){
  const item=item3D();if(!item||cuttingPane3D()||outlinePane3D())return false;
  const{az,pol}=S.gl.cam,k=Math.round(az/(Math.PI/2))&3,c=[1,0,-1,0][k],s=[0,1,0,-1][k],side=fromSide();
  const up=side?0:dy*Math.sign(Math.cos(pol)),step=[dx*c-up*s,dx*s+up*c,side?dy:0].map(v=>v*S.nudgeStep);
  if(newStep)item.save();
  item.move(...step);item.done();
  return true;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initMove3D(){
  $('#gl').addEventListener('dblclick',e=>{if(S.gl&&!(performance.now()-S.gl.wholeAt<400))pickSingle(e);});
  $('#glFold').onclick=togglePanel;$$('[data-gl-fold]').forEach(b=>b.onclick=togglePanel);
  $('#glExport').onclick=()=>$('#exportBtn').click();
  $('#glClose').onclick=()=>{if(COMPACT.matches&&hasSettings(tool3D())){setTool3D('select');$('[data-gl-tool=select]').focus();return;}S.gl.pick=null;syncMove3D();};
  $('#glHide').onclick=()=>{S.chassisOn=false;S.gl.pick=null;storeChassis();refresh();$('#glTreeHead').focus();};
  $('#glUndo').onclick=()=>$('#undoBtn').click();
  $('#glRedo').onclick=()=>$('#redoBtn').click();
  $$('[data-gl-field]').forEach(el=>el.addEventListener('change',()=>{
    const v=parseFloat(el.value);
    if(Number.isFinite(v))setValue(el.dataset.glField,v);else syncFields();
  }));
  $$('[data-gl-step]').forEach(b=>b.onclick=()=>{
    const[axis,sign]=b.dataset.glStep.split(','),by=axis==='rot'||axis==='tilt'||axis==='lean'?1:S.nudgeStep;
    setValue(axis,valueOf(axis)+by*sign);
  });
  $$('[data-gl-turn]').forEach(b=>b.onclick=()=>setValue('rot',valueOf('rot')+Number(b.dataset.glTurn)));
  $('#glHome').onclick=()=>{S.chassisPos={x:0,y:0,z:0,rot:normDeg(Math.round(S.chassisPos.rot/90)*90)};placeChassis();storeChassis();refresh();};
  $('#glCutList').onclick=e=>{const b=e.target.closest('[data-gl-cut]');if(b){S.gl.cut=Number(b.dataset.glCut);syncMove3D();}};
  $('#glCutAdd').onclick=()=>{
    const cut={dir:'z',tilt:0,at:0,keep:-1};cut.at=middleOfCut(cut);
    S.chassisCuts.push(cut);S.gl.cut=S.chassisCuts.length-1;commitCuts();
  };
  $$('#glCutKeep button').forEach(b=>b.onclick=()=>{const cut=currentCut(),saw=b.dataset.cutKeep==='0';if((cut.keep===0)===saw)return;changeCuts(()=>{cut.keep=saw?0:-1;delete cut.lean;delete cut.part;});});
  $('#glCutPart').onchange=e=>{const cut=currentCut();if(e.target.value)cut.part=e.target.value;else delete cut.part;commitCuts();};
  $$('#glCutDir button').forEach(b=>b.onclick=()=>{
    const cut=currentCut();cut.dir=b.dataset.cutDir;cut.tilt=0;delete cut.lean;cut.at=middleOfCut(cut);commitCuts();
  });
  $('#glCutRange').addEventListener('input',e=>{currentCut().at=Number(e.target.value);$('#glCutAt').value=fmt(currentCut().at);previewCut();});
  $('#glCutRange').addEventListener('change',commitCuts);
  $('#glCutFlip').onclick=()=>{const cut=currentCut();cut.keep=-cut.keep;commitCuts();};
  $('#glCutDel').onclick=()=>{changeCuts(cuts=>cuts.splice(S.gl.cut,1));toast(t('move3d.cutGone'));$('#glCutAdd').focus();};
}

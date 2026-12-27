// Open Jig Studio — the motion tool of the 3D view: a plate that turns or slides is dragged, its springs are
// pressed, and it goes back when it is let go. S.gl.motion holds where it is and is not saved; the design and the
// selection stay as they are. Any rebuild of the scene puts everything back.
import { CV } from './app.js';
import { stlThickness } from './exporters.js';
import { t } from './i18n.js';
import { putCoil, revealCoilPane } from './coils.js';
import { refresh } from './canvas2d.js';
import { bindMotionPanel, linksNow, motionNow, motionOf, motionPanelHTML, selMotion, setPivot } from './motion-panel.js';
import { boardToPlate, coilEnds, coilLength, coilWay, nearHole } from './motion.js';
import { holdLink, linkIds, linkedPoint, linkedTurn, restPoint, runLink, startLink } from './linkage.js';
import { hit3D, levelPoint, openProps, setMark, syncMove3D } from './move3d.js';
import { $, $$, COMPACT, D2R, S, clamp, fmt, pointInPoly, selectCoil, toast, xform } from './state.js';
import { glDepth } from './stl-solid.js';
import { setTool3D, tool3D } from './tools3d.js';
import { centreView, draw3D } from './view3d.js';
import { queueDraft } from './draft.js';

const FRAME_MAX=0.05,PIVOT_REACH=3; // s of real time a slow frame makes up for; mm around a hole that count as it
export function motioning(){return tool3D()==='motion';}
// ask: what the next tap gives; id: the motion being moved; run: let go and still moving
// sim: everything that moves with it (linkage.js); q: the value of the motion in hand
export function forgetMotion(){S.gl.motion={ask:null,id:null,sim:null,q:0,run:false,last:0};}

/* ---------- springs in the scene ---------- */
// Along x, as long as the free spring; it is only scaled when it is pressed.
function coilGeometry(spec){
  const turns=Math.max(3,Math.round(spec.solid/spec.wire)),shut=1/turns,r0=(spec.end-spec.wire)/2,r1=(spec.od-spec.wire)/2,flat=spec.wire/spec.free;
  const curve=new THREE.Curve();
  curve.getPoint=(k,to=new THREE.Vector3())=>{ // one closed turn at each end
    const x=k<shut?k/shut*flat:k>1-shut?1-(1-k)/shut*flat:flat+(k-shut)/(1-2*shut)*(1-2*flat);
    const r=spec.shape==='barrel'?r0+(r1-r0)*Math.sin(Math.PI*k):r1,a=k*turns*Math.PI*2;
    return to.set((x-0.5)*(spec.free-spec.wire),r*Math.cos(a),r*Math.sin(a));
  };
  return new THREE.TubeGeometry(curve,turns*18,spec.wire/2,6);
}
// Taken hold of as a whole: a ray that passes between the turns hits it too.
function rayOnCoil(ray,hits){
  if(!this.geometry.boundingBox)this.geometry.computeBoundingBox();
  const point=ray.ray.clone().applyMatrix4(this.matrixWorld.clone().invert()).intersectBox(this.geometry.boundingBox,new THREE.Vector3());if(!point)return;
  point.applyMatrix4(this.matrixWorld);hits.push({distance:ray.ray.origin.distanceTo(point),point,object:this});
}
// One mesh for each spring in view. orderOf(uid): the step of its plate in the exploded view.
export function coilMeshes(orderOf){
  const geos=new Map();
  return S.coils.map(coil=>{
    const inst=S.instances.find(i=>i.uid===coil.uid),spec=S.springTable.coils.find(s=>s.key===coil.spec);if(!inst||!inst.visible||!spec)return null;
    if(!geos.has(spec.key))geos.set(spec.key,coilGeometry(spec));
    const mesh=new THREE.Mesh(geos.get(spec.key),new THREE.MeshStandardMaterial({color:new THREE.Color(spec.color),roughness:0.35,metalness:0.7}));
    const z=inst.z+glDepth(inst,S.glShow,stlThickness(inst))/2+(coil.rise||0),{a,b}=coilEnds(coil);
    mesh.castShadow=true;mesh.position.z=z;
    mesh.userData={kind:'coil',uid:coil.uid,coil:coil.id,baseZ:z,order:orderOf(coil.uid),free:spec.free};
    placeCoil(mesh,xform(inst,a),xform(inst,b));mesh.raycast=rayOnCoil;
    return mesh;
  }).filter(Boolean);
}
function placeCoil(mesh,a,b){
  mesh.position.x=(a[0]+b[0])/2;mesh.position.y=(a[1]+b[1])/2;
  mesh.rotation.z=Math.atan2(b[1]-a[1],b[0]-a[0]);mesh.scale.x=Math.min(1,Math.hypot(b[0]-a[0],b[1]-a[1])/mesh.userData.free); // never drawn out: it lies loose
}

// The mesh follows while the spring is dragged; the scene is built again once it is let go.
export function moveCoilMesh(q){
  const mesh=S.gl.meshes.find(m=>m.userData.coil===q.id),inst=S.instances.find(i=>i.uid===q.uid),{a,b}=coilEnds(q);
  if(mesh){placeCoil(mesh,xform(inst,a),xform(inst,b));draw3D();}
}

/* ---------- movement ---------- */
// Puts a mesh where it is while the motions of sim have moved; one that they do not carry stays.
export function poseCarried(mesh,sim){
  const d=mesh.userData,carrier=uid=>sim.list.findIndex(b=>b.uids.includes(uid)); // −1: it stays
  if(d.kind==='coil'){
    const i=sim.list.findIndex(b=>b.model.coils.some(o=>o.id===d.coil));
    if(i<0){ // no motion here presses it: it lies on its plate
      const k=carrier(d.uid),c=S.coils.find(o=>o.id===d.coil);if(k<0||!c)return;
      const inst=S.instances.find(o=>o.uid===d.uid),ends=coilEnds(c);placeCoil(mesh,linkedPoint(sim,k,xform(inst,ends.a)),linkedPoint(sim,k,xform(inst,ends.b)));return;
    }
    const{model,up}=sim.list[i],w=coilWay(model,model.coils.find(o=>o.id===d.coil),sim.q[i]),p=linkedPoint(sim,i,w.from),f=linkedPoint(sim,up,w.fixed);
    placeCoil(mesh,...w.moving==='a'?[p,f]:[f,p]);return;
  }
  const k=['plate','spring','screw','roller','brake'].includes(d.kind)?carrier(d.uid):-1;if(k<0)return;
  if(d.at){const p=linkedPoint(sim,k,d.at);mesh.position.x=p[0];mesh.position.y=p[1];if(d.kind==='brake')mesh.rotation.z=linkedTurn(sim,k);return;}
  const inst=S.instances.find(i=>i.uid===d.uid),[x,y]=linkedPoint(sim,k,[inst.x,inst.y]);
  mesh.position.x=x;mesh.position.y=y;mesh.rotation.z=inst.rot*D2R+linkedTurn(sim,k);
}
function poseMotion(){
  const g=S.gl.motion,{sim}=g;if(!sim)return;g.q=sim.q[sim.at];
  S.gl.meshes.forEach(mesh=>poseCarried(mesh,sim));
  readMotion();draw3D();
}
// The values that change while it moves; the panel is not drawn again.
function readMotion(){
  const g=S.gl.motion,m=selMotion(),i=m&&g.sim?g.sim.list.findIndex(b=>b.id===m.id):-1,model=m&&(i<0?motionNow(m):g.sim.list[i].model),q=i<0?0:g.sim.q[i],out=$('#glMotionNow');
  if(!m||model.problem||model.still){out.textContent='';return;}
  const v=Math.round((model.turn?q/D2R:q)*10)/10||0;
  out.textContent=(v>0?'+':'')+fmt(v,1)+(model.turn?'°':' mm');
  model.coils.forEach(c=>{
    const el=$('#glMotionBody [data-coil-now="'+c.id+'"]'),l=coilLength(model,c,q);if(!el)return;
    el.textContent=fmt(l,1)+' mm';el.closest('button').classList.toggle('shut',l<=c.spec.solid+0.02);
  });
}
// Called for every frame of the view.
export function playMotion(){
  const g=S.gl.motion;if(!g||!g.run)return;
  const now=performance.now(),dt=Math.min(FRAME_MAX,(now-g.last)/1000)*S.motionSpeed;g.last=now;
  g.run=runLink(g.sim,dt);poseMotion();
}
// Back to where the plates lie; false when they are there.
export function resetMotion(){
  const g=S.gl.motion;if(!g||!g.sim)return false;
  const away=g.run||g.sim.q.some(Boolean);g.run=false;g.sim.q.fill(0);poseMotion();g.id=g.sim=null;
  return away;
}

/* ---------- pointer ---------- */
const valueAt=(model,[x,y])=>model.turn?Math.atan2(y-model.pivot[1],x-model.pivot[0]):x*model.dir[0]+y*model.dir[1];
// True when the pointer is on a plate that can move, which then follows it. On the way back it is caught.
export function motionGrab(e){
  const g=S.gl.motion;if(!motioning()||g.ask)return false;
  const hit=hit3D(e),m=hit&&['plate','screw','roller'].includes(hit.object.userData.kind)&&motionOf(hit.object.userData.uid);if(!m)return false;
  const z=hit.point.z,at=levelPoint(e,z);if(!at)return false;
  const i=g.sim?g.sim.list.findIndex(b=>b.id===m.id):-1;
  if(i<0||g.sim.list[i].model.still){
    const links=linksNow(),models=new Map(linkIds(links,m.id).map(id=>[id,motionNow(S.motions.find(o=>o.id===id),links)]));
    if(models.get(m.id).problem){if(S.selectedMotionId!==m.id){S.selectedMotionId=m.id;syncMotion3D();}return false;} // the panel says what is missing
    resetMotion();g.sim=startLink(m.id,links,models,S.instances,S.motions);
  }else g.sim.at=i;
  g.id=m.id;g.run=false;g.sim.left=0;g.sim.v.fill(0);g.q=g.sim.q[g.sim.at];const{list}=g.sim;
  S.drag={type:'motion3d',z,moved:false,...list.length>1?{grip:restPoint(g.sim,g.sim.at,at)}:{last:valueAt(list[0].model,at),q:g.q}};
  return true;
}
export function motionDrag(e){
  const g=S.gl.motion,d=S.drag,at=levelPoint(e,d.z);if(!at)return;
  if(!d.moved){d.moved=true;if(S.selectedMotionId!==g.id){S.selectedMotionId=g.id;syncMotion3D();}}
  if(d.grip){holdLink(g.sim,g.sim.at,d.grip,at);poseMotion();return;} // the springs have a say in it
  const{model}=g.sim.list[0],v=valueAt(model,at);let by=v-d.last;
  if(model.turn)by=Math.atan2(Math.sin(by),Math.cos(by)); // over the seam of the angle
  d.last=v;d.q+=by;g.sim.q[0]=clamp(d.q,model.lo,model.hi);poseMotion();
}
export function motionDrop(){
  const g=S.gl.motion,moved=S.drag.moved||g.sim.q.some(Boolean);S.drag=null;
  if(moved){g.sim.v.fill(0);g.run=true;g.last=performance.now();}
}
// The plates in view under the pointer, the nearest first: {inst, at: the point on its face (board), p: the same (plate)}
export function facesUnder(e){
  const up=Math.cos(S.gl.cam.pol)>=0;
  return S.instances.filter(i=>i.visible).sort((a,b)=>up?b.z-a.z:a.z-b.z).map(inst=>{
    const at=levelPoint(e,inst.z+(up?glDepth(inst,S.glShow,stlThickness(inst)):0));return at&&{inst,at,p:boardToPlate(inst,at)};
  }).filter(Boolean);
}
// A tap while a hole or a place is asked for, or on a spring. False: it picks a plate, as with the other tools.
export function motionTap(e){
  if(!motioning())return false;
  const g=S.gl.motion,hit=hit3D(e),m=selMotion();
  if(!g.ask){
    if(!hit||hit.object.userData.kind!=='coil')return false;
    S.gl.pick='plates';openProps(true);selectCoil(hit.object.userData.coil);refresh();return true; // its settings
  }
  if(!m&&g.ask==='pivot'){g.ask=null;return false;}
  const spots=facesUnder(e);
  if(g.ask==='pivot'){
    const hole=spots.map(s=>nearHole([s.inst],s.at,PIVOT_REACH)).find(Boolean);
    if(!hole){toast(t('motion.noHole'));return true;}
    setPivot(hole);return true;
  }
  const spot=spots.find(s=>pointInPoly(...s.p,s.inst.outline)); // an opening counts too, although the ray falls through it
  if(!spot){toast(t('motion.noPlace'));return true;}
  putCoil(spot.inst,spot.p);
  return true;
}

/* ---------- panel ---------- */
function markMotion(){
  const m=motioning()&&selMotion(),model=m&&motionNow(m);if(!m||!model.turn){setMark('motionMark',null);return;}
  const inst=S.instances.find(i=>i.uid===m.pivot.uid),[x,y]=model.pivot,z=inst.z+glDepth(inst,S.glShow,stlThickness(inst))+0.3;
  const ring=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({length:40},(_,k)=>new THREE.Vector3(x+2.4*Math.cos(k*Math.PI/20),y+2.4*Math.sin(k*Math.PI/20),z))),
    new THREE.LineBasicMaterial({color:new THREE.Color(CV.sel),depthTest:false,transparent:true}));
  ring.renderOrder=30;setMark('motionMark',ring);
}
export function syncMotion3D(){
  const on=motioning(),box=$('#glMotionBody'),held=on&&box.contains(document.activeElement)?document.activeElement.id:'';
  $('#glMotion').hidden=!on;markMotion();if(!on)return;
  box.innerHTML=motionPanelHTML(S.gl.motion.ask);if(held&&document.getElementById(held))document.getElementById(held).focus({preventScroll:true});
  revealCoilPane(box);
  const keys=box.firstElementChild,now=keys.querySelector('.on');if(now)keys.scrollLeft=now.offsetLeft-keys.offsetLeft-(keys.clientWidth-now.offsetWidth)/2; // one row on a phone
  $$('[data-motion-speed]').forEach(b=>{const now=Number(b.dataset.motionSpeed)===S.motionSpeed;b.classList.toggle('on',now);b.setAttribute('aria-pressed',String(now));});
  readMotion();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initMotion3D(){
  bindMotionPanel($('#glMotionBody'),what=>{resetMotion();S.gl.motion.ask=S.gl.motion.ask===what?null:what;
    if(COMPACT.matches&&S.gl.motion.ask)openProps(false); // the next tap is in the scene
    syncMove3D();centreView(true);});
  $$('[data-motion-speed]').forEach(b=>b.onclick=()=>{S.motionSpeed=Number(b.dataset.motionSpeed);queueDraft();syncMotion3D();});
  $('#glMotionClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
}

// Open Jig Studio — the motion tool of the 3D view: a plate that turns or slides is dragged, its springs are
// pressed, and it goes back when it is let go. S.gl.motion holds where it is and is not saved; the design and the
// selection stay as they are. Any rebuild of the scene puts everything back.
import { CV } from './app.js';
import { stlThickness } from './exporters.js';
import { t } from './i18n.js';
import { bindMotionPanel, changeMotion, motionNow, motionOf, motionPanelHTML, selMotion } from './motion-panel.js';
import { MOTION_LIMITS, boardToPlate, coilAt, coilEnds, coilLength, coilWay, movedPlates, movedPoint, moveOn, nearHole, openingAt, pressedEnd } from './motion.js';
import { hit3D, levelPoint, setMark, syncMove3D } from './move3d.js';
import { $, $$, D2R, S, clamp, fmt, pointInPoly, toast, xform } from './state.js';
import { glDepth } from './stl-solid.js';
import { setTool3D, tool3D } from './tools3d.js';
import { queueDraft } from './draft.js';

const FRAME_MAX=0.05,PIVOT_REACH=3; // s of real time a slow frame makes up for; mm around a hole that count as it
export function motioning(){return tool3D()==='motion';}
// ask: what the next tap gives; id: the motion being moved, with its model, q and v; run: let go and still moving
export function forgetMotion(){S.gl.motion={ask:null,id:null,model:null,q:0,v:0,left:0,run:false,last:0};}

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
// One mesh for each spring of a motion in view. orderOf(uid): the step of its plate in the exploded view.
export function coilMeshes(orderOf){
  const geos=new Map();
  return S.motions.flatMap(m=>m.coils.map(coil=>{
    const inst=S.instances.find(i=>i.uid===coil.uid),spec=S.springTable.coils.find(s=>s.key===coil.spec);if(!inst||!inst.visible||!spec)return null;
    if(!geos.has(spec.key))geos.set(spec.key,coilGeometry(spec));
    const mesh=new THREE.Mesh(geos.get(spec.key),new THREE.MeshStandardMaterial({color:new THREE.Color(spec.color),roughness:0.35,metalness:0.7}));
    const z=inst.z+glDepth(inst,S.glShow,stlThickness(inst))/2,{a,b}=coilEnds(coil);
    mesh.castShadow=true;mesh.position.z=z;
    mesh.userData={kind:'coil',uid:coil.uid,motion:m.id,coil:coil.id,baseZ:z,order:orderOf(coil.uid),free:spec.free};
    placeCoil(mesh,xform(inst,a),xform(inst,b));
    return mesh;
  })).filter(Boolean);
}
function placeCoil(mesh,a,b){
  mesh.position.x=(a[0]+b[0])/2;mesh.position.y=(a[1]+b[1])/2;
  mesh.rotation.z=Math.atan2(b[1]-a[1],b[0]-a[0]);mesh.scale.x=Math.min(1,Math.hypot(b[0]-a[0],b[1]-a[1])/mesh.userData.free); // never drawn out: it lies loose
}

/* ---------- movement ---------- */
function poseMotion(){
  const g=S.gl.motion,m=S.motions.find(o=>o.id===g.id);if(!m)return;
  const uids=new Set(movedPlates(m,S.instances).map(i=>i.uid));
  S.gl.meshes.forEach(mesh=>{
    const d=mesh.userData;
    if(d.kind==='coil'){
      const q=d.motion===m.id&&g.model.coils.find(o=>o.id===d.coil);if(!q)return;
      const w=coilWay(g.model,q,g.q),p=movedPoint(g.model,w.from,g.q);placeCoil(mesh,...w.moving==='a'?[p,w.fixed]:[w.fixed,p]);return;
    }
    if(!uids.has(d.uid)||d.kind!=='plate'&&d.kind!=='spring')return;
    const inst=S.instances.find(i=>i.uid===d.uid),[x,y]=movedPoint(g.model,[inst.x,inst.y],g.q);
    mesh.position.x=x;mesh.position.y=y;mesh.rotation.z=inst.rot*D2R+(g.model.turn?g.q:0);
  });
  readMotion();
}
// The values that change while it moves; the panel is not drawn again.
function readMotion(){
  const g=S.gl.motion,m=selMotion(),model=m&&(g.id===m.id?g.model:motionNow(m)),q=m&&g.id===m.id?g.q:0,out=$('#glMotionNow');
  if(!m||model.problem){out.textContent='';$$('[data-coil-now]').forEach(el=>{el.textContent='';});return;}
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
  g.run=moveOn(g.model,g,dt);poseMotion();
}
// Back to where the plates lie; false when they are there.
export function resetMotion(){
  const g=S.gl.motion;if(!g||!g.id)return false;
  const away=g.run||!!g.q;g.run=false;g.q=g.v=0;poseMotion();g.id=null;
  return away;
}

/* ---------- pointer ---------- */
const valueAt=(model,[x,y])=>model.turn?Math.atan2(y-model.pivot[1],x-model.pivot[0]):x*model.dir[0]+y*model.dir[1];
// True when the pointer is on a plate that can move, which then follows it. On the way back it is caught.
export function motionGrab(e){
  const g=S.gl.motion;if(!motioning()||g.ask)return false;
  const hit=hit3D(e),m=hit&&hit.object.userData.kind==='plate'&&motionOf(hit.object.userData.uid);if(!m)return false;
  const z=hit.point.z,at=levelPoint(e,z);if(!at)return false;
  if(g.id!==m.id){
    const model=motionNow(m);if(model.problem)return false; // the panel says what is missing
    resetMotion();Object.assign(g,{id:m.id,model,q:0,v:0});
  }
  g.run=false;g.left=0;
  S.drag={type:'motion3d',z,last:valueAt(g.model,at),q:g.q,moved:false};
  return true;
}
export function motionDrag(e){
  const g=S.gl.motion,d=S.drag,at=levelPoint(e,d.z);if(!at)return;
  if(!d.moved){d.moved=true;if(S.selectedMotionId!==g.id){S.selectedMotionId=g.id;S.motionCoil=null;syncMotion3D();}}
  const v=valueAt(g.model,at);let by=v-d.last;
  if(g.model.turn)by=Math.atan2(Math.sin(by),Math.cos(by)); // over the seam of the angle
  d.last=v;d.q+=by;g.q=clamp(d.q,g.model.lo,g.model.hi);poseMotion();
}
export function motionDrop(){
  const g=S.gl.motion,moved=S.drag.moved||g.q!==0;S.drag=null;
  if(moved){g.v=0;g.run=true;g.last=performance.now();}
}
// The plates in view under the pointer, the nearest first: {inst, at: the point on its face (board), p: the same (plate)}
function facesUnder(e){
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
    S.selectedMotionId=hit.object.userData.motion;S.motionCoil=hit.object.userData.coil;syncMotion3D();return true;
  }
  if(!m){g.ask=null;return false;}
  const spots=facesUnder(e);
  if(g.ask==='pivot'){
    const hole=spots.map(s=>nearHole([s.inst],s.at,PIVOT_REACH)).find(Boolean);
    if(!hole){toast(t('motion.noHole'));return true;}
    changeMotion(o=>{o.pivot=hole;});return true;
  }
  const spec=S.springTable.coils[0],spot=spots.find(s=>pointInPoly(...s.p,s.inst.outline)); // an opening counts too, although the ray falls through it
  if(!spot){toast(t('motion.noPlace'));return true;}
  if(m.coils.length>=MOTION_LIMITS.coils)return true;
  const coil={id:Math.max(0,...m.coils.map(q=>q.id))+1,spec:spec.key,uid:spot.inst.uid,...coilAt(spot.inst,spot.p,spec),moving:'a'},end=pressedEnd(m,coil,S.instances,S.springTable);
  coil.moving=openingAt(spot.inst,spot.p)?'both':end||'a';S.motionCoil=coil.id;
  changeMotion(o=>{o.coils.push(coil);});
  if(!end&&!motionNow(m).problem)toast(t('motion.notPressed'));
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
  $$('[data-motion-speed]').forEach(b=>{const now=Number(b.dataset.motionSpeed)===S.motionSpeed;b.classList.toggle('on',now);b.setAttribute('aria-pressed',String(now));});
  readMotion();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initMotion3D(){
  bindMotionPanel($('#glMotionBody'),what=>{resetMotion();S.gl.motion.ask=S.gl.motion.ask===what?null:what;syncMove3D();});
  $$('[data-motion-speed]').forEach(b=>b.onclick=()=>{S.motionSpeed=Number(b.dataset.motionSpeed);queueDraft();syncMotion3D();});
  $('#glMotionClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
}

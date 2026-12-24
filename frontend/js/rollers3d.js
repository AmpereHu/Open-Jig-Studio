// Open Jig Studio — the rollers of the test fit in the 3D view. They are only shown: neither cuts nor STL have them.
import { stlThickness } from './exporters.js';
import { ROLLER_COLORS, rollerInst, rollerWorld } from './fit-tools.js';
import { queueDraft } from './draft.js';
import { $, S } from './state.js';
import { glDepth } from './stl-solid.js';
import { sync3D } from './view3d.js';

const ROLLER={high:4,rim:0.8,hub:1.9,gap:0.4,bolt:1}; // mm: height, wall of the tyre, radius of the hub, space to the plate, radius of the bolt
// The bolt and the hub, or the ring that turns: z 0 is the face of the plate, up is away from it.
function rollerParts(r,deep){
  const lift=(r.lift||0)+ROLLER.gap,ring=new THREE.Shape();ring.absarc(0,0,r.dia/2,0,Math.PI*2);
  const hole=new THREE.Path();hole.absarc(0,0,Math.max(ROLLER.hub+0.2,r.dia/2-ROLLER.rim-1),0,Math.PI*2,true);ring.holes.push(hole);
  const tyre=new THREE.ExtrudeGeometry(ring,{depth:ROLLER.high,bevelEnabled:false,curveSegments:40});tyre.translate(0,0,lift);
  const long=deep+lift+ROLLER.high+1.4,web=Math.max(ROLLER.hub,r.dia/2-ROLLER.rim-0.9);
  const cylinder=(radius,high,z)=>new THREE.CylinderGeometry(radius,radius,high,32).rotateX(Math.PI/2).translate(0,0,z+high/2);
  const solid=[cylinder(ROLLER.bolt,long,-deep),cylinder(ROLLER.hub,lift+ROLLER.high+0.8,0),cylinder(web,ROLLER.high-1.6,lift+0.8)];
  return{tyre,solid};
}
export function rollerMeshes(orderOf){
  if(!S.glRollers)return[];
  return S.rollers.flatMap(r=>{
    const inst=rollerInst(r),at=rollerWorld(r);if(!inst||!inst.visible||!at)return[];
    const deep=glDepth(inst,S.glShow,stlThickness(inst)),under=r.side==='bottom',z=under?inst.z:inst.z+deep,{tyre,solid}=rollerParts(r,deep);
    return[[tyre,ROLLER_COLORS[r.dia]||'#888888',0.6,0.1],...solid.map(g=>[g,'#c3c8cf',0.35,0.6])].map(([geo,color,roughness,metalness])=>{
      if(under)geo.rotateX(Math.PI);
      const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color,roughness,metalness}));
      mesh.castShadow=true;mesh.position.set(at[0],at[1],z);mesh.userData={kind:'roller',uid:inst.uid,roller:r.id,baseZ:z,order:orderOf(inst.uid),at};
      return mesh;
    });
  });
}
export function syncRollers3D(){$('#glRollers').checked=S.glRollers;$('#glRollersField').hidden=!S.rollers.length;}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initRollers3D(){$('#glRollers').onchange=e=>{S.glRollers=e.target.checked;queueDraft();sync3D();};}

// Open Jig Studio — measuring in the 3D view: a tap on a round hole gives its diameter, two points their
// distance. Points snap to hole centres, corners and edges (measure-snap.js). S.gl.measure holds up to two
// points and is not saved; a change of the design clears it. Nothing here changes the design or the selection.
import { CV } from './app.js';
import { chassisToWorld } from './chassis.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { cutHoles } from './geometry.js';
import { t } from './i18n.js';
import { edgeSpot, gapOf, holeSpot } from './measure-snap.js';
import { hit3D, rayAt, setMark, syncMove3D } from './move3d.js';
import { $, S, fmt, xform } from './state.js';
import { setTool3D, tool3D } from './tools3d.js';

// EDGE_ANGLE: least angle (degrees) between two faces for an edge to count; SNAP_PX: mouse and finger
const EDGE_ANGLE=20,SNAP_PX={mouse:9,touch:16},edgesOf=new WeakMap(); // geometry: its edges, found when first needed
let dotImage=null,hoverAsked=0;

export function measuring(){return tool3D()==='measure';}
export function forgetMeasure(){S.gl.measure={pts:[],hover:null,holes:null};}
/* ---------- where the pointer snaps to ---------- */
function meshEdges(mesh){
  const geo=mesh.geometry;
  if(!edgesOf.has(geo)){const e=new THREE.EdgesGeometry(geo,EDGE_ANGLE);edgesOf.set(geo,e.attributes.position.array);e.dispose();}
  return edgesOf.get(geo);
}
// The wall of a hole in the mesh of its plate: {lo, hi, r}, or null when there is none. A printed jig may have
// a wider opening in its place, such as the seat of a nut: that has the same centre and no diameter (r null).
function wallOf(mesh,[x,y,r]){
  const pos=meshEdges(mesh),ends=within=>{
    let n=0,lo=Infinity,hi=-Infinity;
    for(let i=0;i<pos.length;i+=3)if(within(Math.hypot(pos[i]-x,pos[i+1]-y))){n++;lo=Math.min(lo,pos[i+2]);hi=Math.max(hi,pos[i+2]);}
    return{n,lo,hi};
  };
  const round=ends(d=>Math.abs(d-r)<0.02);if(round.n>=6)return{...round,r};
  const top=mesh.localToWorld(new THREE.Vector3(x,y,1000)),ray=new THREE.Raycaster(top,new THREE.Vector3(0,0,-1));
  if(ray.intersectObject(mesh,false).length)return null; // closed
  const wide=ends(d=>d<r+3);return wide.n?{...wide,r:null}:null;
}
// The round holes in view: of the plates as they are drawn, and of the parts of the chassis that are shown.
function holesInView(){
  const list=[],models=S.gl.meshes.filter(m=>m.userData.kind==='chassis'&&!m.userData.tire&&m.geometry.index.count);
  for(const m of S.gl.meshes.filter(q=>q.userData.kind==='plate')){
    const inst=S.instances.find(i=>i.uid===m.userData.uid);if(!inst)continue;
    for(const h of cutHoles(inst.holes,inst.slots)){
      const wall=wallOf(m,h),[x,y]=xform(inst,h);if(wall)list.push({x,y,z0:m.position.z+wall.lo,z1:m.position.z+wall.hi,r:wall.r});
    }
  }
  if(!models.length)return list;
  const{data,holeZ}=S.chassisBase,left=new Set(S.chassisPart.data.holes),r=data.holeRadius??null,near=(r??1)+1;
  data.holes.forEach((h,k)=>{
    if(!left.has(h)||!holeZ?.[k])return; // cut away
    const[z0,z1]=holeZ[k].map(v=>v*MESH_UNIT);
    if(!models.some(m=>[z0,z1].some(z=>edgeSpot(meshEdges(m),[h[0],h[1],z],near))))return; // its part is hidden
    const[x,y]=chassisToWorld(h);list.push({x,y,z0:z0+S.chassisPos.z,z1:z1+S.chassisPos.z,r});
  });
  return list;
}
// How long px pixels of the screen are at a distance from the camera (mm)
function pixelReach(px,dist){
  const c=S.gl.camera,h=$('#gl').getBoundingClientRect().height;
  return px/h*(c.isOrthographicCamera?(c.top-c.bottom)/c.zoom:2*dist*Math.tan(c.fov*Math.PI/360));
}
function spotAt(e){
  const g=S.gl,{ray}=rayAt(e),hit=hit3D(e),reach=pixelReach(e.pointerType==='touch'?SNAP_PX.touch:SNAP_PX.mouse,hit?hit.distance:g.cam.dist);
  g.measure.holes??=holesInView();
  const hole=holeSpot({o:ray.origin.toArray(),d:ray.direction.toArray()},g.measure.holes,hit?hit.distance:Infinity,reach/3);
  if(hole||!hit)return hole;
  const m=hit.object,near=edgeSpot(meshEdges(m),m.worldToLocal(hit.point.clone()).toArray(),reach);
  return near?{kind:near.kind,p:m.localToWorld(new THREE.Vector3(...near.p)).toArray()}:{kind:'face',p:hit.point.toArray()};
}
/* ---------- pointer ---------- */
export function measureTap(e){
  const m=S.gl.measure,spot=spotAt(e);if(!spot)return;
  m.pts=m.pts.length===2?[spot]:[...m.pts,spot];m.hover=null;
  syncMeasure3D();
}
// A mouse shows where a press would snap to; null: it has left, or turns the view.
export function measureHover(e){
  if(!measuring())return;
  cancelAnimationFrame(hoverAsked);
  if(!e){S.gl.measure.hover=null;markMeasure();return;}
  if(e.pointerType!=='mouse')return;
  hoverAsked=requestAnimationFrame(()=>{if(measuring()){S.gl.measure.hover=spotAt(e);markMeasure();}});
}
// False when there is nothing to clear.
export function clearMeasure(){
  const had=S.gl.measure.pts.length>0;
  S.gl.measure.pts=[];S.gl.measure.hover=null;syncMeasure3D();
  return had;
}
/* ---------- marks and readings ---------- */
function dotTexture(){
  if(dotImage)return dotImage;
  const c=document.createElement('canvas');c.width=c.height=64;
  const x=c.getContext('2d');x.fillStyle='#fff';x.beginPath();x.arc(32,32,30,0,Math.PI*2);x.fill();
  return dotImage=new THREE.CanvasTexture(c);
}
function markMeasure(){
  const{pts,hover}=S.gl.measure,on=measuring()&&(pts.length||hover);if(!on){setMark('measureMark',null);return;}
  const group=new THREE.Group(),color=new THREE.Color(CV.sel),look={color,depthTest:false,transparent:true};
  const put=o=>{o.renderOrder=30;group.add(o);},at=list=>new THREE.BufferGeometry().setFromPoints(list.map(p=>new THREE.Vector3(...p)));
  if(pts.length===2)put(new THREE.Line(at(pts.map(q=>q.p)),new THREE.LineBasicMaterial(look)));
  const dot=(q,opacity)=>{
    put(new THREE.Points(at([q.p]),new THREE.PointsMaterial({...look,map:dotTexture(),size:9,sizeAttenuation:false,opacity})));
    if(q.d)put(new THREE.LineLoop(at(Array.from({length:48},(_,k)=>[q.p[0]+q.d/2*Math.cos(k*Math.PI/24),q.p[1]+q.d/2*Math.sin(k*Math.PI/24),q.p[2]])),new THREE.LineBasicMaterial({...look,opacity})));
  };
  pts.forEach(q=>dot(q,1));if(hover)dot(hover,0.6);
  setMark('measureMark',group);
}
function spotName(q){return t('measure3d.'+q.kind)+(q.d?' Ø'+fmt(q.d,2):'');}
export function syncMeasure3D(){
  const on=measuring(),{pts}=S.gl.measure,[a,b]=pts;
  $('#glMeasure').hidden=!on;markMeasure();if(!on)return;
  const gap=b&&gapOf(a,b),axes=(v,d)=>['X','Y','Z'].map((n,k)=>d+n+' '+fmt(Math.round(v[k]*100)/100||0,2)); // no -0.00
  $('#glMeasureMain').textContent=gap?t(gap.centres?'measure3d.centres':'measure3d.distance')+' '+fmt(gap.dist,2)+' mm':a?spotName(a):t('measure3d.pick');
  $('#glMeasureAxes').innerHTML=(gap?axes([gap.dx,gap.dy,gap.dz],'Δ'):a?axes(a.p,''):[]).map(s=>'<span>'+s+'</span>').join('');
  $('#glMeasureMore').textContent=gap?spotName(a)+' → '+spotName(b):a?t('measure3d.next'):t('measure3d.help');
  $('#glMeasureClear').disabled=!a;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initMeasure3D(){
  $('#glMeasureClear').onclick=()=>{clearMeasure();syncMove3D();$('#glMeasureClose').focus();};
  $('#glMeasureClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
}

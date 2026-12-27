// Open Jig Studio — the brakes in the 3D view and in the cornering simulation: the sponges as they were cut, grooved and pressed, and the brake
// tool of the view. A brake is put under a plate by a tap, and dragged along it.
import { CV } from './app.js';
import { brakeAt, brakeDrag, brakeName, brakePlate, deleteBrake, dragBrakeTo, drawBrakePane, putBrake, selBrake, selectBrake } from './brakes.js';
import { BRAKE_COLORS, brakeGrid, brakePlace } from './brake-shape.js';
import { refresh } from './canvas2d.js';
import { t } from './i18n.js';
import { hit3D, levelPoint, syncMove3D } from './move3d.js';
import { $, S, isTypingTarget, restore } from './state.js';
import { setTool3D, tool3D } from './tools3d.js';
import { draw3D } from './view3d.js';

export function braking(){return tool3D()==='brake';}
/* The sponge as a closed body, its upper face at z 0: x and y are its own. Fields of one row that are as thick as each other are drawn as one. */
function spongeGeometry(b,grid){
  const{nx,ny,dx,dy,t:thick,dense}=grid,xyz=[],rgb=[],base=new THREE.Color(BRAKE_COLORS[b.sponge]),x=i=>i*dx-b.w/2,y=j=>j*dy-b.l/2;
  const face=(p,k)=>{const c=[0,1,2,0,2,3];for(const i of c)xyz.push(...p[i]);const f=1-0.45*(1-1/dense[k]);for(let i=0;i<6;i++)rgb.push(base.r*f,base.g*f,base.b*f);};
  const at=(i,j)=>i<0||j<0||i>=nx||j>=ny?0:thick[j*nx+i];
  for(let j=0;j<ny;j++)for(let i=0,e;i<nx;i=e){const h=at(i,j),k=j*nx+i;e=i+1;while(e<nx&&Math.abs(at(e,j)-h)<1e-6&&dense[j*nx+e]===dense[k])e++;face([[x(i),y(j),-h],[x(i),y(j+1),-h],[x(e),y(j+1),-h],[x(e),y(j),-h]],k);}
  for(let j=0;j<ny;j++)for(let i=0;i<=nx;i++){const a=at(i-1,j),c=at(i,j);if(Math.abs(a-c)>1e-6)face(a>c?[[x(i),y(j),-c],[x(i),y(j),-a],[x(i),y(j+1),-a],[x(i),y(j+1),-c]]:[[x(i),y(j),-a],[x(i),y(j+1),-a],[x(i),y(j+1),-c],[x(i),y(j),-c]],j*nx+(a>c?i-1:i));}
  for(let j=0;j<=ny;j++)for(let i=0,e;i<nx;i=e){const a=at(i,j-1),c=at(i,j);e=i+1;while(e<nx&&Math.abs(at(e,j-1)-a)<1e-6&&Math.abs(at(e,j)-c)<1e-6)e++;if(Math.abs(a-c)>1e-6)face(a>c?[[x(i),y(j),-a],[x(i),y(j),-c],[x(e),y(j),-c],[x(e),y(j),-a]]:[[x(i),y(j),-a],[x(e),y(j),-a],[x(e),y(j),-c],[x(i),y(j),-c]],(a>c?j-1:j)*nx+i);}
  face([[x(0),y(0),0],[x(nx),y(0),0],[x(nx),y(ny),0],[x(0),y(ny),0]],0);
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));geo.computeVertexNormals();return geo;
}
// Under the plate of carbon, whatever is printed for it.
export function brakeMeshes(orderOf){
  return S.brakes.flatMap(b=>{
    const inst=brakePlate(b);if(!inst||!inst.visible)return[];const grid=brakeGrid(b),{at,right,front,top}=brakePlace(b,inst,grid),geo=spongeGeometry(b,grid);
    // laid out as on the board, so that a plate that carries it only has to turn it
    geo.applyMatrix4(new THREE.Matrix4().set(right[0],front[0],0,0,right[1],front[1],0,0,0,0,1,0,0,0,0,1));
    const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:THREE.DoubleSide}));
    mesh.castShadow=mesh.receiveShadow=true;mesh.position.set(...at,top);mesh.userData={kind:'brake',uid:inst.uid,brake:b.id,baseZ:top,order:orderOf(b.uid),at};return[mesh];
  });
}
function markBrakes(){S.gl.meshes.forEach(m=>{if(m.userData.kind==='brake')m.material.emissive.set(braking()&&m.userData.brake===S.selectedBrakeId?CV.sel:'#000000').multiplyScalar(0.35);});draw3D();}

/* ---------- the tool ---------- */
// True when the tap was for a brake or for the tool.
export function brakeTap(e){
  const hit=hit3D(e),{kind,brake}=hit?hit.object.userData:{};
  if(kind==='brake'&&['select','brake'].includes(tool3D())){selectBrake(brake);if(braking())syncMove3D();else setTool3D('brake');return true;}
  if(!braking())return false;
  const under=kind==='plate'&&brakeAt([hit.point.x,hit.point.y]); // seen from above the plate hides it
  if(under&&under!==selBrake()){selectBrake(under.id);syncMove3D();}else if(selBrake()){S.selectedBrakeId=null;syncMove3D();}else if(kind==='plate')putBrake([hit.point.x,hit.point.y],S.instances.find(i=>i.uid===hit.object.userData.uid&&!i.pocket));
  return true;
}
export function brakeGrab(e){
  if(!braking()||Math.abs(Math.cos(S.gl.cam.pol))<0.3)return false;const hit=hit3D(e);if(!hit||hit.object.userData.kind!=='brake')return false;
  const b=S.brakes.find(o=>o.id===hit.object.userData.brake),z=hit.point.z,at=levelPoint(e,z);if(!at)return false;
  if(selBrake()!==b){selectBrake(b.id);syncMove3D();}
  S.drag={type:'brake3d',z,...brakeDrag(b,at)};return true;
}
export function brakeDrag3D(e){
  const at=levelPoint(e,S.drag.z),b=selBrake();if(!at||!b)return;dragBrakeTo(S.drag,at);
  const p=brakePlace(b,brakePlate(b)).at;S.gl.meshes.forEach(m=>{if(m.userData.brake===b.id){m.position.x=p[0];m.position.y=p[1];}});draw3D();
}
export function brakeDrop3D(undo=false){const{saved}=S.drag;S.drag=null;if(saved){if(undo)restore(S.undoStack.pop());else refresh();}}
export function syncBrake3D(){
  const on=braking(),b=selBrake();$('#glBrake').hidden=!on;markBrakes();drawBrakePane($('#glBrakeBody'),on);if(!on)return;
  $('#glBrakeName').textContent=b?brakeName(b):t('brake.tool');$('#glBrakeUndo').disabled=$('#undoBtn').disabled;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initBrakes3D(){
  $('#glBrakeClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
  $('#glBrakeUndo').onclick=()=>$('#undoBtn').click();
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace'||S.modalOpen||S.drag||isTypingTarget(e.target)||!$('#glOverlay').classList.contains('open')||!braking()||!selBrake())return;
    e.preventDefault();e.stopImmediatePropagation();deleteBrake();
  },true);
}

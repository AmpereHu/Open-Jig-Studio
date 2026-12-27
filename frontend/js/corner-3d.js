// Open Jig Studio — the cornering simulation in space: the track with its walls, the car with everything on it as the run
// has it at one moment, and the forces on its rollers. It has a scene of its own; nothing here changes the design or S.
import { CV } from './app.js';
import { poseShaft } from './assembly3d.js';
import { cornerPose } from './corner-sim.js';
import { FLEX_ENDS } from './flex-car.js';
import { clipKeep } from './guide-lines.js';
import { poseCarried } from './motion3d.js';
import { D2R, clamp, fmt } from './state.js';
import { carMeshes } from './view3d.js';

export const STAGE_FOV=38,FLOOR_THICK=3,WALL_THICK=3; // degrees; mm, only to look at
// back and side go along with the car, whole shows all of the track; az, pol as in view3d.js
const STAGE_VIEWS={back:{az:-0.45,pol:1.08,dist:330},side:{az:-Math.PI/2,pol:1.3,dist:340},whole:{az:-0.5,pol:0.85,dist:1}};
const stage={renderer:null,canvas:null,marks:null,scene:null,now:null,parts:null,view:'back',az:0,pol:0,dist:0,frame:null,drawn:0};

/* ---------- the scene ---------- */
export const freeAll=group=>group.traverse(o=>{o.geometry?.dispose();[].concat(o.material||[]).forEach(m=>{m.map?.dispose();m.dispose();});});
function newScene(){
  const scene=new THREE.Scene(),light=new THREE.DirectionalLight(0xffffff,2.1);
  scene.add(new THREE.HemisphereLight(0xffffff,0x55585e,1.25));light.castShadow=true;light.shadow.mapSize.set(2048,2048);light.shadow.normalBias=1.2;light.shadow.bias=-0.0004;
  Object.assign(light.shadow.camera,{left:-170,right:170,top:170,bottom:-170,near:10,far:900});scene.add(light,light.target);
  return{scene,light};
}
// Faces along the track between two places of its section, [n, h] each.
export function stripOf(track,from,to,sides,material,pace=12){
  const xyz=[],tri=[],steps=Math.max(1,Math.round((to-from)/pace));
  sides.forEach(([a,b])=>{
    const first=xyz.length/3;for(let i=0;i<=steps;i++){const s=from+(to-from)*i/steps;xyz.push(...track.at(s,...a),...track.at(s,...b));}
    for(let i=0;i<steps;i++){const k=first+i*2;tri.push(k,k+1,k+2,k+1,k+3,k+2);}
  });
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));geo.setIndex(tri);geo.computeVertexNormals();
  return new THREE.Mesh(geo,material);
}
function trackScene(track){
  const group=new THREE.Group(),{half:w,wall,from,to}=track,out=w+WALL_THICK,flat=(color,more)=>new THREE.MeshStandardMaterial({color,roughness:0.8,metalness:0,side:THREE.DoubleSide,...more});
  const floor=stripOf(track,from,to,[[[-out,0],[out,0]],[[-out,-FLOOR_THICK],[out,-FLOOR_THICK]],[[-out,-FLOOR_THICK],[-out,0]],[[out,0],[out,-FLOOR_THICK]]],flat('#e4e7eb'));floor.receiveShadow=true;floor.castShadow=true;
  const walls=stripOf(track,from,to,[-1,1].flatMap(k=>[[[k*w,0],[k*w,wall]],[[k*w,wall],[k*out,wall]],[[k*out,wall],[k*out,0]]]),flat('#9fb0c4',{transparent:true,opacity:0.34,depthWrite:false}));
  const line=(pts,color,opacity=1)=>{const l=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts.map(p=>new THREE.Vector3(...p))),new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity}));group.add(l);};
  const marks=[],ends=[],rims=[];for(let s=Math.ceil(from/50)*50;s<=to;s+=50)marks.push(track.at(s,-w,0.3),track.at(s,w,0.3));
  track.legs.forEach(g=>ends.push(track.at(g.from,-w,0.4),track.at(g.from,w,0.4)));for(const n of[-w,w])for(let s=from;s<to;s+=12)rims.push(track.at(s,n,wall),track.at(Math.min(to,s+12),n,wall));
  group.add(floor,walls);line(marks,'#b4bcc6');line(ends,CV.axis);line(rims,'#6f7d8d',0.8);
  return group;
}
// The way the middle of the car takes, above the floor by some mm so that it can be seen.
function pathScene(run){
  const pts=run.frames.filter((_,i)=>i%4===0).map(f=>new THREE.Vector3(f.x,f.y,f.z+1));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:CV.warn}));
}
function plainBody({car,outline,axle,flex}){
  const[fx,fy]=car.f,mid=fx*car.o[0]+fy*car.o[1],lines=flex?FLEX_ENDS.map((end,k)=>(flex.base/2-flex.split[end])*(k?-1:1)):[],ahead=(pts,a)=>clipKeep(pts,{n:[-fx,-fy],d:-a-mid}),behind=(pts,a)=>clipKeep(pts,{n:[fx,fy],d:a+mid});
  const rings=flex?[[-1,behind(ahead(outline,lines[1]),lines[0])],[0,ahead(outline,lines[0])],[1,behind(outline,lines[1])]]:[[-1,outline]];
  const bodies=rings.filter(q=>q[1].length>2).map(([sec,ring])=>{const body=new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(ring.map(p=>new THREE.Vector2(...p))),{depth:6,bevelEnabled:false}),new THREE.MeshStandardMaterial({color:CV.chassis3d,roughness:0.75}));body.position.z=axle-3;body.userData.sec=sec;return body;});
  const tires=car.tires.map(q=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(q.d/2,q.d/2,q.w,40),new THREE.MeshStandardMaterial({color:CV.tire3d,roughness:0.75}));m.position.set(q.p[0],q.p[1],q.z);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(car.f[1],-car.f[0],0));return m;});
  return[...bodies,...tires].map(m=>{m.castShadow=m.receiveShadow=true;m.userData.kind='chassis';return m;});
}
// The mesh of a part that is cut, as one mesh for each section that it reaches: [[section, mesh]].
function sliceMesh(mesh,sectionOf){
  const from=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry,pos=from.attributes.position,by=new Map(),v=new THREE.Vector3();mesh.updateMatrix();
  for(let i=0;i<pos.count;i+=3){v.set(0,0,0);for(let k=0;k<3;k++)v.add(new THREE.Vector3().fromBufferAttribute(pos,i+k));v.divideScalar(3).applyMatrix4(mesh.matrix);const s=sectionOf([v.x,v.y]);if(!by.has(s))by.set(s,[]);by.get(s).push(i,i+1,i+2);}
  if(by.size===1)return[[[...by.keys()][0],mesh]];
  return[...by].map(([s,list])=>{
    const geo=new THREE.BufferGeometry();for(const[name,a]of Object.entries(from.attributes)){const to=new Float32Array(list.length*a.itemSize);list.forEach((i,k)=>{for(let c=0;c<a.itemSize;c++)to[k*a.itemSize+c]=a.array[i*a.itemSize+c];});geo.setAttribute(name,new THREE.BufferAttribute(to,a.itemSize));}
    const m=new THREE.Mesh(geo,[].concat(mesh.material)[0].clone());m.position.copy(mesh.position);m.quaternion.copy(mesh.quaternion);m.scale.copy(mesh.scale);m.castShadow=m.receiveShadow=true;m.userData=mesh.userData;return[s,m];
  });
}
// A chassis cut in three: each mesh goes into the group of its section, which moves up and down as a whole.
function intoSections(group,meshes,{flex,sectionOf}){
  const parts=[0,1].map(()=>{const g=new THREE.Group();group.add(g);return g;}),put=(s,m)=>(s<0?group:parts[s]).add(m),{own}=flex.split,out=[];
  const middle=m=>{m.updateMatrix();m.geometry.computeBoundingBox();const c=m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrix);return[c.x,c.y];};
  meshes.forEach(m=>{
    const d=m.userData;if(d.seat){put(FLEX_ENDS.indexOf(d.seat),m);out.push(m);return;}if(d.sec!==undefined){put(d.sec,m);out.push(m);return;}if(d.uid!==undefined){put(FLEX_ENDS.indexOf(flex.seats.get(d.uid)),m);out.push(m);return;}
    if(own.has(d.part)&&!d.tire){put(FLEX_ENDS.indexOf(own.get(d.part)),m);out.push(m);return;}
    if(d.tire||own.size||!d.part){put(sectionOf(middle(m)),m);out.push(m);return;}
    sliceMesh(m,sectionOf).forEach(([s,q])=>{put(s,q);out.push(q);});
  });
  return{parts,meshes:out};
}
// The weights added to the car, as pieces of brass.
const weightMeshes=setup=>setup.weights.map(q=>{const r=Math.cbrt(q.g/8.5e-3/Math.PI),m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,r,28).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:'#c9a14a',roughness:0.35,metalness:0.6}));m.position.set(q.p[0],q.p[1],q.z);m.castShadow=m.receiveShadow=true;m.userData={kind:'weight',sec:q.sec};return m;});
function carScene(setup){
  const{car}=setup,group=new THREE.Group(),meshes=carMeshes(),side=new THREE.Vector3(car.f[1],-car.f[0],0);group.matrixAutoUpdate=false;
  if(!meshes.some(m=>m.userData.tire))meshes.push(...plainBody(setup)); // a chassis of which only the outline is known
  meshes.forEach(m=>{
    if(m.userData.kind==='screw')m.material.color.set('#b9bec6');
    const r=m.userData.kind==='roller'&&car.rollers.find(q=>q.id===m.userData.roller);if(r?.thrust){const k=r.z-m.position.z;m.geometry.translate(0,0,-k).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(side,-r.thrust*D2R)).translate(0,0,k);}
    if(!setup.flex)group.add(m);
  });
  const cut=setup.flex?intoSections(group,meshes,setup):{parts:[],meshes};weightMeshes(setup).forEach(m=>(cut.parts[m.userData.sec]||group).add(m));
  const arrows=car.rollers.map(()=>{const a=new THREE.ArrowHelper(new THREE.Vector3(1,0,0),new THREE.Vector3(),20,CV.remove,7,5);a.traverse(o=>{if(o.material){o.material.depthTest=false;o.renderOrder=5;}});return a;});
  return{group,meshes:cut.meshes,sections:cut.parts,arrows,home:new THREE.Matrix4().makeTranslation(-car.o[0],-car.o[1],-car.ground)};
}
// Shows a run; now: as corner-panel.js keeps it. False when this browser has no 3D.
export function openStage(canvas,marks,now){
  if(!window.THREE)return false;
  if(!stage.renderer){
    try{stage.renderer=new THREE.WebGLRenderer({canvas,antialias:true});}catch(e){console.warn('No WebGL for the cornering simulation',e);return false;}
    Object.assign(stage,{canvas,marks},newScene());stage.renderer.shadowMap.enabled=true;stage.renderer.shadowMap.type=THREE.PCFShadowMap;stage.renderer.outputColorSpace=THREE.SRGBColorSpace;
    stage.camera=new THREE.PerspectiveCamera(STAGE_FOV,1,5,40000);bindStage(canvas);
  }
  if(stage.setup===now.setup&&stage.track===now.track)return true;
  closeStage();stage.setup=now.setup;stage.track=now.track;stage.scene.background=new THREE.Color(CV.glBg);
  const road=trackScene(now.track),car=carScene(now.setup),path=pathScene(now.runs[0]),corners=[];for(let s=now.track.from;s<=now.track.to;s+=60)for(const n of[-now.track.half,now.track.half])corners.push(new THREE.Vector3(...now.track.at(s,n,now.track.wall/2)));
  stage.corners=corners;stage.parts={road,car,path};stage.scene.add(road,car.group,path,...car.arrows);
  return true;
}
// Lets go of what the graphics card holds of the run.
export function closeStage(){
  const{parts}=stage;if(!parts)return;
  [parts.road,parts.car.group,parts.path,...parts.car.arrows].forEach(o=>{stage.scene.remove(o);freeAll(o);});stage.parts=stage.setup=stage.track=stage.frame=null;
}
export function setStageView(view){stage.view=view;Object.assign(stage,STAGE_VIEWS[view]);}

/* ---------- a moment of the run ---------- */
// Where to look at, and from how far, to have all of the corners (points) in view from the direction dir.
export function wholeFrom(corners,dir,aspect){
  const x=new THREE.Vector3(0,0,1).cross(dir).normalize(),y=dir.clone().cross(x),k=Math.tan(STAGE_FOV/2*D2R),ends=v=>{const all=corners.map(p=>p.dot(v));return[Math.min(...all),Math.max(...all)];};
  const mid=v=>{const[a,b]=ends(v);return(a+b)/2;},target=x.clone().multiplyScalar(mid(x)).addScaledVector(y,mid(y)).addScaledVector(dir,mid(dir));
  return{target,dist:1.12*Math.max(...corners.map(p=>{const q=p.clone().sub(target);return q.dot(dir)+Math.max(Math.abs(q.dot(x))/k/aspect,Math.abs(q.dot(y))/k);}))};
}
export function drawStage(frame,w,h){
  const{parts,setup,track,renderer,camera,light}=stage;if(!parts)return;stage.frame=frame;
  const{group,meshes,sections,arrows,home}=parts.car,pose=cornerPose(setup.car,frame),A=pose.turn,lane=track.frame(frame.s,{leg:0}),sims=setup.car.sims.map((s,g)=>({...s,q:frame.q[g]}));
  group.matrix.set(A[0],A[1],A[2],frame.x,A[3],A[4],A[5],frame.y,A[6],A[7],A[8],frame.z,0,0,0,1).multiply(home);group.matrixWorldNeedsUpdate=true;
  sections.forEach((g,k)=>{g.position.z=frame.flex[k];});
  meshes.forEach(m=>{if(m.userData.end!==undefined)poseShaft(m,frame.flex[m.userData.end]);});
  sims.forEach(sim=>meshes.forEach(m=>poseCarried(m,sim)));
  const words=[];
  setup.car.rollers.forEach((r,k)=>{
    const push=frame.push[k],a=arrows[k];a.visible=Math.abs(push)>=0.05;if(!a.visible)return;
    const f=track.frame(frame.s,{leg:0}),c=pose.at(r.sim,r.i,r.p,r.z,r.sec);track.find(...c,frame.s,f,3);
    const d=Math.sign(push),out=new THREE.Vector3(f.Rx,f.Ry,f.Rz).multiplyScalar(d),tip=new THREE.Vector3(...c).addScaledVector(out,r.r),long=clamp(Math.sqrt(Math.abs(push))*11,12,60);
    a.position.copy(tip).addScaledVector(out,long);a.setDirection(out.clone().negate());a.setLength(long,8,6);if(stage.view!=='whole')words.push([fmt(Math.abs(push),1)+' N',tip.clone().addScaledVector(out,long+8)]);
  });
  setup.car.brakes.forEach((b,k)=>{
    const push=frame.brake[k],on=push>=0.05;meshes.forEach(m=>{if(m.userData.brake===b.id)m.material.emissive.set(on?CV.remove:'#000000').multiplyScalar(0.55);});
    if(on&&stage.view!=='whole')words.push([b.name+' '+fmt(push,1)+' N',new THREE.Vector3(...pose.at(b.sim,b.i,b.p,b.z-6,b.sec))]);
  });
  // the camera
  const follow=stage.view!=='whole',az=stage.az+(follow?lane.a:0),dir=new THREE.Vector3(Math.sin(stage.pol)*Math.sin(az),-Math.sin(stage.pol)*Math.cos(az),Math.cos(stage.pol));
  const aspect=w/h,whole=follow?null:wholeFrom(stage.corners,dir,aspect),target=whole?whole.target:new THREE.Vector3(frame.x,frame.y,frame.z+15),dist=whole?whole.dist*stage.dist:stage.dist/Math.min(1,aspect/1.3);
  camera.aspect=aspect;camera.up.set(0,0,1);camera.position.copy(target).addScaledVector(dir,dist);camera.lookAt(target);camera.near=Math.max(5,dist/50);camera.updateProjectionMatrix();
  light.position.set(frame.x+90,frame.y-120,frame.z+320);light.target.position.set(frame.x,frame.y,frame.z);
  const dpr=Math.min(devicePixelRatio||1,2);if(renderer.getPixelRatio()!==dpr)renderer.setPixelRatio(dpr);
  if(stage.w!==w||stage.h!==h){stage.w=w;stage.h=h;renderer.setSize(w,h,false);}
  renderer.render(stage.scene,camera);stage.drawn++;
  // the numbers, on a sheet over it
  const sheet=stage.marks,W=Math.round(w*dpr),H=Math.round(h*dpr),ctx=sheet.getContext('2d');if(sheet.width!==W||sheet.height!==H){sheet.width=W;sheet.height=H;}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.font='600 12px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  const tag=(text,x,y,color)=>{const q=ctx.measureText(text).width+10;ctx.fillStyle=CV.labelBg;ctx.fillRect(x-q/2,y-9,q,18);ctx.fillStyle=color;ctx.fillText(text,x,y+1);},onSheet=p=>{const q=p.project(camera);return q.z<1?[(q.x+1)/2*w,(1-q.y)/2*h]:null;};
  words.forEach(([text,p])=>{const q=onSheet(p);if(q)tag(text,clamp(q[0],30,w-30),clamp(q[1],10,h-10),CV.remove);});
  if(!follow){
    track.legs.forEach(g=>{if(g.part<0||g.side)return;const q=onSheet(new THREE.Vector3(...track.at((g.from+g.to)/2,0,track.wall+12)));if(q)tag(String(g.part+1),...q,CV.plateStroke);});
    const q=onSheet(new THREE.Vector3(frame.x,frame.y,frame.z+40));if(q){ctx.fillStyle=CV.warn;ctx.beginPath();ctx.moveTo(q[0],q[1]);ctx.lineTo(q[0]-7,q[1]-13);ctx.lineTo(q[0]+7,q[1]-13);ctx.fill();}
  }
}

/* ---------- by hand ---------- */
function bindStage(canvas){
  const down=new Map();let gap=0;
  const again=()=>{if(stage.frame)drawStage(stage.frame,stage.w,stage.h);},zoom=k=>{const whole=stage.view==='whole';stage.dist=clamp((stage.dist||1)*k,whole?0.1:120,whole?2:2500);again();};
  canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);down.set(e.pointerId,[e.clientX,e.clientY]);gap=0;});
  canvas.addEventListener('pointermove',e=>{
    const was=down.get(e.pointerId);if(!was)return;down.set(e.pointerId,[e.clientX,e.clientY]);
    if(down.size===1){stage.az-=(e.clientX-was[0])*0.008;stage.pol=clamp(stage.pol-(e.clientY-was[1])*0.008,0.02,1.55);again();return;}
    const[a,b]=[...down.values()],now=Math.hypot(a[0]-b[0],a[1]-b[1]);if(gap)zoom(gap/Math.max(1,now));gap=now;
  });
  ['pointerup','pointercancel'].forEach(n=>canvas.addEventListener(n,e=>{down.delete(e.pointerId);gap=0;}));
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-120,120)*0.0015));},{passive:false});
}

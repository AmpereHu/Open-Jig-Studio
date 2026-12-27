// Open Jig Studio — the picture of the track editor: the pieces in space with all their lanes, the one that is selected,
// where the next piece goes, and the ground below. Shows what track-editor.js gives it and says which piece was tapped.
import { CV } from './app.js';
import { FLOOR_THICK, STAGE_FOV, WALL_THICK, freeAll, stripOf, wholeFrom } from './corner-3d.js';
import { TRACK_COLORS } from './corner-track.js';
import { D2R, clamp } from './state.js';

const TILE=500,LOW_POL=0.02; // mm of the ground; straight down, as good as
export const TRACK_VIEWS={space:{az:-0.6,pol:0.85},top:{az:0,pol:LOW_POL}};
// own: the user has turned, moved or zoomed the view, so a new piece does not change it
const desk={renderer:null,scene:null,group:null,shown:null,az:TRACK_VIEWS.space.az,pol:TRACK_VIEWS.space.pol,dist:1000,target:null,own:false,w:0,h:0,move:0};
const colorOf=q=>q.color?TRACK_COLORS[q.color]:q.kind==='line'?q.rise>0?'#e08278':q.rise<0?'#7fa8e6':'#cdd2d9':{slant:'#e3a67c',sway:'#b9c6d6',lane:'#dcc98a',wave:'#c9bfe0'}[q.kind]||'#cdd2d9';

/* ---------- the scene ---------- */
function deskScene(){
  const scene=new THREE.Scene(),light=new THREE.DirectionalLight(0xffffff,2);light.castShadow=true;light.shadow.mapSize.set(2048,2048);light.shadow.normalBias=2;
  scene.add(new THREE.HemisphereLight(0xffffff,0x666b73,1.35),light,light.target);desk.light=light;return scene;
}
// Flat triangles on the floor of the track: pts are [s, n] each, three for one.
function onFloor(laid,pts,color,h=1.2,see=1){
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts.flatMap(([s,n])=>laid.at(s,n,h)),3));geo.computeVertexNormals();
  const m=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,transparent:see<1,opacity:see,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));m.renderOrder=2;return m;
}
const quad=(s0,s1,n0,n1)=>[[s0,n0],[s1,n0],[s1,n1],[s0,n0],[s1,n1],[s0,n1]];
export const partSpan=(laid,i)=>{const all=laid.legs.filter(g=>g.part===i);return[all[0].from,all.at(-1).to];};
function pieceMesh(track,laid,i,picked,bad){
  const q=track.parts[i],[from,to]=partSpan(laid,i),w=track.width,side=track.lanes*w/2,flat=q.kind==='line'&&!q.rise||q.kind==='lane',pace=flat?to-from:q.kind==='wave'||q.kind==='sway'?15:30,group=new THREE.Group();
  const stuff=(color,more)=>new THREE.MeshStandardMaterial({color,roughness:0.75,metalness:0,side:THREE.DoubleSide,...more}),glow=picked?{emissive:CV.sel,emissiveIntensity:0.45}:bad?{emissive:CV.remove,emissiveIntensity:0.4}:{},out=side+WALL_THICK;
  const floor=stripOf(laid,from,to,[[[-out,0],[out,0]],[[-out,-FLOOR_THICK],[out,-FLOOR_THICK]],[[-out,-FLOOR_THICK],[-out,0]],[[out,0],[out,-FLOOR_THICK]]],stuff(colorOf(q),glow),pace);
  const walls=[];for(let k=0;k<=track.lanes;k++){const n=k*w-side,a=k===0?n-WALL_THICK:n-WALL_THICK/2*(k<track.lanes),b=a+WALL_THICK;walls.push([[a,0],[a,laid.wall]],[[a,laid.wall],[b,laid.wall]],[[b,laid.wall],[b,0]]);}
  const wall=stripOf(laid,from,to,walls,stuff(colorOf(q),{...glow,transparent:true,opacity:0.62}),pace);
  [floor,wall].forEach(m=>{m.castShadow=m.receiveShadow=true;m.userData.part=i;group.add(m);});
  // the joint, and for a lane change the ways that cross
  const edge=[-side,side].map(n=>new THREE.Vector3(...laid.at(to,n,1))),marks=[...edge];
  if(q.kind==='lane')for(let l=0;l<track.lanes;l++)for(let k=0;k<12;k++)for(const o of[k,k+1]){const u=o/12,goal=(l+1)%track.lanes,n=w*(l-(track.lanes-1)/2+(goal-l)*u*u*(3-2*u));marks.push(new THREE.Vector3(...laid.at(from+(to-from)*u,n,2)));}
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(marks),new THREE.LineBasicMaterial({color:'#5b6470'})));
  return group;
}
function groundScene(box){
  const x0=Math.floor(box.min.x/TILE-1)*TILE,x1=Math.ceil(box.max.x/TILE+1)*TILE,y0=Math.floor(box.min.y/TILE-1)*TILE,y1=Math.ceil(box.max.y/TILE+1)*TILE,z=Math.min(0,box.min.z)-FLOOR_THICK-1,group=new THREE.Group();
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(x1-x0,y1-y0),new THREE.ShadowMaterial({opacity:0.28}));floor.position.set((x0+x1)/2,(y0+y1)/2,z);floor.receiveShadow=true;group.add(floor);
  for(const whole of[false,true]){ // a line every half metre, a stronger one every metre
    const pts=[],put=(v,a,b)=>{if((Math.round(v/TILE)%2===0)===whole)pts.push(new THREE.Vector3(...a,z),new THREE.Vector3(...b,z));};
    for(let x=x0;x<=x1;x+=TILE)put(x,[x,y0],[x,y1]);for(let y=y0;y<=y1;y+=TILE)put(y,[x0,y],[x1,y]);
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:whole?CV.glGrid1:CV.glGrid2})));
  }
  return{group,z};
}
/* Shows a track. at: number of the selected part, clash: those that are too close to another. */
export function showTrackStage({track,laid,at,clash}){
  if(desk.group){desk.scene.remove(desk.group);freeAll(desk.group);}
  const group=desk.group=new THREE.Group(),side=track.lanes*track.width/2,corners=[],legs=[];desk.shown={track,laid,at,clash};desk.scene.background=new THREE.Color(CV.glBg);
  track.parts.forEach((q,i)=>group.add(pieceMesh(track,laid,i,i===at,clash.includes(i))));
  for(let s=0;;s=Math.min(laid.length,s+90)){for(const n of[-side,side])corners.push(new THREE.Vector3(...laid.at(s,n,laid.wall/2)));if(s>=laid.length)break;}
  const box=new THREE.Box3().setFromPoints(corners),ground=groundScene(box);group.add(ground.group);
  // what holds up a floor in the air
  laid.legs.forEach(g=>{if(g.part<0)return;for(const n of[-side,side]){const p=laid.at(g.to,n,-FLOOR_THICK);if(p[2]>ground.z+12)legs.push(new THREE.Vector3(...p),new THREE.Vector3(p[0],p[1],ground.z));}});
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(legs),new THREE.LineBasicMaterial({color:'#7c8693'})));
  // the start, in squares, and where the next piece goes
  const dark=[],bright=[];for(let k=0;k<track.lanes*4;k++)for(let r=0;r<2;r++){const a=side*2/(track.lanes*4);((k+r)%2?dark:bright).push(...quad(r*a,(r+1)*a,k*a-side,(k+1)*a-side));}
  group.add(onFloor(laid,dark,'#1d2126'),onFloor(laid,bright,'#ffffff'));
  if(!(laid.ring&&at===track.parts.length-1)){const e=partSpan(laid,at)[1],wide=Math.min(side*0.7,130),last=at===track.parts.length-1,tip=[[e+40,-wide],[e+40+wide*1.1,0],[e+40,wide]];group.add(onFloor(laid,[...quad(e-7,e+7,-side,side),...last?tip:tip.map(([s,n])=>[e+(s-e)*0.5,n*0.5])],CV.sel,last?2:3));}
  desk.scene.add(group);desk.corners=corners;desk.box=box;
  // the light reaches all of it
  const middle=box.getCenter(new THREE.Vector3()),reach=box.getSize(new THREE.Vector3()).length()/2+200,{light}=desk;
  light.position.copy(middle).add(new THREE.Vector3(0.35,-0.45,1).normalize().multiplyScalar(reach*2));light.target.position.copy(middle);Object.assign(light.shadow.camera,{left:-reach,right:reach,top:reach,bottom:-reach,near:10,far:reach*4});light.shadow.camera.updateProjectionMatrix();light.shadow.needsUpdate=true;
  if(!desk.own)frameTrack();else drawDesk();
}
export function closeTrackStage(){cancelAnimationFrame(desk.move);if(desk.group){desk.scene.remove(desk.group);freeAll(desk.group);desk.group=desk.shown=null;}desk.own=false;}

/* ---------- the view ---------- */
const lookFrom=()=>new THREE.Vector3(Math.sin(desk.pol)*Math.sin(desk.az),-Math.sin(desk.pol)*Math.cos(desk.az),Math.cos(desk.pol));
// Goes to where all of the track is in view.
export function frameTrack(view){
  if(!desk.shown||!desk.w)return;if(view)Object.assign(desk,TRACK_VIEWS[view]);desk.own=false;
  const goal=wholeFrom(desk.corners,lookFrom(),desk.w/desk.h),from={target:desk.target?.clone()||goal.target,dist:desk.dist},begin=performance.now(),long=desk.target&&!matchMedia('(prefers-reduced-motion:reduce)').matches?220:0;goal.dist=Math.max(goal.dist,1500);
  cancelAnimationFrame(desk.move);
  const go=now=>{const k=long?clamp((now-begin)/long,0,1):1,e=1-(1-k)**3;desk.target=from.target.clone().lerp(goal.target,e);desk.dist=from.dist+(goal.dist-from.dist)*e;drawDesk();if(k<1)desk.move=requestAnimationFrame(go);};go(begin);
}
export function drawDesk(){
  const{renderer,scene,camera,shown,w,h}=desk;if(!shown||!w||!desk.target)return;
  const dir=lookFrom();camera.aspect=w/h;camera.up.set(0,0,1);camera.position.copy(desk.target).addScaledVector(dir,desk.dist);camera.lookAt(desk.target);camera.near=Math.max(5,desk.dist/60);camera.far=desk.dist*4+20000;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  renderer.render(scene,camera);
  // the numbers of the selected part and of those in the way of each other
  const dpr=renderer.getPixelRatio(),sheet=desk.marks,W=Math.round(w*dpr),H=Math.round(h*dpr),ctx=sheet.getContext('2d'),{laid,at,clash}=shown;if(sheet.width!==W||sheet.height!==H){sheet.width=W;sheet.height=H;}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.font='700 13px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const i of new Set([...clash,at])){
    const[a,b]=partSpan(laid,i),q=new THREE.Vector3(...laid.at((a+b)/2,0,laid.wall+25)).project(camera);if(q.z>=1)continue;
    const x=(q.x+1)/2*w,y=(1-q.y)/2*h,text=String(i+1),r=ctx.measureText(text).width/2+8;ctx.fillStyle=clash.includes(i)?CV.remove:CV.sel;ctx.beginPath();ctx.roundRect(x-r,y-11,r*2,22,11);ctx.fill();ctx.fillStyle='#fff';ctx.fillText(text,x,y+1);
  }
}
export function sizeTrackStage(w,h){
  if(!desk.renderer||!w||!h)return;const dpr=Math.min(devicePixelRatio||1,2);if(desk.renderer.getPixelRatio()!==dpr)desk.renderer.setPixelRatio(dpr);
  if(desk.w!==w||desk.h!==h){desk.w=w;desk.h=h;desk.renderer.setSize(w,h,false);}if(desk.own)drawDesk();else frameTrack();
}
// Gets the canvas ready; false when this browser has no 3D. onPick(number of the part).
export function openTrackStage(canvas,marks,onPick){
  if(!window.THREE)return false;if(desk.renderer)return true;
  try{desk.renderer=new THREE.WebGLRenderer({canvas,antialias:true});}catch(e){console.warn('No WebGL for the track editor',e);return false;}
  Object.assign(desk.renderer,{outputColorSpace:THREE.SRGBColorSpace});desk.renderer.shadowMap.enabled=true;desk.renderer.shadowMap.type=THREE.PCFShadowMap;
  desk.marks=marks;desk.scene=deskScene();desk.camera=new THREE.PerspectiveCamera(STAGE_FOV,1,5,60000);bindDesk(canvas,onPick);return true;
}

/* ---------- by hand ---------- */
function bindDesk(canvas,onPick){
  const down=new Map();let gap=0,moved=0,middle=null;
  const change=()=>{cancelAnimationFrame(desk.move);desk.own=true;drawDesk();},zoom=k=>{desk.dist=clamp(desk.dist*k,250,60000);change();};
  const shift=(dx,dy)=>{
    const dir=lookFrom(),x=new THREE.Vector3(0,0,1).cross(dir).normalize(),y=dir.clone().cross(x),k=2*desk.dist*Math.tan(STAGE_FOV/2*D2R)/desk.h;desk.target.addScaledVector(x,-dx*k).addScaledVector(y,dy*k);
    const{min,max}=desk.box;desk.target.set(clamp(desk.target.x,min.x,max.x),clamp(desk.target.y,min.y,max.y),clamp(desk.target.z,min.z-200,max.z+200));change();
  };
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);down.set(e.pointerId,[e.clientX,e.clientY]);if(down.size===1)moved=0;else moved=99;gap=0;middle=null;});
  canvas.addEventListener('pointermove',e=>{
    const was=down.get(e.pointerId);if(!was||!desk.target)return;const dx=e.clientX-was[0],dy=e.clientY-was[1];moved+=Math.hypot(dx,dy);down.set(e.pointerId,[e.clientX,e.clientY]);if(moved<6)return;
    if(down.size===1){if(e.buttons===2||e.buttons===4||e.shiftKey)shift(dx,dy);else{desk.az-=dx*0.008;desk.pol=clamp(desk.pol-dy*0.008,LOW_POL,1.5);change();}return;}
    const[a,b]=[...down.values()],now=Math.hypot(a[0]-b[0],a[1]-b[1]),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];if(middle)shift(mid[0]-middle[0],mid[1]-middle[1]);if(gap)zoom(gap/Math.max(1,now));gap=now;middle=mid;
  });
  canvas.addEventListener('pointerup',e=>{
    if(!down.has(e.pointerId))return;down.delete(e.pointerId);gap=0;middle=null;if(moved>=6||down.size||e.button!==0||!desk.shown)return;
    const box=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-box.left)/box.width*2-1,1-(e.clientY-box.top)/box.height*2),desk.camera);
    const hit=ray.intersectObject(desk.group,true).find(q=>q.object.userData.part!==undefined);if(hit)onPick(hit.object.userData.part);
  });
  canvas.addEventListener('pointercancel',e=>{down.delete(e.pointerId);gap=0;middle=null;});
  canvas.addEventListener('dblclick',()=>frameTrack());
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-120,120)*0.0015));},{passive:false});
}

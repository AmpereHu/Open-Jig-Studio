// Open Jig Studio — Three.js 3D preview.
import { brakeMeshes, braking } from './brakes3d.js';
import { drawBox3D, hideBox3D, rollerMeshes, rollering } from './rollers3d.js';
import { CV } from './app.js';
import { CARBON_TINT, refresh, resizeCanvas } from './canvas2d.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { chassisHasModel, chassisShown, chassisToWorld } from './chassis.js';
import { tireFacing, tirePlaces } from './chassis-tires.js';
import { endDirs } from './curves.js';
import { holdGap, holdNote, pocketNote, stlThickness, templateNote } from './exporters.js';
import { auxDisplayPts, auxInst, syncLoopPreview } from './guide-lines.js';
import { drawGizmo } from './gizmo.js';
import { cuttingPane3D, cancel3D, drag3D, drop3D, grab3D, hit3D, item3D, markPicked, pickOnOpen, rayAt, syncMove3D, tap3D } from './move3d.js';
import { forgetMeasure, measureHover, measuring } from './measure3d.js';
import { drawOrder, explodeSteps } from './objects.js';
import { isPocket } from './jig-pocket.js';
import { outlinePane3D } from './outline3d.js';
import { stopClear } from './clear3d.js';
import { darkShade, plateFill } from './plate-colors.js';
import { SEAT_COLORS, pieceSeen, seatTint, shaftMeshes, triedUp } from './assembly3d.js';
import { sawnPieces } from './flex-car.js';
import { coilMeshes, forgetMotion, motioning, playMotion } from './motion3d.js';
import { screwMeshes, screwing } from './screws3d.js';
import { renderMotion2D } from './motion2d.js';
import { syncCoilPanes } from './coils.js';
import { springSlotPolys } from './slots.js';
import { glDepth, glSolid } from './stl-solid.js';
import { $, $$, D2R, S, centroid, clamp, fmt, pointInPoly, toast, xform, COMPACT, FRAME_W, FRAME_H } from './state.js';
import { t } from './i18n.js';
import { treeShown } from './tree3d.js';
import { cutHoles } from './geometry.js';
import { tool3D } from './tools3d.js';
import { currentPage, openPage, pageDone } from './pages.js';

/* ---------- Three.js loading ---------- */
/* Three.js is an ES module on a CDN (see the import map in index.html) and the rest of the app
   works without it. It is fetched in the background at start-up; whoever needs it awaits this and
   gets null when it cannot be loaded. A failed load is retried on the next call. */
let threeLoading=null;
export function loadThree(){
  if(!threeLoading)threeLoading=import('three').then(
    m=>(window.THREE=m),
    err=>{console.warn('Three.js failed to load',err);threeLoading=null;return null;});
  return threeLoading;
}
/* For user actions: says so when the download is still running. */
export function needThree(){
  if(!window.THREE)toast(t('view3d.001'));
  return loadThree();
}

/* ---------- 3D ---------- */
 // {renderer,scene,camera,meshes,cam:{az,pol,dist},raf}
/* A jig with its holding structure, from its triangles (js/jig-hold.js): level faces take the first
   material and the others the second, as in an ExtrudeGeometry. */
function holdGeometry(tris){
  const level=tri=>tri[0][2]===tri[1][2]&&tri[1][2]===tri[2][2],flat=tris.filter(level),steep=tris.filter(tri=>!level(tri));
  const pos=new Float32Array(tris.length*9);let k=0;
  [...flat,...steep].forEach(tri=>tri.forEach(p=>{pos[k++]=p[0];pos[k++]=p[1];pos[k++]=p[2];}));
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geo.addGroup(0,flat.length*3,0);geo.addGroup(flat.length*3,steep.length*3,1);
  geo.computeVertexNormals();
  return geo;
}
// color: tints the weave, as on the 2D board.
export function carbonTexture(color=null){
  const c=document.createElement('canvas');c.width=c.height=128;
  const g=c.getContext('2d');
  g.fillStyle='#14161a';g.fillRect(0,0,128,128);
  const cell=16;
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    const horiz=(x+y)%2===0;
    const grad=horiz?g.createLinearGradient(x*cell,y*cell,x*cell,(y+1)*cell)
                     :g.createLinearGradient(x*cell,y*cell,(x+1)*cell,y*cell);
    grad.addColorStop(0,'#0e1013');grad.addColorStop(0.5,'#3a3f47');grad.addColorStop(1,'#0e1013');
    g.fillStyle=grad;g.fillRect(x*cell+0.5,y*cell+0.5,cell-1,cell-1);
  }
  if(color){g.globalAlpha=CARBON_TINT;g.fillStyle=color;g.fillRect(0,0,128,128);}
  const tex=new THREE.CanvasTexture(c);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(0.22,0.22);
  tex.anisotropy=4;
  return tex;
}
// Asks for a new frame: nothing is drawn while nothing changes. Whatever changes the scene calls it.
// shadows: false when no plate or part has moved or changed, as when only the camera turns.
export function draw3D(shadows=true){
  const g=S.gl;if(!g)return;
  g.stale=true;if(shadows)g.renderer.shadowMap.needsUpdate=true;
}
const EDGE_COLOR=0x8b95a1;
// A plate as it is shown now. tex(color): the weave; notes: gets what the holding structure of a jig has.
function plateMesh(inst,order,tex,notes){
  const shape=new THREE.Shape();
  inst.outline.forEach((p,i)=>{if(i===0)shape.moveTo(p[0],p[1]);else shape.lineTo(p[0],p[1]);});
  shape.closePath();
  inst.slots.forEach(s=>{
    const c=centroid(s);if(!pointInPoly(c[0],c[1],inst.outline))return;
    const hole=new THREE.Path();
    s.forEach((p,i)=>{if(i===0)hole.moveTo(p[0],p[1]);else hole.lineTo(p[0],p[1]);});
    hole.closePath();shape.holes.push(hole);
  });
  cutHoles(inst.holes,inst.slots).forEach(h=>{
    if(!pointInPoly(h[0],h[1],inst.outline))return;
    const hole=new THREE.Path();
    hole.absarc(h[0],h[1],h[2],0,Math.PI*2,true);
    shape.holes.push(hole);
  });
  // a jig as exported, with its holding structure; else (or when that fails) the plain solid
  const{depth,jig,plan}=glSolid(inst,S.glShow,stlThickness(inst),holdGap(inst));
  let geo=null;
  if(plan)try{if(plan.error)throw plan.error;geo=holdGeometry(plan.tris);notes.set(inst.uid,plan.pocket?pocketNote(plan):plan.template?templateNote(plan,plan.up):holdNote(plan));}
    catch(err){geo=null;notes.set(inst.uid,t(plan.pocket?'pocket.fail':plan.template?'template.fail':'stlExport.holdFail'));}
  if(!geo)geo=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:20});
  const fill=plateFill(inst);
  const face=jig
    ?new THREE.MeshStandardMaterial({color:new THREE.Color(fill||CV.jig3d),roughness:0.85,metalness:0.0,side:THREE.DoubleSide})
    :new THREE.MeshStandardMaterial({map:tex(fill),roughness:0.42,metalness:0.25,side:THREE.DoubleSide});
  const side=jig
    ?new THREE.MeshStandardMaterial({color:new THREE.Color(fill?darkShade(fill,0.75):CV.jig3dSide),roughness:0.9,metalness:0.0,side:THREE.DoubleSide})
    :new THREE.MeshStandardMaterial({color:fill?darkShade(fill):inst.thick===3?0x3a3d44:0x17181c,roughness:0.55,metalness:0.2,side:THREE.DoubleSide});
  const mesh=new THREE.Mesh(geo,[face,side]);
  mesh.castShadow=true;mesh.receiveShadow=true;
  mesh.position.set(inst.x,inst.y,inst.z);
  mesh.rotation.z=inst.rot*D2R;
  if(inst.flip)mesh.scale.x=-1;
  if(!jig)mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo,30),new THREE.LineBasicMaterial({color:fill?new THREE.Color(fill).lerp(new THREE.Color(0xffffff),0.45):EDGE_COLOR}))); // black plates stand out from each other and from a dark ground
  mesh.userData={baseZ:inst.z,order,kind:'plate',uid:inst.uid};
  return mesh;
}
/* The whole car on the board, for the cornering simulation: chassis and tyres, the cut carbon plates, springs, screws and
   rollers, whatever the 3D view shows of them. The meshes belong to the caller. */
export function carMeshes(){
  const kept=[S.glShow,S.glRollers,S.chassisTires],textures={},tex=color=>textures[color]??=carbonTexture(color),none=()=>0;[S.glShow,S.glRollers,S.chassisTires]=['cut',true,{...S.chassisTires,show:true}];
  try{return[...chassisModels().filter(m=>m.userData.seat!=='off'),...shaftMeshes(),...S.instances.filter(i=>i.visible&&!isPocket(i)).map(i=>plateMesh(i,0,tex,new Map())),...coilMeshes(none),...screwMeshes(none),...rollerMeshes(none),...brakeMeshes(none)];}
  finally{[S.glShow,S.glRollers,S.chassisTires]=kept;}
}
export function build3D(){
  if(!window.THREE)return; // open3D() reports a failed load
  const body=$('#glBody'),cv=$('#gl');
  if(!S.gl){
    const renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false; // see draw3D()
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(CV.glBg);
    scene.fog=new THREE.Fog(new THREE.Color(CV.glBg),420,900);
    const camera=new THREE.PerspectiveCamera(GL_FOV,1,1,2000);
    scene.add(new THREE.HemisphereLight(0xfff4e0,0x2a2c30,0.95));
    const key=new THREE.DirectionalLight(0xffffff,2.0);
    key.position.set(90,-70,170);key.castShadow=true;
    key.shadow.mapSize.set(2048,2048);
    key.shadow.camera.left=-130;key.shadow.camera.right=130;
    key.shadow.camera.top=130;key.shadow.camera.bottom=-130;
    scene.add(key);
    const head=new THREE.DirectionalLight(0xffffff,0);scene.add(head); // from the viewer, see updateCam()
    const fill=new THREE.DirectionalLight(0xe6e0d2,0.55);fill.position.set(-120,90,80);scene.add(fill);
    // ground + grid (XY plane, Z up)
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(900,900),
      new THREE.ShadowMaterial({opacity:0.16}));
    ground.receiveShadow=true;ground.position.z=-0.4;scene.add(ground);
    const grid=new THREE.GridHelper(400,40,new THREE.Color(CV.glGrid1),new THREE.Color(CV.glGrid2));
    grid.rotation.x=Math.PI/2;grid.position.z=-0.35;
    grid.material.transparent=true;grid.material.opacity=0.55;scene.add(grid);
    // regulation frame
    const fx=FRAME_W/2,fy=FRAME_H/2;
    const framePts=[[-fx,-fy],[fx,-fy],[fx,fy],[-fx,fy],[-fx,-fy]]
      .map(p=>new THREE.Vector3(p[0],p[1],0.1));
    const frame=new THREE.Line(new THREE.BufferGeometry().setFromPoints(framePts),
      new THREE.LineDashedMaterial({color:new THREE.Color(CV.remove),dashSize:4,gapSize:3}));
    frame.computeLineDistances();scene.add(frame);
    S.gl={renderer,scene,camera,persp:camera,flat:new THREE.OrthographicCamera(-1,1,1,-1,1,3000),head,ground,grid,frame,meshes:[],group:new THREE.Group(),pick:null,cutting:false,cut:0,looping:false,
        cam:{az:-0.65,pol:0.92,dist:265,view:'iso',target:new THREE.Vector3(0,0,6)},raf:0};
    scene.add(S.gl.group);
    bindGLControls(cv);
  }
  // rebuild plate meshes
  // free GPU resources of the previous build (geometry, materials and their textures)
  S.gl.meshes.forEach(m=>{S.gl.group.remove(m);m.traverse(o=>{o.geometry.dispose();
    [].concat(o.material||[]).forEach(mt=>{if(mt.map)mt.map.dispose();mt.dispose();});});});
  S.gl.meshes=[];
  const textures={},tex=color=>textures[color]??=carbonTexture(color);
  const vis=drawOrder().filter(i=>i.visible&&!(S.glShow==='cut'&&isPocket(i))),models=chassisModels();
  const lift=models.length?1+Math.max(0,...models.filter(m=>m.geometry.index.count).map(m=>m.userData.shift[2])):0; // exploded, every plate leaves the chassis and its rising parts
  const steps=explodeSteps(vis).map(n=>n+(lift||(S.screws.length?1:0))),notes=new Map(); // uid: what the holding structure of a jig has
  [...models,...shaftMeshes()].forEach(m=>{S.gl.group.add(m);S.gl.meshes.push(m);});
  vis.forEach((inst,idx)=>{const mesh=plateMesh(inst,steps[idx],tex,notes);S.gl.group.add(mesh);S.gl.meshes.push(mesh);});
  const stepOf=uid=>steps[vis.findIndex(i=>i.uid===uid)]??0;
  [...coilMeshes(stepOf),...screwMeshes(stepOf),...rollerMeshes(stepOf),...brakeMeshes(stepOf)].forEach(mesh=>{S.gl.group.add(mesh);S.gl.meshes.push(mesh);});
  // auxiliary design lines above the target plate
  const aInst=auxInst();
  if(aInst&&aInst.visible&&S.auxLines.length){
    const z=aInst.z+glDepth(aInst,S.glShow,stlThickness(aInst))+1.2;
    S.auxLines.forEach((line,li)=>{
      const pts=auxDisplayPts(line),[u0,u1]=endDirs(line),a=pts[0],b=pts[pts.length-1];
      const path=[[a[0]-u0[0]*14,a[1]-u0[1]*14],...pts,[b[0]+u1[0]*14,b[1]+u1[1]*14]];
      const mkLine=local=>{
        const all=local.map(p=>xform(aInst,p));
        const geo=new THREE.BufferGeometry().setFromPoints(
          all.map(p=>new THREE.Vector3(p[0],p[1],z)));
        const mesh=new THREE.Line(geo,new THREE.LineBasicMaterial({color:new THREE.Color(CV.remove)}));
        mesh.userData={baseZ:0,order:li+0.6,kind:'auxline',uid:aInst.uid};
        S.gl.group.add(mesh);S.gl.meshes.push(mesh);
      };
      mkLine(path);
      if(line.mirror)mkLine(path.map(p=>[-p[0],p[1]]));
    });
  }
  // pending spring slots as translucent pink prisms above the target plate
  if(aInst&&aInst.visible&&S.springSlots.length){
    const depth=glDepth(aInst,S.glShow,stlThickness(aInst))+0.7;
    const order=steps[vis.indexOf(aInst)]+0.7;
    S.springSlots.forEach(slot=>{
      springSlotPolys(slot).forEach(poly=>{
        const shape=new THREE.Shape();
        poly.forEach((pt,i)=>{if(i===0)shape.moveTo(pt[0],pt[1]);else shape.lineTo(pt[0],pt[1]);});
        shape.closePath();
        const geo=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:16});
        const mat=new THREE.MeshStandardMaterial({color:new THREE.Color(CV.remove),roughness:0.5,metalness:0.05,
          transparent:true,opacity:0.5,side:THREE.DoubleSide});
        const mesh=new THREE.Mesh(geo,mat);
        mesh.position.set(aInst.x,aInst.y,aInst.z-0.35);
        mesh.rotation.z=aInst.rot*D2R;
        if(aInst.flip)mesh.scale.x=-1;
        mesh.userData={baseZ:aInst.z-0.35,order,kind:'spring',uid:aInst.uid};
        S.gl.group.add(mesh);S.gl.meshes.push(mesh);
      });
    });
  }
  S.gl.notes=notes;forgetMeasure();forgetMotion();
  syncGLShow();drawBox3D();syncFloor();applyExplode();resizeGL();updateCam();syncMove3D();draw3D();
}
// The buttons of what the 3D view shows: the cut carbon plates, or the jigs as printed.
function syncGLShow(){
  $$('[data-gl-show]').forEach(b=>{const on=b.dataset.glShow===S.glShow;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
}
// After a change of the design: the 3D view, when it is open, shows it too.
export function sync3D(){if(S.gl&&$('#glOverlay').classList.contains('open'))build3D();}
// The 3D model of the chassis, a mesh for each part shown and one for each tyre, when it was imported
// from STEP or is built in and is switched on. shift: the way a mesh moves in the exploded view, turned
// with the chassis; a tyre moves with the part of its axle. Tyres are not cut.
function chassisModels(){
  if(!chassisHasModel()||!chassisShown())return[];
  const{x,y,z,rot}=S.chassisPos,c=Math.cos(rot*D2R),s=Math.sin(rot*D2R),{parts,axles}=S.chassisPart;
  const material=color=>new THREE.MeshStandardMaterial({color,roughness:0.75,metalness:0.05,
    side:THREE.DoubleSide,shadowSide:THREE.BackSide}); // shadows from the far side: lit faces stay free of stripes
  const place=(geo,materials,[ex,ey,ez],more)=>{
    const mesh=new THREE.Mesh(geo,materials);
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.position.set(x,y,z);mesh.rotation.z=rot*D2R;
    mesh.userData={baseX:x,baseY:y,baseZ:z,order:0,shift:[c*ex-s*ey,s*ex+c*ey,ez],kind:'chassis',...more};
    return mesh;
  };
  // the pieces of a sawn chassis, coloured by the section they go to
  const pieces=sawnPieces(),shown=(pieces||parts.map(part=>({part,mesh:part.mesh}))).filter(q=>!S.chassisHidden.has(q.part.id)).map(({part,mesh,sides,seat})=>{
    const body=new THREE.Color(part.color||CV.chassis3d),off=seat==='off';if(SEAT_COLORS[seat]&&(off||seatTint()))body.lerp(new THREE.Color(SEAT_COLORS[seat]),off?1:0.55);
    const both=[material(body),material(body.clone().lerp(new THREE.Color(0xffffff),0.35))];if(off)both.forEach(m=>{m.transparent=true;m.opacity=0.35;m.depthWrite=false;});
    const made=place(chassisGeometry(mesh),both,part.explode,{part:part.id,...pieces?{piece:part.id+':'+sides,seat}:{}});if(off)made.castShadow=false;return made;
  });
  const rubber=new THREE.Color(CV.tire3d);
  const tires=tirePlaces(axles,S.chassisTires,tireFacing(S.chassisBase.pack,S.chassisPos.rot)).map(w=>{
    const geo=new THREE.CylinderGeometry(w.d/2,w.d/2,w.w,48);
    geo.rotateZ(Math.PI/2);geo.translate(w.x,w.y,w.z);geo.computeBoundingBox(); // along x
    const part=parts.find(p=>p.id===w.part);
    return place(geo,material(rubber),part?part.explode:[0,0,0],{part:w.part,tire:true,at:chassisToWorld([w.x,w.y])});
  });
  return[...shown,...tires];
}
// The faces left by a cut come last, to be drawn lighter.
export function chassisGeometry({xyz,tri,caps}){
  const geo=new THREE.BufferGeometry(),body=[],cut=[];
  geo.setAttribute('position',new THREE.BufferAttribute(Float32Array.from(xyz,v=>v*MESH_UNIT),3));
  if(caps)for(let i=0;i<tri.length;i+=3)(caps[i/3]?cut:body).push(tri[i],tri[i+1],tri[i+2]);
  geo.setIndex(new THREE.BufferAttribute(caps?Uint32Array.from([...body,...cut]):tri,1));
  const rest=tri.length-cut.length;
  geo.addGroup(0,rest,0);if(cut.length)geo.addGroup(rest,cut.length,1);
  geo.computeVertexNormals();geo.computeBoundingBox();
  return geo;
}
// The floor goes down to the lowest point of the chassis and its tyres, as put together.
export function syncFloor(){
  const models=S.gl.meshes.filter(m=>m.userData.kind==='chassis'&&m.geometry.index.count);
  const floor=models.length?Math.min(0,...models.map(m=>m.geometry.boundingBox.min.z+S.chassisPos.z)):0;
  S.gl.ground.position.z=floor-0.4;S.gl.grid.position.z=floor-0.35;S.gl.frame.position.z=floor;
}
export function applyExplode(){
  if(!S.gl)return;
  const v=parseFloat($('#explode').value)||0,looping=outlinePane3D()||measuring()||motioning()||screwing()||rollering()||braking(),whole=looping||cuttingPane3D(); // cuts, outlines, measures and motions are taken with everything put together
  $('#explodeVal').textContent=fmt(v,1)+' mm';hideBox3D(v>0&&!looping);
  S.gl.meshes.forEach(m=>{
    const d=m.userData;
    if(d.kind==='auxline')return;
    if(d.kind==='shaft'||d.seat)m.visible=pieceSeen(m,!whole&&v>0);const up=triedUp(m);if(d.kind==='shaft')return;
    if(d.shift){const k=whole?0:v;m.position.set(d.baseX+d.shift[0]*k,d.baseY+d.shift[1]*k,d.baseZ+d.shift[2]*k+up);return;}
    m.position.z=d.baseZ+d.order*(looping?0:v)+up;});
  markPicked();draw3D();
}
/* ---------- camera ----------
   cam.az turns it about the upright axis (0: from the rear), cam.pol tilts it down from straight above.
   cam.view is the name of the view while it is one of GL_VIEWS. All but iso are square to the model and
   drawn without perspective, so edges that line up fall together; turning such a view by hand brings
   the perspective back. From below the front stays up, so left and right change places. */
const GL_FOV=42,GL_DIST=[60,900],HALF=Math.PI/2;
export const GL_VIEWS={iso:[-0.65,0.92],front:[Math.PI,HALF],back:[0,HALF],left:[-HALF,HALF],right:[HALF,HALF],top:[0,0],bottom:[Math.PI,Math.PI]};
const isSquare=view=>!!view&&view!=='iso';
export function updateCam(){
  if(!S.gl)return;
  const g=S.gl,{view}=g.cam,{az,pol,dist,target}=turningCam(),square=isSquare(view),cam=square?g.flat:g.persp;
  const dir=new THREE.Vector3(Math.sin(pol)*Math.sin(az),-Math.sin(pol)*Math.cos(az),Math.cos(pol));
  if(square){
    const h=dist*Math.tan(GL_FOV/2*D2R),w=h*g.persp.aspect;
    Object.assign(cam,{left:-w,right:w,top:h,bottom:-h});cam.updateProjectionMatrix();
  }
  // without perspective the distance changes nothing: stay clear of the model, and of the fog
  cam.position.copy(target).addScaledVector(dir,square?1000:dist);
  g.scene.fog.near=square?2900:Math.max(420,dist+160);g.scene.fog.far=square?3000:g.scene.fog.near+480;
  cam.up.set(-Math.cos(pol)*Math.sin(az),Math.cos(pol)*Math.cos(az),Math.sin(pol));
  cam.lookAt(target);
  // the lights are above: what faces down or the viewer gets some more, at an angle that does not glare
  const right=new THREE.Vector3(Math.cos(az),Math.sin(az),0);
  g.head.position.copy(dir).addScaledVector(cam.up,0.7).addScaledVector(right,0.5);g.head.intensity=pol>HALF+0.01?1.8:square&&pol>0?0.9:0;
  g.grid.visible=pol<=HALF+0.01; // from below it would cover the model
  if(cam!==g.camera){g.camera=cam;centreView();}
  drawGizmo(right,cam.up,dir);
  const name=view==='iso'?'':t('view3d.'+(view||'free')),label=$('#glViewName');if(label.textContent!==name)label.textContent=name;
  $('#glWhole').hidden=g.cam.dist===g.cam.framed;$('#glPan').classList.toggle('on',!!g.pan);$('#glPan').setAttribute('aria-pressed',String(!!g.pan));
  $$('[data-view]').forEach(b=>{const on=b.dataset.view===view;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);});
  draw3D(false);
}
// The camera turns to a new view instead of jumping there. g.cam already holds where it ends; until
// then cam.turn has the start, and turningCam() is what to draw.
const TURN_MS=220;
function turningCam(){
  const{cam}=S.gl,{turn}=cam;if(!turn)return cam;
  const k=1-(1-clamp((performance.now()-turn.start)/TURN_MS,0,1))**3,mix=(a,b)=>a+(b-a)*k;
  if(k===1)cam.turn=null;
  const half=Math.PI,az=((cam.az-turn.az+half)%(2*half)+2*half)%(2*half)-half; // the short way round
  return{az:turn.az+az*k,pol:mix(turn.pol,cam.pol),dist:mix(turn.dist,cam.dist),target:turn.target.clone().lerp(cam.target,k)};
}
export function endTurn(){if(S.gl.cam.turn){S.gl.cam.turn=null;updateCam();}}
export function orbit(dx,dy){
  const{cam}=S.gl;cam.turn=null;
  cam.framed=null;cam.az-=dx*0.008;cam.pol=clamp(cam.pol-dy*0.008,0,Math.PI);cam.view=null;updateCam();
}
function startTurn(){
  const from=turningCam(),still=matchMedia('(prefers-reduced-motion:reduce)').matches||!$('#glOverlay').classList.contains('open');
  S.gl.cam.turn=still?null:{az:from.az,pol:from.pol,dist:from.dist,target:from.target.clone(),start:performance.now()};
}
// Every view frames what is there.
export function showView(view){
  const g=S.gl,[az,pol]=GL_VIEWS[view];
  startTurn();Object.assign(g.cam,{az,pol,view});centreView(true);
  frameView();
  updateCam();
}
// The whole scene again, from where it is looked at now.
function showWhole(){
  const g=S.gl;if(g.cam.view){showView(g.cam.view);return;}
  centreView(true);startTurn();frameView();updateCam();
}
function frameView(){if(isSquare(S.gl.cam.view))frameSquare();else frameTurned();}
// Distance and centre of a view with perspective: the corners of everything, and of the regulation frame on
// the floor, just fit the room the panels leave. The middle of what is seen moves with the distance, so the
// two are worked out in turns.
function frameTurned(){fitTurned(cornersOfAll());}
// On a phone the regulation frame is left out: there is little room, and the parts are what is looked at.
function cornersOfAll(){
  const g=S.gl,floor=g.frame.position.z,box=new THREE.Box3();
  const parts=g.meshes.flatMap(m=>m.userData.kind==='auxline'||box.setFromObject(m).isEmpty()?[]:cornersOf(box));
  return COMPACT.matches&&parts.length?parts:[...[-1,1].flatMap(x=>[-1,1].map(y=>new THREE.Vector3(x*FRAME_W/2,y*FRAME_H/2,floor))),...parts];
}
const cornersOf=box=>[0,1,2,3,4,5,6,7].map(k=>new THREE.Vector3(box[k&1?'max':'min'].x,box[k&2?'max':'min'].y,box[k&4?'max':'min'].z));
function fitTurned(pts){
  const g=S.gl,{az,pol}=g.cam,body=$('#glBody').getBoundingClientRect(),[right,bottom,top,left]=coveredPart(),margin=COMPACT.matches?16:48;
  const sin=Math.sin(pol),cos=Math.cos(pol),dir=new THREE.Vector3(sin*Math.sin(az),-sin*Math.cos(az),cos),across=new THREE.Vector3(Math.cos(az),Math.sin(az),0),up=new THREE.Vector3(-cos*Math.sin(az),cos*Math.cos(az),sin);
  const lens=2*Math.tan(GL_FOV/2*D2R)/Math.max(1,body.height),half=[Math.max(60,body.width-right-left-margin)/2*lens,Math.max(60,body.height-bottom-top-margin)/2*lens]; // per mm of distance
  const at=new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()),rel=pts.map(()=>[0,0,0]);let dist=0;
  for(let turn=0;turn<6;turn++){
    pts.forEach((p,i)=>{const d=p.clone().sub(at);rel[i]=[d.dot(across),d.dot(up),d.dot(dir)];});
    dist=Math.max(...rel.map(([x,y,z])=>z+Math.max(Math.abs(x)/half[0],Math.abs(y)/half[1])));
    if(turn===5)break;
    const mid=k=>{const seen=rel.map(q=>q[k]/(dist-q[2]));return(Math.min(...seen)+Math.max(...seen))/2*dist;};
    at.addScaledVector(across,mid(0)).addScaledVector(up,mid(1));
  }
  g.cam.target.copy(at);g.cam.dist=g.cam.framed=clamp(dist,...GL_DIST);
}
// Distance and centre of a square view; from above and below the regulation frame is in it too, but on a phone.
function frameSquare(){
  const g=S.gl,{view}=g.cam,box=new THREE.Box3();
  g.meshes.forEach(m=>{if(m.userData.kind!=='auxline')box.expandByObject(m);});
  if(!COMPACT.matches&&(view==='top'||view==='bottom')||box.isEmpty())box.union(new THREE.Box3(new THREE.Vector3(-FRAME_W/2,-FRAME_H/2,0),new THREE.Vector3(FRAME_W/2,FRAME_H/2,1)));
  fitSquare(box);
}
function fitSquare(box){
  const g=S.gl,{view}=g.cam,level=view==='top'||view==='bottom';
  const size=box.getSize(new THREE.Vector3()),body=$('#glBody').getBoundingClientRect(),[right,bottom,top,left]=coveredPart();
  const room=[Math.max(60,body.width-right-left-(COMPACT.matches?32:48)),Math.max(60,body.height-bottom-top-(COMPACT.matches?20:48))];
  const scale=Math.max((view==='left'||view==='right'?size.y:size.x)/room[0],(level?size.y:size.z)/room[1]); // mm per px
  box.getCenter(g.cam.target);
  g.cam.dist=g.cam.framed=clamp(scale*body.height/2/Math.tan(GL_FOV/2*D2R),...GL_DIST);
}
// Two taps on a part, on a phone: it fills the view, from where it is looked at now.
const PART_MIN=30,partBox=e=>{const hit=hit3D(e);return hit?new THREE.Box3().setFromObject(hit.object):null;}; // mm: a screw is shown with what is round it
function showPart(box){
  const{cam}=S.gl,size=box.getSize(new THREE.Vector3());
  box.expandByVector(new THREE.Vector3(...size.toArray().map(v=>Math.max(0,PART_MIN-v)/2)));
  startTurn();if(isSquare(cam.view))fitSquare(box);else fitTurned(cornersOf(box));
  cam.framed=null;updateCam(); // it stays there when a panel opens
}
// Looks at a part of the board, w by h mm round the point at, in the square view that is on.
export function frameSpot(w,h,at){
  const g=S.gl,body=$('#glBody').getBoundingClientRect(),[right,bottom,top,left]=coveredPart(),margin=COMPACT.matches?24:80;
  const scale=Math.max(w/Math.max(60,body.width-right-left-margin),h/Math.max(60,body.height-bottom-top-margin));
  g.cam.target.set(...at);g.cam.dist=clamp(scale*body.height/2/Math.tan(GL_FOV/2*D2R),...GL_DIST);updateCam();
}
export function resizeGL(){
  if(!S.gl)return;
  const r=$('#glBody').getBoundingClientRect();
  S.gl.renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);
  S.gl.persp.aspect=r.width/Math.max(1,r.height);
  S.gl.persp.updateProjectionMatrix();updateCam();centreView();
}
// How much (px) of the right, bottom, top and left side the panels take, as last measured. One that is wider
// than 60% of the view takes the bottom (the tree: the top), else a side; the tools take the side they lie along.
function coveredPart(){return S.gl.covered||measureCover();}
function measureCover(){
  const r=$('#glBody').getBoundingClientRect(),side=[0,0,0,0],level=['top','bottom'].includes(S.gl.cam.view);
  const dock=$('#glDock').getBoundingClientRect(); // a box on an upright phone only: the tools and the panel in one
  if(dock.height)side[1]=r.bottom-dock.top;
  for(const el of[$('#glTree'),$('#glMove'),$('#glMeasure'),$('#glMotion'),$('#glScrew'),$('#glRoller'),$('#glBrake'),$('#glTools')]){
    const p=el.getBoundingClientRect();if(!p.width||!p.height||el.id==='glTree'&&!treeShown()||el.id!=='glTree'&&dock.height)continue;
    if(p.width>r.width*0.6||el.id==='glTools'&&p.width>p.height){
      if(el.id==='glTree')side[2]=p.bottom-r.top;else side[1]=Math.max(side[1],r.bottom-p.top);
    }else if(p.left+p.right>r.left+r.right&&r.height>r.width&&p.height<r.height*0.5&&!level)side[2]=Math.max(side[2],p.bottom-r.top); // an upright tablet: what lies across has more room below the panel, a chassis from above beside it
    else if(p.left+p.right>r.left+r.right)side[0]=Math.max(side[0],r.right-p.left);
    else side[3]=Math.max(side[3],p.right-r.left);
  }
  if(COMPACT.matches&&!dock.height)side[3]=Math.max(side[3],$('#glPan').getBoundingClientRect().right-r.left); // held sideways: the keys beside the tools
  if(COMPACT.matches&&!side[0]&&!side[2])side[2]=$('#glGizmo').getBoundingClientRect().bottom-r.top; // upright: the scene goes below it
  return S.gl.covered=side;
}
// Centres the scene in the rest. A view that was not turned, moved or zoomed since is framed again for it. A pick in the
// scene opens a panel: the scene then stays where the pointer is, unless force is set or it is a phone, whose
// panel takes too much of it.
export function centreView(force=false){
  const g=S.gl,r=$('#glBody').getBoundingClientRect();if(!r.width||!r.height)return; // not laid out: there is nothing to fit
  if(force||COMPACT.matches)measureCover();
  const[right,bottom,top,left]=coveredPart(),room=[r.width,r.height,right,bottom,top,left].join();
  if(room!==g.cam.room){
    g.cam.room=room;
    if(g.cam.dist===g.cam.framed){frameView();updateCam();}
  }
  g.camera.setViewOffset(r.width,r.height,(right-left)/2,(bottom-top)/2,r.width,r.height);draw3D(false);
}
// Picked in the tree: when it is not wholly in sight, the view goes there.
export function revealPicked(){
  const g=S.gl,item=item3D();if(!item)return;
  centreView(true);
  const box=new THREE.Box3();g.meshes.forEach(m=>{if(item.has(m)&&m.userData.kind!=='auxline')box.expandByObject(m);});if(box.isEmpty())return;
  const r=$('#glBody').getBoundingClientRect(),[right,bottom,top,left]=coveredPart();g.camera.updateMatrixWorld();
  const inSight=[0,1,2,3,4,5,6,7].every(k=>{
    const p=new THREE.Vector3(k&1?box.max.x:box.min.x,k&2?box.max.y:box.min.y,k&4?box.max.z:box.min.z).project(g.camera),x=(p.x+1)/2*r.width,y=(1-p.y)/2*r.height;
    return x>=left&&x<=r.width-right&&y>=top&&y<=r.height-bottom;
  });
  if(inSight)return;
  startTurn();box.getCenter(g.cam.target);g.cam.framed=null;updateCam();
}
export function glLoop(){
  if(!$('#glOverlay').classList.contains('open'))return;
  if(S.gl.cam.turn)updateCam();
  playMotion();
  if(S.gl.stale){S.gl.stale=false;S.gl.renderer.render(S.gl.scene,S.gl.camera);}
  S.gl.raf=requestAnimationFrame(glLoop);
}
/* Two fingers move and zoom the view, the right button or Shift moves it. What was under the middle of the
   fingers stays there: from, to are {x, y, d}, that middle (client px) and the distance between them. */
const PAN_REACH=250,WHOLE_TAP={ms:350,px:30,off:24}; // mm from the origin that can be looked at; two taps that belong together, and how far (px) from everything
function moveView(from,to){
  const{cam,camera}=S.gl,r=$('#glBody').getBoundingClientRect(),[right,bottom,top,left]=coveredPart();
  const mid=[r.left+(r.width-right+left)/2,r.top+(r.height-bottom+top)/2],perPx=()=>2*cam.dist*Math.tan(GL_FOV/2*D2R)/Math.max(1,r.height);
  cam.turn=null;
  const before=perPx();if(from.d&&to.d)cam.dist=clamp(cam.dist*from.d/to.d,...GL_DIST);
  const after=perPx(),dx=(from.x-mid[0])*before-(to.x-mid[0])*after,dy=(to.y-mid[1])*after-(from.y-mid[1])*before;
  cam.target.add(new THREE.Vector3(Math.cos(cam.az),Math.sin(cam.az),0).multiplyScalar(dx)).addScaledVector(camera.up,dy).clampScalar(-PAN_REACH,PAN_REACH);
  cam.framed=null;updateCam(); // it stays there when a panel opens
}
// True when the pointer is well away from everything: one that just missed a corner is tried again, with a second tap.
function besideAll(e){
  const{ray}=rayAt(e),box=new THREE.Box3(),off=WHOLE_TAP.off*2*S.gl.cam.dist*Math.tan(GL_FOV/2*D2R)/$('#gl').getBoundingClientRect().height;
  return!S.gl.meshes.some(m=>m.userData.kind!=='auxline'&&!box.setFromObject(m).isEmpty()&&ray.intersectsBox(box.expandByScalar(off)));
}
export function bindGLControls(cv){
  // press: one pointer that has not moved yet, so it can still be a tap; on the picked item it moves that
  // grip: the two fingers as last seen; pan: the button held moves the view; beside: the last tap, when it was on nothing; onto: the same on a part, with its box
  const pts=new Map();let last=null,grip=null,pan=false,press=null,tapped=false,beside=null,onto=null;
  const gripNow=()=>{if(pts.size<2)return null;const[a,b]=pts.values();return{x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,d:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))};};
  cv.addEventListener('pointerdown',e=>{
    cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);last=[e.clientX,e.clientY];
    endTurn();measureHover(null);if(S.drag)cancel3D();
    press=pts.size===1&&e.button===0?{x:e.clientX,y:e.clientY}:null;
    grip=gripNow();pan=e.button===2||e.button===0&&(e.shiftKey||S.gl.pan);
    if(press&&!pan)grab3D(e);
  });
  cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.addEventListener('webglcontextrestored',()=>draw3D());
  cv.addEventListener('pointerleave',()=>measureHover(null));
  cv.addEventListener('pointermove',e=>{
    if(!pts.has(e.pointerId)){measureHover(e);return;}
    pts.set(e.pointerId,[e.clientX,e.clientY]);
    if(pts.size>1){const to=gripNow();moveView(grip,to);grip=to;return;}
    if(!last)return;
    if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)<(e.pointerType==='touch'?8:4))return;
    press=null;
    if(S.drag){drag3D(e);return;}
    if(pan)moveView({x:last[0],y:last[1]},{x:e.clientX,y:e.clientY});else orbit(e.clientX-last[0],e.clientY-last[1]);
    last=[e.clientX,e.clientY];
  });
  const end=e=>{
    pts.delete(e.pointerId);grip=gripNow();last=null;
    tapped=!!press&&e.type==='pointerup';press=null;
    if(S.drag)drop3D();
  };
  // on the click and not before: the panel opens under the finger, which would press a button of it
  // Two taps beside everything show the whole scene. The first may close the panel of a phone, which moves
  // the scene, so what the second is on does not count.
  cv.addEventListener('click',e=>{
    if(!tapped)return;tapped=false; // timeStamp: when it was tapped; a pick builds the scene again, which holds up the second tap
    const now=e.timeStamp,again=tap=>tap&&now-tap.at<WHOLE_TAP.ms&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<WHOLE_TAP.px;
    if(again(onto)){showPart(onto.box);onto=null;return;}
    if(again(beside)){beside=null;S.gl.wholeAt=performance.now();showWhole();return;}
    beside=besideAll(e)?{x:e.clientX,y:e.clientY,at:now}:null;
    const box=COMPACT.matches&&(['select','move'].includes(tool3D())||motioning()&&!S.gl.motion.ask)?partBox(e):null; // with the others two taps are two holes
    onto=box&&{x:e.clientX,y:e.clientY,at:now,box};tap3D(e);
  });
  cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
  cv.addEventListener('wheel',e=>{e.preventDefault();S.gl.cam.dist=clamp(S.gl.cam.dist*(e.deltaY<0?0.92:1.09),...GL_DIST);updateCam();},{passive:false});
}
export async function open3D(){
  const from=currentPage();
  if(!await needThree()){toast(t('view3d.002'));return;}
  if(currentPage()!==from)return; // a phone: the user has gone elsewhere while it was loading
  const model=chassisHasModel()&&chassisShown(),shown=S.instances.filter(i=>i.visible).length;
  if(!shown&&!model)toast(t('view3d.009'));
  else if(COMPACT.matches&&!S.gl)toast(t('move3d.hint'),5000); // the head of a phone has no room for it
  if(!openPage('view3d',show3D))show3D();
}
// Returns how to end it.
function show3D(){
  if(S.gl){S.gl.pick=null;S.gl.props=S.gl.pan=false;S.gl.tool='select';S.gl.openedWith=S.gl.treeItem=null;S.gl.narrowTree=false;}
  $('#glOverlay').classList.add('open');renderMotion2D();syncCoilPanes(); // the fields go to the panel of this view
  build3D();
  pickOnOpen();centreView(true);
  showWhole();endTurn();
  glLoop();
  return hide3D;
}
function hide3D(){
  $('#glOverlay').classList.remove('open');stopClear();
  if(S.gl)cancelAnimationFrame(S.gl.raf);
  syncLoopPreview(); // the 2D page shows its own again
  renderMotion2D();syncCoilPanes();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initView3D(){
  $('#explode').addEventListener('input',applyExplode);
  $('#open3d').onclick=open3D;
  $('#glPan').onclick=()=>{S.gl.pan=!S.gl.pan;updateCam();};
  $('#glWhole').onclick=()=>{showWhole();$('#glPan').focus();};
  $('[data-view=iso]').onclick=()=>{if(S.gl)showView('iso');}; // the others are the balls of the gizmo
  $$('[data-gl-show]').forEach(b=>b.onclick=()=>{
    if(S.glShow===b.dataset.glShow)return;
    S.glShow=b.dataset.glShow;refresh(); // saves it in the draft and rebuilds the open view (sync3D())
  });
  $('[data-close=glOverlay]').onclick=()=>{if(!pageDone('view3d'))hide3D();};
  window.addEventListener('resize',()=>{resizeCanvas();if($('#glOverlay').classList.contains('open')){resizeGL();centreView(true);}});
}

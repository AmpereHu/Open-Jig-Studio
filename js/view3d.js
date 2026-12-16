// Open Jig Studio — Three.js 3D preview.
import { CV } from './app.js';
import { CARBON_TINT, resizeCanvas } from './canvas2d.js';
import { endDirs } from './curves.js';
import { download, stlThickness } from './exporters.js';
import { auxDisplayPts, auxInst } from './guide-lines.js';
import { drawOrder, explodeSteps } from './objects.js';
import { darkShade, plateFill } from './plate-colors.js';
import { springSlotPolys } from './slots.js';
import { $, $$, D2R, S, centroid, clamp, escapeHTML, fmt, pointInPoly, toast, xform, groupLabelKey, FRAME_W, FRAME_H } from './state.js';
import { t } from './i18n.js';
import { cutHoles } from './geometry.js';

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
export function build3D(){
  if(!window.THREE)return; // open3D() reports a failed load
  const body=$('#glBody'),cv=$('#gl');
  if(!S.gl){
    const renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,preserveDrawingBuffer:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(CV.glBg);
    scene.fog=new THREE.Fog(new THREE.Color(CV.glBg),420,900);
    const camera=new THREE.PerspectiveCamera(42,1,1,2000);
    scene.add(new THREE.HemisphereLight(0xfff4e0,0x2a2c30,0.95));
    const key=new THREE.DirectionalLight(0xffffff,2.0);
    key.position.set(90,-70,170);key.castShadow=true;
    key.shadow.mapSize.set(2048,2048);
    key.shadow.camera.left=-130;key.shadow.camera.right=130;
    key.shadow.camera.top=130;key.shadow.camera.bottom=-130;
    scene.add(key);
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
    S.gl={renderer,scene,camera,grid,frame,meshes:[],group:new THREE.Group(),
        cam:{az:-0.65,pol:0.92,dist:265,target:new THREE.Vector3(0,0,6)},raf:0};
    scene.add(S.gl.group);
    bindGLControls(cv);
  }
  // rebuild plate meshes
  // free GPU resources of the previous build (geometry, materials and their textures)
  S.gl.meshes.forEach(m=>{S.gl.group.remove(m);m.geometry.dispose();
    [].concat(m.material||[]).forEach(mt=>{if(mt.map)mt.map.dispose();mt.dispose();});});
  S.gl.meshes=[];
  const textures={},tex=color=>textures[color]??=carbonTexture(color);
  const vis=drawOrder().filter(i=>i.visible),steps=explodeSteps(vis);
  vis.forEach((inst,idx)=>{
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
    const depth=inst.isJig?stlThickness(inst):inst.thick;
    const geo=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:20});
    const fill=plateFill(inst);
    const face=inst.isJig
      ?new THREE.MeshStandardMaterial({color:new THREE.Color(fill||CV.jig3d),roughness:0.85,metalness:0.0,side:THREE.DoubleSide})
      :new THREE.MeshStandardMaterial({map:tex(fill),roughness:0.42,metalness:0.25,side:THREE.DoubleSide});
    const side=inst.isJig
      ?new THREE.MeshStandardMaterial({color:new THREE.Color(fill?darkShade(fill,0.75):CV.jig3dSide),roughness:0.9,metalness:0.0,side:THREE.DoubleSide})
      :new THREE.MeshStandardMaterial({color:fill?darkShade(fill):inst.thick===3?0x3a3d44:0x17181c,roughness:0.55,metalness:0.2,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geo,[face,side]);
    mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.position.set(inst.x,inst.y,inst.z);
    mesh.rotation.z=inst.rot*D2R;
    if(inst.flip)mesh.scale.x=-1;
    mesh.userData={baseZ:inst.z,order:steps[idx],kind:'plate'};
    S.gl.group.add(mesh);S.gl.meshes.push(mesh);
  });
  // auxiliary design lines above the target plate
  const aInst=auxInst();
  if(aInst&&aInst.visible&&S.auxLines.length){
    const z=aInst.z+(aInst.isJig?stlThickness(aInst):aInst.thick)+1.2;
    S.auxLines.forEach((line,li)=>{
      const pts=auxDisplayPts(line),[u0,u1]=endDirs(line),a=pts[0],b=pts[pts.length-1];
      const path=[[a[0]-u0[0]*14,a[1]-u0[1]*14],...pts,[b[0]+u1[0]*14,b[1]+u1[1]*14]];
      const mkLine=local=>{
        const all=local.map(p=>xform(aInst,p));
        const geo=new THREE.BufferGeometry().setFromPoints(
          all.map(p=>new THREE.Vector3(p[0],p[1],z)));
        const mesh=new THREE.Line(geo,new THREE.LineBasicMaterial({color:new THREE.Color(CV.remove)}));
        mesh.userData={baseZ:0,order:li+0.6,kind:'auxline'};
        S.gl.group.add(mesh);S.gl.meshes.push(mesh);
      };
      mkLine(path);
      if(line.mirror)mkLine(path.map(p=>[-p[0],p[1]]));
    });
  }
  // pending spring slots as translucent pink prisms above the target plate
  let springLegend='';
  if(aInst&&aInst.visible&&S.springSlots.length){
    const depth=(aInst.isJig?stlThickness(aInst):aInst.thick)+0.7;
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
        mesh.userData={baseZ:aInst.z-0.35,order,kind:'spring'};
        S.gl.group.add(mesh);S.gl.meshes.push(mesh);
      });
    });
    springLegend='<br><span class="thick-tag spring">'+t('view3d.003')+'</span> '
      +S.springSlots.length+t('view3d.004');
  }
  $('#glLegend').innerHTML=(vis.length
    ?vis.map(i=>i.isJig
        ?'<span class="thick-tag jig">'+t('view3d.005')+'</span> '+escapeHTML(i.jigName||t('canvas.003'))+t('view3d.006')+fmt(stlThickness(i),1)+' mm'+t('punct.close')
        :'<span class="thick-tag'+(i.thick===3?' t3':'')+'">'+i.thick+'mm</span> '+t('canvas.028')+escapeHTML(i.srcId)+t('punct.open')+escapeHTML(t(groupLabelKey(i.group)))+t('punct.comma')+'Z '+fmt(i.z,1)+t('punct.close')).join('<br>')
    :t('view3d.008'))+springLegend;
  applyExplode();resizeGL();updateCam();
}
export function applyExplode(){
  if(!S.gl)return;
  const v=parseFloat($('#explode').value)||0;
  $('#explodeVal').textContent=fmt(v,1)+' mm';
  S.gl.meshes.forEach(m=>{
    if(m.userData.kind==='auxline')return;
    m.position.z=m.userData.baseZ+m.userData.order*v;});
}
export function updateCam(){
  if(!S.gl)return;
  const{az,pol,dist,target}=S.gl.cam;
  S.gl.camera.position.set(
    target.x+dist*Math.sin(pol)*Math.sin(az),
    target.y-dist*Math.sin(pol)*Math.cos(az),
    target.z+dist*Math.cos(pol));
  S.gl.camera.up.set(0,0,1);
  S.gl.camera.lookAt(target);
}
export function resizeGL(){
  if(!S.gl)return;
  const r=$('#glBody').getBoundingClientRect();
  S.gl.renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);
  S.gl.camera.aspect=r.width/Math.max(1,r.height);
  S.gl.camera.updateProjectionMatrix();
}
export function glLoop(){
  if(!$('#glOverlay').classList.contains('open'))return;
  S.gl.renderer.render(S.gl.scene,S.gl.camera);
  S.gl.raf=requestAnimationFrame(glLoop);
}
export function bindGLControls(cv){
  const pts=new Map();let last=null,pinchD=0;
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);last=[e.clientX,e.clientY];});
  cv.addEventListener('pointermove',e=>{
    if(!pts.has(e.pointerId))return;
    pts.set(e.pointerId,[e.clientX,e.clientY]);
    if(pts.size===2){
      const[a,b]=Array.from(pts.values());
      const d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      if(pinchD)S.gl.cam.dist=clamp(S.gl.cam.dist*pinchD/Math.max(d,1),90,700);
      pinchD=d;updateCam();return;
    }
    if(!last)return;
    S.gl.cam.az-=(e.clientX-last[0])*0.008;
    S.gl.cam.pol=clamp(S.gl.cam.pol-(e.clientY-last[1])*0.008,0.08,1.5);
    last=[e.clientX,e.clientY];updateCam();
  });
  const end=e=>{pts.delete(e.pointerId);if(pts.size<2)pinchD=0;last=null;};
  cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
  cv.addEventListener('wheel',e=>{e.preventDefault();S.gl.cam.dist=clamp(S.gl.cam.dist*(e.deltaY<0?0.92:1.09),90,700);updateCam();},{passive:false});
}
export async function open3D(){
  if(!await needThree()){toast(t('view3d.002'));return;}
  if(!S.instances.some(i=>i.visible)){toast(t('view3d.009'));}
  $('#glOverlay').classList.add('open');
  build3D();
  const r=$('#glBody').getBoundingClientRect();
  S.gl.defaultDist=S.instances.filter(i=>i.visible).length<=1
    ?(r.width<r.height?300:185)
    :S.instances.filter(i=>i.visible).length>6
    ?(r.width<r.height?620:440)
    :(r.width<r.height?410:265);
  S.gl.cam.dist=S.gl.defaultDist;updateCam();
  glLoop();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initView3D(){
  $('#explode').addEventListener('input',applyExplode);
  $('#open3d').onclick=open3D;
  $$('[data-view]').forEach(b=>b.onclick=()=>{
    if(!S.gl)return;
    if(b.dataset.view==='iso'){S.gl.cam.az=-0.65;S.gl.cam.pol=0.92;S.gl.cam.dist=S.gl.defaultDist||265;}
    if(b.dataset.view==='top'){S.gl.cam.az=0;S.gl.cam.pol=0.09;S.gl.cam.dist=280;}
    if(b.dataset.view==='side'){S.gl.cam.az=0;S.gl.cam.pol=1.48;S.gl.cam.dist=280;}
    updateCam();
  });
  $('#glPng').onclick=()=>{
    if(!S.gl)return;
    S.gl.renderer.render(S.gl.scene,S.gl.camera);
    S.gl.renderer.domElement.toBlob(bl=>{download('jig-studio-3d.png',bl);toast(t('view3d.010'));});
  };
  $$('[data-close]').forEach(b=>b.onclick=()=>{
    document.getElementById(b.dataset.close).classList.remove('open');
    if(S.gl)cancelAnimationFrame(S.gl.raf);
  });
  window.addEventListener('resize',()=>{resizeCanvas();if($('#glOverlay').classList.contains('open'))resizeGL();});
}

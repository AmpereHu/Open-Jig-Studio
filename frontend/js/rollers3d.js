// Open Jig Studio — the rollers of the test fit and the inspection box in the 3D view, and the roller tool there: it
// sets the height of a roller, by the panel or by dragging it up and down. Neither cuts nor STL have any of it.
import { CV } from './app.js';
import { refresh } from './canvas2d.js';
import { queueDraft } from './draft.js';
import { BOX_HIGH, ROLLER, ROLLER_LIFT, rollerMiddle } from './fit-check.js';
import { ROLLER_COLORS, deleteRoller, rollerInst, rollerWorld, selRoller } from './fit-tools.js';
import { bindRollerSet, drawRollerSet, placeAt, rollerHits, rollerName, rollerSetHTML, sizeNow } from './roller-fit.js';
import { stlThickness } from './exporters.js';
import { t } from './i18n.js';
import { hit3D, rayAt, syncMove3D } from './move3d.js';
import { COMPACT, $, $$, FRAME_H, FRAME_W, S, clamp, fmt, isTypingTarget, pushHistory, restore } from './state.js';
import { glDepth } from './stl-solid.js';
import { setTool3D, tool3D } from './tools3d.js';
import { draw3D, sync3D } from './view3d.js';

export function rollering(){return tool3D()==='roller';}
/* ---------- the rollers ---------- */
// The ring that turns, then the bolt, hub and web: z 0 is the face of the plate, up is away from it.
function rollerParts(r,deep){
  const lift=(r.lift||0)+ROLLER.gap,rim=0.8,ring=new THREE.Shape();ring.absarc(0,0,r.dia/2,0,Math.PI*2);
  const hole=new THREE.Path();hole.absarc(0,0,Math.max(ROLLER.hub+0.2,r.dia/2-rim-1),0,Math.PI*2,true);ring.holes.push(hole);
  const tyre=new THREE.ExtrudeGeometry(ring,{depth:ROLLER.high,bevelEnabled:false,curveSegments:40});tyre.translate(0,0,lift);
  const cylinder=(radius,high,z)=>new THREE.CylinderGeometry(radius,radius,high,32).rotateX(Math.PI/2).translate(0,0,z+high/2);
  return[tyre,cylinder(ROLLER.bolt,deep+lift+ROLLER.high+ROLLER.tip,-deep),cylinder(ROLLER.hub,lift+ROLLER.high+ROLLER.cap,0),cylinder(Math.max(ROLLER.hub,r.dia/2-rim-0.9),ROLLER.high-1.6,lift+0.8)];
}
function meshesOf(r,order){
  const inst=rollerInst(r),at=rollerWorld(r);if(!inst||!inst.visible||!at)return[];
  const deep=glDepth(inst,S.glShow,stlThickness(inst)),under=r.side==='bottom',z=under?inst.z:inst.z+deep,bad=rollerHits(r).length>0;
  return rollerParts(r,deep).map((geo,k)=>{
    if(under)geo.rotateX(Math.PI);
    const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:k?'#c3c8cf':bad?CV.remove:ROLLER_COLORS[r.dia]||'#888888',roughness:k?0.35:0.6,metalness:k?0.6:0.1}));
    mesh.castShadow=true;mesh.position.set(at[0],at[1],z);mesh.userData={kind:'roller',uid:inst.uid,roller:r.id,baseZ:z,order,at};
    return mesh;
  });
}
export function rollerMeshes(orderOf){return S.glRollers?S.rollers.flatMap(r=>meshesOf(r,orderOf(r.uid))):[];}
// While its height is being changed: this roller only. The scene is built again afterwards.
export function redrawRoller(r){
  const g=S.gl;if(!g||!$('#glOverlay').classList.contains('open'))return;
  const old=g.meshes.filter(m=>m.userData.roller===r.id);if(!old.length)return;
  old.forEach(m=>{g.group.remove(m);m.geometry.dispose();m.material.dispose();});g.meshes=g.meshes.filter(m=>!old.includes(m));
  meshesOf(r,old[0].userData.order).forEach(m=>{g.group.add(m);g.meshes.push(m);});paintRollers();
}
function paintRollers(){S.gl.meshes.forEach(m=>{if(m.userData.kind==='roller'&&m.geometry.type!=='ExtrudeGeometry')m.material.color.set(rollering()&&m.userData.roller===S.selectedRollerId?CV.sel:'#c3c8cf');});draw3D();}

/* ---------- the inspection box ---------- */
const BOX_SIDES={left:[0,-1],right:[0,1],back:[1,-1],front:[1,1],bottom:[2,-1],top:[2,1]}; // axis and end
function boxLabel(text,bad){
  const cv=document.createElement('canvas'),c=cv.getContext('2d'),font='600 40px "Noto Sans TC","Noto Sans JP",sans-serif';c.font=font;
  cv.width=Math.ceil(c.measureText(text).width)+40;cv.height=64;c.font=font;c.fillStyle=bad?'#c23b2a':'#4a545f';c.beginPath();c.roundRect(0,0,cv.width,64,14);c.fill();c.fillStyle='#fff';c.textBaseline='middle';c.fillText(text,20,34);
  const map=new THREE.CanvasTexture(cv);map.colorSpace=THREE.SRGBColorSpace;
  const label=new THREE.Sprite(new THREE.SpriteMaterial({map,depthTest:false,transparent:true}));label.scale.set(cv.width/64*5.5,5.5,1);label.renderOrder=3;return label;
}
// Drawn again with every build: red where something sticks out.
export function drawBox3D(){
  const g=S.gl;if(g.box){g.scene.remove(g.box);g.box.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose();});g.box=null;}
  g.frame.visible=!S.glBox;$('#glBoxOn').checked=S.glBox;$('#glRollers').checked=S.glRollers;$('#glRollersField').hidden=!S.rollers.length;
  if(!S.glBox)return;
  const size=sizeNow(),base=size?size.base:0,over=size?size.over:[],box=new THREE.Group(),half=[FRAME_W/2,FRAME_H/2,BOX_HIGH/2],mid=[0,0,base+BOX_HIGH/2],red=new THREE.Color(CV.remove);
  const corner=s=>new THREE.Vector3(...s.map((v,k)=>mid[k]+v*half[k])),sideOf=(k,v)=>Object.keys(BOX_SIDES).find(n=>BOX_SIDES[n][0]===k&&BOX_SIDES[n][1]===v);
  for(let k=0;k<3;k++)for(const a of[-1,1])for(const b of[-1,1]){
    const from=[a,b];from.splice(k,0,-1);const to=from.slice();to[k]=1;const bad=[0,1,2].some(j=>j!==k&&over.includes(sideOf(j,from[j])));
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([corner(from),corner(to)]),new THREE.LineDashedMaterial({color:bad?red:new THREE.Color('#8a96a3'),dashSize:4,gapSize:3}));line.computeLineDistances();box.add(line);
  }
  over.forEach(n=>{
    const[k,v]=BOX_SIDES[n],[i,j]=[0,1,2].filter(q=>q!==k),pts=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{const s=[0,0,0];s[k]=v;s[i]=a;s[j]=b;return corner(s);});
    const geo=new THREE.BufferGeometry().setFromPoints(pts);geo.setIndex([0,1,2,0,2,3]);box.add(new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:red,transparent:true,opacity:0.14,side:THREE.DoubleSide,depthWrite:false})));
  });
  const text=t('fit.boxHigh',{0:size?fmt(size.h,1):'—',1:BOX_HIGH})+(size&&!size.grounded?t('punct.clauseSep')+t('fit.noChassis'):'');
  const label=boxLabel(text,over.length>0);label.position.set(0,FRAME_H/2,base+BOX_HIGH+4);label.visible=!COMPACT.matches||over.length>0; // a phone looks at the parts: the box, and what is written on it, is mostly out of sight
  box.add(label);
  box.userData={over,text};g.box=box;g.scene.add(box);
}
// Pulled apart nothing is where it belongs, so there is no box.
export function hideBox3D(apart){if(S.gl.box)S.gl.box.visible=!apart;}

/* ---------- the tool ---------- */
// True when the tap was for a roller or for the tool.
export function rollerTap(e){
  const hit=hit3D(e),id=hit&&hit.object.userData.kind==='roller'?hit.object.userData.roller:null;
  if(id!==null&&['select','roller'].includes(tool3D())){S.selectedRollerId=id;if(rollering())syncMove3D();else setTool3D('roller');return true;}
  if(!rollering())return false;
  S.selectedRollerId=null;syncMove3D();return true;
}
// Seen from the side or at a slant a roller goes up and down with the pointer, through its plate to the other face.
export function rollerGrab(e){
  if(!rollering()||Math.sin(S.gl.cam.pol)<0.3)return false;
  const hit=hit3D(e);if(!hit||hit.object.userData.kind!=='roller')return false;
  const r=S.rollers.find(o=>o.id===hit.object.userData.roller),{az}=S.gl.cam,plane=new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(Math.sin(az),-Math.cos(az),0),hit.point);
  if(S.selectedRollerId!==r.id){S.selectedRollerId=r.id;syncMove3D();}
  S.drag={type:'roller3d',r,plane,from:hit.point.z,z:rollerMiddle(r,rollerInst(r)),saved:false};return true;
}
export function rollerDrag(e){
  const d=S.drag,p=rayAt(e).ray.intersectPlane(d.plane,new THREE.Vector3());if(!p)return;
  const inst=rollerInst(d.r),z=d.z+p.z-d.from,off=ROLLER.gap+ROLLER.high/2,side=z>=inst.z+inst.thick/2?'top':'bottom',step=S.snapOn?0.5:0.1;
  const lift=clamp(Math.round(Math.round((side==='top'?z-inst.z-inst.thick-off:inst.z-off-z)/step)*step*10)/10,0,ROLLER_LIFT)+0;
  if(side===(d.r.side||'top')&&lift===(d.r.lift||0))return;
  if(!d.saved){pushHistory();d.saved=true;}
  placeAt(d.r,{side,lift});redrawRoller(d.r);const num=$('#glRollerSet [data-rl=num]');if(num){num.value=fmt(lift);$('#glRollerSet [data-rl=range]').value=lift;}
}
export function rollerDrop(undo=false){const{saved}=S.drag;S.drag=null;if(saved){if(undo)restore(S.undoStack.pop());else refresh();}}
export function syncRoller3D(){
  const on=rollering();$('#glRoller').hidden=!on;paintRollers();if(!on){$('#glRollerSet').innerHTML='';return;}
  const r=selRoller();$('#glRollerName').textContent=r?rollerName(r)+' Ø'+r.dia:t('tool3d.roller');$('#glRollerUndo').disabled=$('#undoBtn').disabled;
  $('#glRollerHow').hidden=!!r;$('#glRollerHow').textContent=t(S.rollers.length?'fit.how3D':'fit.none3D');
  $('#glRollerList').innerHTML=S.rollers.map(o=>'<button class="btn'+(o===r?' on':'')+(rollerHits(o).length?' shut':'')+'" data-roller3d="'+o.id+'" aria-pressed="'+(o===r)+'">'+rollerName(o)+' Ø'+o.dia+'</button>').join('');
  drawRollerSet($('#glRollerSet'),r?rollerSetHTML(r):'');$('#glRollerDel').hidden=!r;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initRollers3D(){
  $('#glRollers').onchange=e=>{S.glRollers=e.target.checked;queueDraft();sync3D();};
  $('#glBoxOn').onchange=e=>{S.glBox=e.target.checked;queueDraft();sync3D();};
  $('#glRollerClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
  $('#glRollerUndo').onclick=()=>$('#undoBtn').click();
  $('#glRollerDel').onclick=()=>{const r=selRoller();if(r)deleteRoller(r.id);};
  $('#glRollerList').onclick=e=>{const b=e.target.closest('[data-roller3d]');if(b){S.selectedRollerId=Number(b.dataset.roller3d);syncMove3D();}};
  ['#glRollerSet','#rollerSet'].forEach(id=>bindRollerSet($(id)));
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace'||S.modalOpen||S.drag||isTypingTarget(e.target)||!$('#glOverlay').classList.contains('open')||!rollering()||!selRoller())return;
    e.preventDefault();e.stopImmediatePropagation();deleteRoller(selRoller().id);
  },true);
}

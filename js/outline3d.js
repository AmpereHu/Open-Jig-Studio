// Open Jig Studio — the height of the picked item and the chassis outline pane of the 3D view.
// The pane works on the same guide lines, section height and settings as the Lines pane of the 2D page
// (guide-lines.js): a loop added in one is there in the other. S.gl.looping tells that the pane is
// chosen; it shows for plates while the chassis has a model.
import { CV } from './app.js';
import { SLIDE_Z, refresh } from './canvas2d.js';
import { chassisHasModel, chassisShown, storeChassis } from './chassis.js';
import { cutCorners, cutRange } from './chassis-cut.js';
import { stlThickness } from './exporters.js';
import { clearOn, startClear, stopClear, syncClear3D } from './clear3d.js';
import { addAuxLoop, auxInst, chassisFaces, deleteAuxLine, flipAuxSide, loopHeight, loopPossible, loopRings3D, selAux, setLoopFace, setLoopInset, setLoopZ, syncLoopPreview } from './guide-lines.js';
import { item3D, moveItem3D, setMark, syncMove3D } from './move3d.js';
import { glDepth } from './stl-solid.js';
import { $, $$, S, escapeHTML, fmt, pushHistory, sel, toast } from './state.js';
import { t } from './i18n.js';

// The pane is on screen; sel() can still be null, with a whole object picked.
export function outlinePane3D(){
  const g=S.gl;
  return!!g&&g.looping&&g.pick==='plates'&&chassisHasModel()&&$('#glOverlay').classList.contains('open');
}

/* ---------- height ---------- */
const heightDrag={on:false};
export function syncHeight3D(item){
  const plate=S.gl.pick==='plates'?sel():null,z=item.place().z,range=$('#glZRange');
  $('#glSnapTop').hidden=$('#glSnapBottom').hidden=!(plate&&chassisShown()&&chassisHasModel());
  $('#glSnapRow').hidden=!!plate&&$('#glSnapTop').hidden||S.gl.pick==='plates'&&!plate||outlinePane3D()&&clearOn();
  if(heightDrag.on)return; // the slider leads
  // with a chassis a plate can lie under it, and the chassis itself moves both ways
  range.min=Math.min(chassisHasModel()?-SLIDE_Z:0,Math.floor(z));range.max=Math.max(SLIDE_Z,Math.ceil(z));
  range.step=S.nudgeStep;range.value=z;
}
function slideHeight(v){
  const item=item3D();if(!item)return;
  const by=Math.round((v-item.place().z)*100)/100;if(!by)return;
  if(!heightDrag.on){item.save();heightDrag.on=true;}
  item.move(0,0,by);moveItem3D(item,[0,0,by]);
}
function endSlide(){
  if(!heightDrag.on)return;
  heightDrag.on=false;const item=item3D();if(item)item.done();
}
// Puts the picked plate on the upper face of the chassis, or its top (carbon) against the lower one: the
// ends of the chassis holes under it, or without any the top or the bottom of the model.
function snapHeight(top){
  const inst=sel();if(!inst)return;
  let f=chassisFaces(inst);
  if(!f.count){const[bottom,upper]=cutRange(S.chassisBase.parts,{dir:'z',tilt:0});f={top:upper,bottom,count:0};}
  const z=Math.round((S.chassisPos.z+(top?f.top:f.bottom-inst.thick))*100)/100;
  if(z!==inst.z){pushHistory();inst.z=z;refresh();}
  toast(t(f.count?'move3d.snapHoles':'move3d.snapModel',{0:fmt(z,2),1:f.count}));
}

/* ---------- outline pane ---------- */
const loops=()=>auxInst()?S.auxLines.filter(l=>l.kind==='loop'):[];
function currentLoop(){const line=selAux();return line&&line.kind==='loop'?line:loops().pop()||null;}
// The 2D page edits the selected guide line: select the one shown here first.
function withLoop(act){const line=currentLoop();if(line){S.selectedAuxId=line.id;act(line);}}
export function syncOutline3D(){
  if(!S.gl)return; // the 2D page calls this too, before the 3D view was ever opened
  const open=outlinePane3D(),inst=open?sel():null,clearing=open&&clearOn();
  markOutline(clearing?null:inst);syncClear3D(open?inst:null);
  if(!open)return;
  const possible=!!inst&&loopPossible(inst),h=possible?loopHeight(inst):null,line=inst?currentLoop():null;
  $$('#glLoopFace button').forEach(b=>{const on=b.dataset.face===(clearing?'clear':S.loopFace);b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.disabled=!inst;});
  $('#glLoopHeight').hidden=!h||clearing;$('#glLoopAdd').hidden=clearing;
  if(h){
    const[lo,hi]=cutRange(S.chassisBase.parts,{dir:'z',tilt:0}),range=$('#glLoopZRange'),el=$('#glLoopZ');
    range.min=Math.floor(lo*10)/10;range.max=Math.ceil(hi*10)/10;range.value=h.z;
    if(document.activeElement!==el)el.value=fmt(h.z,2);
  }
  $('#glLoopAdd').disabled=!possible;
  const none=!inst?'move3d.loopPlate':!possible?'guide.loopNone':'',note=$('#glLoopNote');
  note.textContent=none?t(none):h?$('#loopZNote').textContent:'';note.hidden=!note.textContent||clearing&&!!inst;
  note.classList.toggle('bad',!!none);
  $('#glLoopList').innerHTML=(inst?loops():[]).map(l=>'<button class="btn'+(l===line?' on':'')+'" data-gl-loop="'+l.id+'" aria-pressed="'+(l===line)+'">L'
    +(S.auxLines.indexOf(l)+1)+' '+escapeHTML(t(l.removeSign>0?'guide.loopKeepIn':'guide.loopKeepOut'))+'</button>').join('');
  $('#glLoopList').hidden=$('#glLoopEdit').hidden=!line||clearing&&S.clear.step!=='cut';
  if(!line)return;
  const inset=$('#glLoopInset');if(document.activeElement!==inset)inset.value=fmt(line.inset,2);
  // the button of the 2D page decides: it applies everything that waits on the plate
  const apply=$('#glLoopApply'),from=$('#applyDesign'),others=S.auxLines.length-loops().length,why=$('#glLoopWhy');
  apply.textContent=from.textContent;apply.disabled=from.disabled;
  why.textContent=$('#applyNote').textContent||(others?t('move3d.loopOthers',{0:others}):'');
  why.hidden=!why.textContent;why.classList.toggle('bad',from.disabled);
}
// The section plane and the rings a loop can follow, the one it would take as a bar: lines are 1 px wide.
function markOutline(inst){
  const plan=inst&&loopRings3D(inst);
  if(!plan){setMark('loopMark',null);return;}
  const mark=new THREE.Group(),color=new THREE.Color(CV.sel),{x,y,z,rot}=S.chassisPos;
  const level=plan.h?z+plan.h.z:inst.z+glDepth(inst,S.glShow,stlThickness(inst))+0.6;
  if(plan.h){
    const sheet=new THREE.BufferGeometry().setFromPoints(cutCorners(S.chassisBase.parts,{dir:'z',tilt:0,at:plan.h.z}).map(p=>new THREE.Vector3(...p)));
    sheet.setIndex([0,1,2,0,2,3]);
    const plane=new THREE.Mesh(sheet,new THREE.MeshBasicMaterial({color,transparent:true,opacity:0.14,side:THREE.DoubleSide,depthWrite:false}));
    plane.position.set(x,y,z);plane.rotation.z=rot*Math.PI/180;mark.add(plane);
  }
  for(const ring of plan.rings||[]){
    if(ring.length<3)continue;
    const line=ring===plan.pick
      ?new THREE.Mesh(ringBar(ring,level),new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true}))
      :new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring.map(p=>new THREE.Vector3(p[0],p[1],level))),
        new THREE.LineBasicMaterial({color,depthTest:false,transparent:true}));
    line.renderOrder=2;mark.add(line);
  }
  setMark('loopMark',mark);
}
// A square bar 0.7 mm thick along the ring.
export function ringBar(ring,z){
  const pos=[],idx=[],r=0.35;
  ring.forEach((a,i)=>{
    const b=ring[(i+1)%ring.length],dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy);if(!L)return;
    const nx=-dy/L*r,ny=dx/L*r,at=pos.length/3;
    for(const p of[a,b])pos.push(p[0]+nx,p[1]+ny,z-r,p[0]-nx,p[1]-ny,z-r,p[0]-nx,p[1]-ny,z+r,p[0]+nx,p[1]+ny,z+r);
    for(let k=0;k<4;k++){const m=(k+1)%4;idx.push(at+k,at+m,at+4+m,at+k,at+4+m,at+4+k);}
  });
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setIndex(idx);
  return geo;
}
export function showOutlinePane(on){
  S.gl.looping=on;
  if(on&&!S.chassisOn){S.chassisOn=true;storeChassis();refresh();return;} // nothing to follow while it is hidden
  syncLoopPreview();syncMove3D();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initOutline3D(){
  const range=$('#glZRange');
  range.addEventListener('input',()=>slideHeight(parseFloat(range.value)));
  ['change','pointerup','pointercancel'].forEach(type=>range.addEventListener(type,endSlide));
  $('#glSnapTop').onclick=()=>snapHeight(true);
  $('#glSnapBottom').onclick=()=>snapHeight(false);
  $('#glPaneLoop').onclick=()=>showOutlinePane(true);
  $$('#glLoopFace button').forEach(b=>b.onclick=()=>{
    if(b.dataset.face==='clear'){startClear();return;}
    stopClear();setLoopFace(b.dataset.face);
  });
  const stepZ=by=>{const h=loopHeight(sel());if(h)setLoopZ(h.z+by);};
  $('#glLoopZDec').onclick=()=>stepZ(-0.1);
  $('#glLoopZInc').onclick=()=>stepZ(0.1);
  $('#glLoopZ').addEventListener('change',e=>{setLoopZ(parseFloat(e.target.value));const h=loopHeight(sel());if(h)e.target.value=fmt(h.z,2);});
  $('#glLoopZRange').addEventListener('input',e=>setLoopZ(parseFloat(e.target.value)));
  $('#glLoopAdd').onclick=()=>{
    const n=S.auxLines.length;addAuxLoop();
    if(S.auxLines.length!==n)$('#glLoopApply').scrollIntoView({block:'nearest'}); // below the fold of a phone
  };
  $('#glLoopList').onclick=e=>{const b=e.target.closest('[data-gl-loop]');if(b){S.selectedAuxId=Number(b.dataset.glLoop);refresh();}};
  const inset=v=>withLoop(line=>{setLoopInset(v(line));const now=currentLoop();if(now)$('#glLoopInset').value=fmt(now.inset,2);});
  $('#glLoopInset').addEventListener('change',e=>{const v=parseFloat(e.target.value);inset(()=>v);});
  $('#glLoopInsetDec').onclick=()=>inset(line=>line.inset-0.1);
  $('#glLoopInsetInc').onclick=()=>inset(line=>line.inset+0.1);
  $('#glLoopFlip').onclick=()=>withLoop(flipAuxSide);
  $('#glLoopDel').onclick=()=>withLoop(line=>deleteAuxLine(line.id));
  $('#glLoopApply').onclick=()=>$('#applyDesign').click();
}

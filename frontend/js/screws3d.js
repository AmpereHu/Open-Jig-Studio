// Open Jig Studio — the screw tool of the 3D view: a tap on a hole joins the plates whose holes lie over each other
// there, as one body or about an axle. The screws are in S.screws (screws.js); what they do is in linkage.js. They are
// only shown: nothing that is printed or measured has them. The 2D board marks them.
import { CV } from './app.js';
import { W2S, ctx, refresh } from './canvas2d.js';
import { stlThickness } from './exporters.js';
import { queueDraft } from './draft.js';
import { listJoin, t } from './i18n.js';
import { nearHole, pivotHole } from './motion.js';
import { newTurn, linksNow, ownMotion } from './motion-panel.js';
import { facesUnder } from './motion3d.js';
import { hit3D, syncMove3D } from './move3d.js';
import { objectName, plateLabel } from './objects.js';
import { SCREW, SCREW_LONG, SCREW_SIZE, alignedHoles, screwAt, screwCounts, screwLong, screwTip, settledScrews } from './screws.js';
import { $, S, escapeHTML, fmt, isTypingTarget, noteHTML, objectPlates, pushHistory, toast, xform } from './state.js';
import { glDepth } from './stl-solid.js';
import { setTool3D, tool3D } from './tools3d.js';
import { draw3D } from './view3d.js';

const TAP_REACH=3; // mm around a hole that count as it
const STEEL='#c3c8cf',BRASS='#c9a14a'; // fixed, axle
export function screwing(){return tool3D()==='screw';}
export function selScrew(){return S.screws.find(s=>s.id===S.selectedScrewId)||null;}
export function screwTitle(s){return t('screw.no',{0:s.id});}
const longText=v=>v===null?t('screw.none',{0:SCREW_LONG.at(-1)}):v+' mm';
export function screwLenText(s){return longText(screwLong(s,S.instances)?.len??null);}
// Shown or not, without building the scene again; the screw tool shows them either way (paintScrews()).
export function showScrews(on){S.glScrews=on;queueDraft();syncMove3D();}
export function screwOff(s){return!screwAt(s,S.instances);}
// Called in every refresh, after the plates: a screw left with one plate goes, in the same step of undo.
export function settleScrews(){
  if(!S.screws.length)return;
  const{screws,lost}=settledScrews(S.screws,S.instances);S.screws=screws;
  if(lost.length)toast(t('screw.gone',{0:listJoin(lost.map(String))}));
}

/* ---------- use ---------- */
function putScrew(at){
  const holes=alignedHoles(S.instances.filter(i=>i.visible),at);
  const has=S.screws.find(s=>{const p=screwAt(s,S.instances);return p&&Math.hypot(p[0]-at[0],p[1]-at[1])<=SCREW.reach&&s.holes.some(h=>holes.some(o=>o.uid===h.uid));});
  if(has){S.selectedScrewId=has.id;syncMove3D();return;}
  if(holes.length<2){toast(t('screw.alone'));return;}
  if(S.screws.length>=SCREW.max){toast(t('screw.max',{0:SCREW.max}));return;}
  const axle=S.motions.some(m=>{
    const i=m.kind==='turn'&&m.pivot&&S.instances.find(p=>p.uid===m.pivot.uid);if(!i||!pivotHole(i,m.pivot.x,m.pivot.y))return false;
    const p=xform(i,[m.pivot.x,m.pivot.y]);return Math.hypot(p[0]-at[0],p[1]-at[1])<=SCREW.reach;
  });
  pushHistory();const s={id:S.screwSeq++,kind:axle?'axle':'fixed',head:S.screws.at(-1)?.head||'top',holes};
  S.screws.push(s);S.selectedScrewId=s.id;refresh();toast(t('screw.done',{0:s.id,1:holes.length}));
}
function deleteScrew(){const s=selScrew();if(!s)return;pushHistory();S.screws=S.screws.filter(o=>o!==s);S.selectedScrewId=null;refresh();toast(t('screw.deleted',{0:s.id}));}
// True when the tap was for a screw or for the tool.
export function screwTap(e){
  const hit=hit3D(e),id=hit&&hit.object.userData.kind==='screw'?hit.object.userData.screw:null;
  if(id!==null&&['select','screw'].includes(tool3D())){S.selectedScrewId=id;if(screwing())syncMove3D();else setTool3D('screw');return true;}
  if(!screwing())return false;
  for(const{inst,at}of facesUnder(e)){
    const hole=nearHole([inst],at,TAP_REACH);if(!hole)continue;
    putScrew(xform(inst,[hole.x,hole.y]));return true;
  }
  if(selScrew()){S.selectedScrewId=null;syncMove3D();}else toast(t('motion.noHole'));
  return true;
}

/* ---------- in the scene and on the board ---------- */
// The bolt, a shank with its head, and the nut; z 0 is the lower side of the plates. down: the head is below.
function screwGeometries(long,down,tip){
  const{head,nut}=SCREW_SIZE,turn=down?1:-1,shank=long+nut.h+tip; // turn: 1 when the nut is above
  const cylinder=(r,h,z)=>new THREE.CylinderGeometry(r,r,h,28).rotateX(Math.PI/2).translate(0,0,z).toNonIndexed();
  const parts=[cylinder(1,shank,down?shank/2:long-shank/2),cylinder(head.r,head.h,down?-head.h/2:long+head.h/2)],bolt=new THREE.BufferGeometry();
  ['position','normal'].forEach(k=>bolt.setAttribute(k,new THREE.Float32BufferAttribute(parts.flatMap(g=>Array.from(g.attributes[k].array)),3)));parts.forEach(g=>g.dispose());
  const hex=new THREE.Shape(Array.from({length:6},(_,k)=>new THREE.Vector2(nut.r*Math.sin(k*Math.PI/3),nut.r*Math.cos(k*Math.PI/3)))),hole=new THREE.Path();hole.absarc(0,0,1,0,Math.PI*2,true);hex.holes.push(hole);
  return[[bolt,-turn],[new THREE.ExtrudeGeometry(hex,{depth:nut.h,bevelEnabled:false,curveSegments:20}).translate(0,0,down?long:-nut.h),turn]];
}
/* Two meshes for each screw with a plate in view, the bolt and the nut. They go with its uppermost plate, uid; pulled
   apart, each leaves the plates it holds on its own side, half a step away from them. */
export function screwMeshes(orderOf){
  return S.screws.flatMap(s=>{
    const seen=s.holes.map(h=>({h,i:S.instances.find(p=>p.uid===h.uid)})).filter(q=>q.i&&q.i.visible);if(!seen.length)return[];
    const topOf=i=>i.z+glDepth(i,S.glShow,stlThickness(i)),lo=Math.min(...seen.map(q=>q.i.z)),top=seen.reduce((a,b)=>topOf(b.i)>topOf(a.i)?b:a),p=xform(top.i,[top.h.x,top.h.y]),orders=seen.map(q=>orderOf(q.i.uid));
    return screwGeometries(topOf(top.i)-lo,s.head==='bottom',screwTip(s,S.instances)).map(([geo,side])=>{
      const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({roughness:0.35,metalness:0.6}));
      mesh.castShadow=true;mesh.position.set(p[0],p[1],lo);
      mesh.userData={kind:'screw',uid:top.i.uid,screw:s.id,baseZ:lo,order:side>0?Math.max(...orders)+0.5:Math.min(...orders)-0.5,at:p};
      return mesh;
    });
  });
}
// Picked, out of line, an axle or fixed: told by the colour.
function paintScrews(){
  const shown=S.glScrews||screwing();let turned=false;
  S.gl.meshes.forEach(m=>{
    if(m.userData.kind!=='screw')return;if(m.visible!==shown){m.visible=shown;turned=true;}const s=S.screws.find(o=>o.id===m.userData.screw);if(!s)return;
    m.material.color.set(screwing()&&s.id===S.selectedScrewId?CV.sel:screwOff(s)?CV.remove:s.kind==='axle'?BRASS:STEEL);
  });
  draw3D(turned);
}
export function drawScrews(){
  if(!S.screws.length)return;
  ctx.save();ctx.lineWidth=1.6;
  S.screws.forEach(s=>{
    const h=s.holes.find(o=>S.instances.some(i=>i.uid===o.uid&&i.visible)),i=h&&S.instances.find(p=>p.uid===h.uid);if(!i)return;
    const c=W2S(xform(i,[h.x,h.y])),r=Math.max(3.5,SCREW_SIZE.head.r*S.view.scale),d=r*0.5;
    ctx.fillStyle=screwOff(s)?CV.remove:s.kind==='axle'?BRASS:STEEL;ctx.strokeStyle='rgba(0,0,0,.6)';
    ctx.beginPath(); // what is seen from above: the round head or the nut
    if(s.head==='bottom'){for(let k=0;k<6;k++)ctx.lineTo(c[0]+r*1.2*Math.cos(k*Math.PI/3),c[1]+r*1.2*Math.sin(k*Math.PI/3));ctx.closePath();}else ctx.arc(c[0],c[1],r,0,Math.PI*2);
    ctx.fill();ctx.stroke();ctx.beginPath();
    if(s.kind==='axle'||s.head==='bottom')ctx.arc(c[0],c[1],d*0.7,0,Math.PI*2);else{ctx.moveTo(c[0]-d,c[1]);ctx.lineTo(c[0]+d,c[1]);ctx.moveTo(c[0],c[1]-d);ctx.lineTo(c[0],c[1]+d);}
    ctx.stroke();
  });
  ctx.restore();
}

/* ---------- panel ---------- */
// What a plate through the screw turns with: its object, unless that has another plate of the screw.
function turnTarget(s,uid){
  const inst=S.instances.find(i=>i.uid===uid),whole=(inst.objId??null)!==null&&!objectPlates(inst.objId).some(i=>i.uid!==uid&&s.holes.some(h=>h.uid===i.uid));
  return whole?{target:{objId:inst.objId},name:objectName(S.objects.find(o=>o.id===inst.objId))}:{target:{uid},name:plateLabel(inst)};
}
const plateNames=s=>s.holes.map(h=>S.instances.find(i=>i.uid===h.uid)).filter(Boolean).sort((a,b)=>b.z-a.z);
// The motion that turns about the screw, if any: several arms can share one.
function turnsAbout(s){
  const p=screwAt(s,S.instances);if(!p)return[];
  return S.motions.filter(m=>{const i=m.kind==='turn'&&m.pivot&&S.instances.find(q=>q.uid===m.pivot.uid);if(!i)return false;const c=xform(i,[m.pivot.x,m.pivot.y]);return Math.hypot(c[0]-p[0],c[1]-p[1])<=SCREW.reach&&s.holes.some(h=>linksNow().get(m.id).body.includes(h.uid));});
}
// What holds the plates: the lengths there are, and whether the one it has goes through the nut.
function lengthHTML(s){
  const q=screwLong(s,S.instances);if(!q)return'';
  const option=(v,text)=>'<option value="'+v+'"'+(String(s.len??'')===String(v)?' selected':'')+'>'+text+'</option>';
  return'<div class="field"><label for="glScrewLen">'+t('screw.length')+'</label><select id="glScrewLen" data-screw-len>'+option('',t('screw.auto',{0:longText(q.auto)}))
    +SCREW_LONG.map(v=>option(v,v+' mm'+(v<q.need?t('punct.open')+t('screw.short')+t('punct.close'):''))).join('')+'</select></div>'
    +'<p class="note'+(q.len===null||q.tip<0?' bad':' must')+'">'+t(q.len===null?'screw.tooThick':q.tip<0?'screw.tooShort':'screw.fits',{0:fmt(q.stack,1),1:fmt(q.need,1),2:fmt(q.tip,1),3:SCREW_LONG.at(-1)})+'</p>';
}
function screwPaneHTML(s){
  const turns=turnsAbout(s),off=screwOff(s),axle=s.kind==='axle',plates=plateNames(s);
  return'<div class="seg" role="group" aria-label="'+t('screw.kind')+'">'+['fixed','axle'].map(k=>'<button data-screw-kind="'+k+'" class="'+(k===s.kind?'on':'')+'" aria-pressed="'+(k===s.kind)+'">'+t('screw.'+k)+'</button>').join('')+'</div>'
    +noteHTML(t(axle?'screw.axleNote':'screw.fixedNote'))+(off?'<p class="note bad">'+t('screw.off')+'</p>':'')
    +'<b class="coil-head">'+t('screw.plates',{0:plates.length})+'</b><p class="note must">'+plates.map(i=>escapeHTML((i.objId??null)!==null?objectName(S.objects.find(o=>o.id===i.objId))+t('punct.colon')+plateLabel(i):plateLabel(i))+' · Z '+i.z.toFixed(1)).join('<br>')+'</p>'+lengthHTML(s)
    +(axle&&!off?turns.length?'<div class="gl-cuts">'+turns.map(m=>'<button class="btn" data-screw-motion="'+m.id+'">'+escapeHTML(t('screw.turns',{0:m.name}))+'</button>').join('')+'</div>'
      :'<p class="note must">'+t('screw.noTurn')+'</p><div class="gl-cuts">'+plates.map(i=>'<button class="btn" data-screw-turn="'+i.uid+'">'+escapeHTML(turnTarget(s,i.uid).name)+'</button>').join('')+'</div>':'')
    +'<b class="coil-head">'+t('screw.head')+'</b><div class="seg" role="group" aria-label="'+t('screw.head')+'">'+['top','bottom'].map(k=>'<button data-screw-head="'+k+'" class="'+(k===s.head?'on':'')+'" aria-pressed="'+(k===s.head)+'">'+t('screw.'+k)+'</button>').join('')+'</div>'
    +(S.screws.some(o=>o.head!==s.head)?'<button class="btn" data-screw-do="heads">'+t('screw.allHeads')+'</button>':'')
    +'<button class="btn danger" data-screw-do="del">'+t('screw.del')+'</button>';
}
export function syncScrew3D(){
  const on=screwing(),box=$('#glScrewBody');$('#glScrews').checked=S.glScrews;$('#glScrewsField').hidden=!S.screws.length;$('#glScrew').hidden=!on;paintScrews();if(!on){box.innerHTML='';return;}
  const s=selScrew();$('#glScrewName').textContent=s?screwTitle(s)+' '+t('screw.'+s.kind):t('tool3d.screw');$('#glScrewUndo').disabled=$('#undoBtn').disabled;
  box.innerHTML='<p class="note must">'+t('screw.how')+'</p>'+(S.screws.length?'<div class="gl-cuts">'+S.screws.map(o=>'<button class="btn'+(o===s?' on':'')+(screwOff(o)?' shut':'')+'" data-screw="'+o.id+'" aria-pressed="'+(o===s)+'">'+o.id+' '+t('screw.'+o.kind)+'</button>').join('')+'</div>':'')
    +(s?screwPaneHTML(s):S.screws.length?noteHTML(t('screw.count',{0:listJoin(screwCounts(S.screws,S.instances).map(([v,n])=>longText(v)+' × '+n))})):'');
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initScrews3D(){
  $('#glScrewClose').onclick=()=>{setTool3D('select');$('[data-gl-tool=select]').focus();};
  $('#glScrewUndo').onclick=()=>$('#undoBtn').click();
  $('#glScrews').onchange=e=>showScrews(e.target.checked);
  $('#glScrewBody').addEventListener('change',e=>{
    const s=selScrew();if(!s||!e.target.matches('[data-screw-len]'))return;
    pushHistory();if(e.target.value)s.len=Number(e.target.value);else delete s.len;refresh();
  });
  $('#glScrewBody').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;const s=selScrew(),{screw,screwKind,screwHead,screwTurn,screwMotion,screwDo}=b.dataset;
    if(screw){S.selectedScrewId=Number(screw);syncMove3D();}
    else if(screwKind&&screwKind!==s.kind){pushHistory();s.kind=screwKind;refresh();}
    else if(screwHead){if(screwHead!==s.head){pushHistory();s.head=screwHead;refresh();}}
    else if(screwDo==='heads'){pushHistory();S.screws.forEach(o=>{o.head=s.head;});refresh();}
    else if(screwMotion){S.selectedMotionId=Number(screwMotion);setTool3D('motion');}
    else if(screwTurn){
      const uid=Number(screwTurn),h=s.holes.find(o=>o.uid===uid),{target,name}=turnTarget(s,uid);
      const has=ownMotion(target);if(newTurn(target,name,{uid,x:h.x,y:h.y},has))setTool3D('motion');
    }
    else if(screwDo)deleteScrew();
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace'||S.modalOpen||S.drag||isTypingTarget(e.target)||!$('#glOverlay').classList.contains('open')||!screwing()||!selScrew())return;
    e.preventDefault();e.stopImmediatePropagation();deleteScrew();
  },true);
}

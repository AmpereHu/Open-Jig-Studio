// Open Jig Studio — making a pocket jig, in the subtract tool of the 3D view: a printed copy of the plate that follows
// the chassis in steps. The CAD backend works the steps out (cad-client.js); the result is shown first and becomes a
// plate of its own, or takes the place of the pocket the jig has (inst.pocket, js/jig-pocket.js).
// S.pocket: {uid, fresh: made from a plate that is no pocket jig, from: the pocket the settings belong to, p: the
// settings (inst.pocket.params), res: {key, pieces, through, full} worked out, pick, asking, busy}. Not saved.
import { CV } from './app.js';
import { cadPocket, setUploadAgreed, uploadAgreed } from './cad-client.js';
import { refresh } from './canvas2d.js';
import { CLEAR, pocketDepth } from './chassis-clear.js';
import { chassisKey, chassisName, chassisStepBytes, chassisToWorld, chassisTrims, packText, renderChassisUI, worldToChassis } from './chassis.js';
import { cadHere, chassisDrillsHere, chassisOver, clearOn, clearPlate, diffPlace, drillSpots, pocketStale, syncClear3D } from './clear3d.js';
import { diffSource } from './diff.js';
import { cloneJSON, polygonIntersectionLoops } from './geometry.js';
import { POCKET, isPocket, pocketHere, pocketPlan, pocketThick } from './jig-pocket.js';
import { templateFace } from './jig-template.js';
import { setMark } from './move3d.js';
import { insertPlate, removePlates } from './objects.js';
import { DRILL_PITCH, bakeInto } from './slots.js';
import { $, $$, S, clamp, escapeHTML, fmt, invXform, pointInPoly, polyArea, pushHistory, sel, selectPlate, toast, worldOutline, xform } from './state.js';
import { t } from './i18n.js';

const pocketRun={job:null}; // {stop, key}: the request under way
const pocketTenth=v=>Math.round(v*10)/10;
export function pocketPane3D(){const inst=sel(),w=S.pocket;return!!inst&&clearOn()&&(isPocket(inst)||!!w&&w.fresh&&w.uid===inst.uid);}
const plateRing=inst=>worldOutline(clearPlate(inst)).map(worldToChassis);
const pocketParts=p=>S.chassisBase.parts.filter(q=>!p.skip.includes(q.id));
const pocketLevel=(inst,p)=>inst.z+(p.side==='under'?inst.thick:0)-S.chassisPos.z; // the face at the chassis
const pocketDeep=(inst,p)=>pocketDepth(pocketParts(p),chassisTrims(),plateRing(inst),pocketLevel(inst,p),p.side==='under');
const suggested=(inst,p)=>clamp(Math.ceil((pocketDeep(inst,p)+p.gap+POCKET.floor)*10-1e-6)/10,...POCKET.thick);
const pocketKey=(inst,p)=>{const{outline}=clearPlate(inst);return JSON.stringify([p,outline.length,polyArea(outline),diffPlace(inst)]);};
const pocketFrom=inst=>JSON.stringify([inst.uid,inst.pocket&&[inst.pocket.params,inst.pocket.place]]);

/* ---------- settings ---------- */
export function openPocket(inst){
  const c=S.clear,p={chassis:chassisKey(),name:chassisName(),over:chassisOver(),side:c.side,box:null,gap:Math.max(c.gap,POCKET.gap[1]),min:c.min,skip:[...c.skip],layer:POCKET.layers[0],thick:0};
  p.thick=suggested(inst,p);
  S.pocket={uid:inst.uid,fresh:true,from:null,p,res:null,pick:0,asking:false,busy:''};
  syncClear3D(inst);$('#glPocketGo').focus();
}
// The settings of the jig picked, turned with the chassis when that was turned over since.
function takePocket(inst){
  const w=S.pocket,from=pocketFrom(inst);
  if(w&&w.uid===inst.uid&&(w.fresh||w.from===from))return;
  stopPocket();
  const p=cloneJSON(inst.pocket.params);
  if(p.chassis===chassisKey()&&p.over!==chassisOver()){p.over=!p.over;if(p.box)Object.assign(p.box,{x0:-p.box.x1,x1:-p.box.x0});}
  S.pocket={uid:inst.uid,fresh:false,from,p,res:null,pick:0,asking:false,busy:''};
}
export function stopPocket(){
  if(pocketRun.job)pocketRun.job.stop.abort();
  pocketRun.job=null;S.pocket=null;
}
const pocketHereToo=()=>S.pocket.p.chassis===chassisKey();

/* ---------- working it out ---------- */
async function workPocket(){
  const inst=sel(),w=S.pocket,base=S.chassisBase,{p}=w,again=()=>syncClear3D(sel());
  if(pocketRun.job){pocketRun.job.stop.abort();pocketRun.job=null;w.busy='';again();return;}
  if(!base.pack){
    if(!base.cad||!base.cad.sha256){toast(t('cad.needFile'),6000);return;}
    if(!uploadAgreed()){w.asking=true;again();$('#glPocketYes').focus();return;}
  }
  const under=p.side==='under',level=pocketLevel(inst,p),outline=plateRing(inst),job=pocketRun.job={stop:new AbortController(),key:pocketKey(inst,p)};
  Object.assign(w,{asking:false,res:null,pick:0,busy:t('cad.working')});again();
  let got=null,said='';
  try{
    got=await cadPocket(base,chassisTrims(),{outline,z0:under?level-p.thick:level,z1:under?level:level+p.thick,box:p.box,gap:p.gap,min:p.min,layer:p.layer,path:under?'below':'above',parts:pocketParts(p).map(q=>q.id)},{bytes:chassisStepBytes(),signal:job.stop.signal});
    if(!got.pieces.length)said=t('pocket.empty');
  }catch(e){if(!e.key)e.code!=='aborted'&&console.warn('pocket failed',e);said=t(e.key||'pocket.failed');}
  if(pocketRun.job!==job)return; // cancelled, or overtaken
  pocketRun.job=null;w.busy='';
  if(got&&got.pieces.length){
    const b=p.box,area=b?polygonIntersectionLoops(outline,[[b.x0,b.y0],[b.x1,b.y0],[b.x1,b.y1],[b.x0,b.y1]]).reduce((s,l)=>s+Math.abs(polyArea(l)),0):Math.abs(polyArea(outline));
    w.res={...got,key:job.key,full:area*p.thick};
  }
  again();if(said)toast(said,6000);
}
// The new screw holes of the chassis that lie in the piece, as drill items: guides in the jig.
function pocketMarks(inst,piece){
  const bed=piece.layers[0].loops,inside=q=>bed.filter(l=>pointInPoly(...q,l)).length%2===1;
  return chassisDrillsHere().flatMap(d=>drillSpots(d).filter(inside).map(q=>({d,at:invXform(inst,chassisToWorld(q)).map(v=>Math.round(v*1000)/1000)})))
    .map(({d,at:[x,y]},i)=>({id:i+1,type:'drill',x,y,dia:Math.max(d.d,2),mirror:false,cols:1,rows:1,px:DRILL_PITCH[0],py:DRILL_PITCH[1],drill:d.id,chassis:d.d}));
}
function applyPocket(){
  const inst=sel(),w=S.pocket,{p,res}=w,under=p.side==='under';
  w.busy=t('pocket.building');syncClear3D(inst);
  setTimeout(()=>{ // after the next paint: the mesh takes up to a few seconds
    w.busy='';
    if(S.pocket!==w||sel()!==inst||res!==w.res||pocketKey(inst,p)!==res.key){syncClear3D(sel());return;}
    const piece=res.pieces[w.pick],made={...cloneJSON(inst),pocket:{layers:pocketHere(piece.layers,q=>invXform(inst,chassisToWorld(q)),under,inst.flip),face:templateFace(under,inst.flip),params:cloneJSON(p),place:''}};
    let left=0;
    if(w.fresh){
      Object.assign(made,diffSource(clearPlate(inst)),{objId:null,diff:null,template:null,isJig:true,visible:true,jigName:t('pocket.name',{0:inst.srcId})});
      left=bakeInto(made,{springs:[],cutouts:[],marks:pocketMarks(inst,piece)}).left.marks.length;
    }
    made.pocket.place=diffPlace(made);
    try{pocketPlan(made,true);}catch(err){console.warn('pocket jig failed',err);toast(t('pocket.fail'),6000);syncClear3D(inst);return;}
    pushHistory();
    if(w.fresh){made.uid=S.uidSeq++;inst.visible=false;insertPlate(made);selectPlate(made.uid);}else inst.pocket=made.pocket;
    stopPocket();refresh();
    toast([t(w.fresh?'pocket.added':'pocket.applied'),left&&t('pocket.left',{0:left})].filter(Boolean).join(t('punct.clauseSep')),6000);
  },30);
}
// Where the jig lay when its pocket was worked out: the first numbers of diffPlace().
function pocketHome(inst){
  const[x,y,turn,flip,z]=JSON.parse(inst.pocket.place),at=chassisToWorld([x,y]),mm=v=>Math.round(v*1000)/1000;
  return{x:mm(at[0]),y:mm(at[1]),rot:(((turn+S.chassisPos.rot)%360)+360)%360,flip,z:mm(z+S.chassisPos.z)};
}
const atHome=inst=>{const h=pocketHome(inst);return Math.hypot(h.x-inst.x,h.y-inst.y)<0.011&&Math.abs(h.z-inst.z)<0.011&&h.flip===!!inst.flip&&Math.abs(((h.rot-inst.rot+540)%360)-180)<0.011;};

/* ---------- panel ---------- */
// Called by syncClear3D(). True when the pane is the one of a pocket.
export function syncPocket3D(inst){
  const open=!!inst&&pocketPane3D();$('#glPocket').hidden=!open;
  if(!open){if(S.pocket)stopPocket();markPocket(null);return false;}
  if(isPocket(inst))takePocket(inst);
  const w=S.pocket,{p}=w,here=pocketHereToo(),key=here&&pocketKey(inst,p),set=(q,v)=>{const el=$(q);if(document.activeElement!==el||el.value==='')el.value=v;};
  if(pocketRun.job&&pocketRun.job.key!==key){pocketRun.job.stop.abort();pocketRun.job=null;w.busy='';toast(t('cad.changed'),6000);}
  if(w.res&&w.res.key!==key)w.res=null;
  const busy=!!w.busy,{res}=w,piece=res&&res.pieces[w.pick],show=(q,on)=>{$(q).hidden=!on;};
  show('#glPocketIntro',w.fresh);show('#glPocketParts',here&&S.chassisBase.parts.length>1);
  const html=here?S.chassisBase.parts.map(q=>'<label class="check-row"><input type="checkbox" data-pocket-part="'+escapeHTML(q.id)+'"'+(p.skip.includes(q.id)?'':' checked')+'> <span>'+escapeHTML(packText(q.name)||q.id)+'</span></label>').join(''):'';
  if($('#glPocketPartList').innerHTML!==html&&!$('#glPocketPartList').contains(document.activeElement))$('#glPocketPartList').innerHTML=html;
  set('#glPocketThick',fmt(p.thick,1));set('#glPocketGap',fmt(p.gap,1));set('#glPocketMin',fmt(p.min,1));
  $('#glPocketLayer').innerHTML=[...new Set([...POCKET.layers,p.layer])].sort().map(v=>'<option value="'+v+'"'+(v===p.layer?' selected':'')+'>'+v+'</option>').join('');
  $('#glPocketFrame').checked=!!p.box;show('#glPocketFrameRow',w.fresh||!!p.box);
  $$('#glPocket input,#glPocket select,#glPocketAuto').forEach(el=>{el.disabled=!here||busy;});
  const deep=here?pocketDeep(inst,p):0,none=here&&!pocketParts(p).length;
  $('#glPocketDepth').textContent=!here?'':deep>CLEAR.skin?t('pocket.depth',{0:fmt(deep,1),1:fmt(Math.max(0,p.thick-deep-p.gap),1)}):t('pocket.none');
  show('#glPocketAsk',w.asking);show('#glPocketBusy',busy);$('#glPocketBusy').textContent=w.busy;
  $('#glPocketPieces').innerHTML=res?res.pieces.map((q,i)=>'<button class="btn'+(i===w.pick?' on':'')+'" data-pocket-piece="'+i+'" aria-pressed="'+(i===w.pick)+'">'+(i+1)+t('punct.sep')+fmt(q.volume/1000,1)+' cm³</button>').join(''):'';
  show('#glPocketPieces',!!res&&res.pieces.length>1);
  const share=piece?piece.volume/res.full:1;
  $('#glPocketInfo').textContent=piece?t('pocket.kept',{0:fmt(share*100,0),1:fmt(res.through,0)}):'';show('#glPocketInfo',!!piece);
  const stale=isPocket(inst)&&pocketStale(inst),warn=[!here&&t('pocket.other',{0:p.name||p.chassis}),none&&t('diff.noParts'),stale&&t('pocket.stale'),share<POCKET.little&&t('pocket.little',{0:POCKET.little*100})].filter(Boolean).join(t('punct.clauseSep'));
  $('#glPocketWarn').textContent=warn;show('#glPocketWarn',!!warn);
  $('#glPocketGo').textContent=t(pocketRun.job?'cad.cancel':'pocket.work');$('#glPocketGo').disabled=!here||none||w.asking||!cadHere()||busy&&!pocketRun.job;
  $('#glPocketGo').classList.toggle('primary',!piece);show('#glPocketApply',!!piece);
  $('#glPocketApply').textContent=t(w.fresh?'pocket.add':'pocket.apply');$('#glPocketApply').disabled=busy;
  show('#glPocketHome',stale&&!atHome(inst));show('#glPocketBack',w.fresh);show('#glPocketDrop',!w.fresh);
  $('#glPocketBack').disabled=$('#glPocketDrop').disabled=busy&&!pocketRun.job;
  markPocket(piece?piece.layers.map(l=>({at:p.side==='under'?l.z1:l.z0,loops:l.loops})):isPocket(inst)?pocketSteps(inst):null);return true;
}
// The steps of the pocket the jig has, where it lies now: {at: height, loops}, chassis mm.
function pocketSteps(inst){
  const{layers,face}=inst.pocket,top=pocketThick(inst),up=(face===1)===!inst.flip,z=inst.z-S.chassisPos.z,at=p=>worldToChassis(xform(inst,p));
  return layers.map(l=>({at:up?z+inst.thick-top+l.z1:z+top-l.z1,loops:l.loops.map(o=>o.map(at))}));
}
// Steps as lines at their heights.
function markPocket(steps){
  if(!S.gl||!steps&&!S.gl.pocketMark)return;
  if(!steps){setMark('pocketMark',null);return;}
  const xyz=[],{x,y,z,rot}=S.chassisPos;
  steps.forEach(({at,loops})=>loops.forEach(o=>o.forEach((a,i)=>{const b=o[(i+1)%o.length];xyz.push(a[0],a[1],at,b[0],b[1],at);})));
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  const mark=new THREE.Group(),lines=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:new THREE.Color(CV.sel),depthTest:false,transparent:true}));
  lines.renderOrder=4;mark.add(lines);mark.position.set(x,y,z);mark.rotation.z=rot*Math.PI/180;setMark('pocketMark',mark);
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initPocket3D(){
  const again=()=>syncClear3D(sel()),num=(id,key,lo,hi)=>$(id).addEventListener('change',e=>{
    const v=parseFloat(e.target.value);if(Number.isFinite(v))S.pocket.p[key]=pocketTenth(clamp(v,lo,hi));
    e.target.value=fmt(S.pocket.p[key],1);again();
  });
  num('#glPocketThick','thick',...POCKET.thick);num('#glPocketGap','gap',POCKET.gap[1],POCKET.gap[2]);num('#glPocketMin','min',CLEAR.width[1],CLEAR.width[2]);
  $('#glPocketLayer').onchange=e=>{S.pocket.p.layer=Number(e.target.value);again();};
  $('#glPocketAuto').onclick=()=>{S.pocket.p.thick=suggested(sel(),S.pocket.p);again();};
  $('#glPocketFrame').onchange=e=>{S.pocket.p.box=e.target.checked?{...S.clear.box}:null;again();};
  $('#glPocketPartList').onchange=e=>{const id=e.target.dataset.pocketPart,{p}=S.pocket;p.skip=e.target.checked?p.skip.filter(q=>q!==id):[...p.skip,id];again();};
  $('#glPocketPieces').onclick=e=>{const b=e.target.closest('[data-pocket-piece]');if(b){S.pocket.pick=Number(b.dataset.pocketPiece);again();}};
  $('#glPocketMake').onclick=()=>openPocket(sel());
  $('#glPocketGo').onclick=workPocket;$('#glPocketApply').onclick=applyPocket;
  $('#glPocketYes').onclick=()=>{setUploadAgreed(true);renderChassisUI();workPocket();$('#glPocketGo').focus();};
  $('#glPocketNo').onclick=()=>{S.pocket.asking=false;again();$('#glPocketGo').focus();};
  $('#glPocketBack').onclick=()=>{stopPocket();again();$('#glPocketMake').focus();};
  $('#glPocketHome').onclick=()=>{const inst=sel(),h=pocketHome(inst);pushHistory();Object.assign(inst,h);refresh();};
  $('#glPocketDrop').onclick=()=>{pushHistory();stopPocket();removePlates([sel()]);refresh();};
}

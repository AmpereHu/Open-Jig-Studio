// Open Jig Studio — the tree of the 3D view: the chassis with its parts, tyres, new screw holes and cuts, then
// the objects and plates from top to bottom, each with what was made in it. It is only another look at S:
// every row is worked out from there, and a press calls what the board and the panels call.
import { groupName } from './groups.js';
import { cutPaths } from './curves.js';
import { chassisHasModel, chassisKey, chassisName, packText, placeChassis, storeChassis } from './chassis.js';
import { chassisDrillsHere, diffHere, diffStale, pocketStale } from './clear3d.js';
import { refresh } from './canvas2d.js';
import { queueDraft } from './draft.js';
import { fitsChassis } from './guide-lines.js';
import { isPocket } from './jig-pocket.js';
import { cuttingPane3D, pickChassis, setMark } from './move3d.js';
import { layerTree, objectName, plateLabel } from './objects.js';
import { ringBar } from './outline3d.js';
import { CV } from './app.js';
import { plateItems } from './plate-items.js';
import { brakeAbout, brakeName, selectBrake } from './brakes.js';
import { coilMotion, coilTitle } from './coils.js';
import { stlThickness } from './exporters.js';
import { glDepth } from './stl-solid.js';
import { screwLenText, screwOff, screwTitle, showScrews, screwing, selScrew } from './screws3d.js';
import { setTool3D, tool3D } from './tools3d.js';
import { $, NARROW, S, escapeHTML, fmt, objectPlates, pushHistory, sel, selCoil, selObj, selectCoil, selectObject, selectPlate, xform, toast, grpOf, groupPlates, selGroup, selectGroup } from './state.js';
import { t } from './i18n.js';
import { centreView, revealPicked } from './view3d.js';

/* ---------- rows ----------
   {key, level, name, meta, on: picked, open: null without rows below, shown: null without an eye, fixed: the eye
   cannot be switched off}. Keys: chassis, part:<id>, tires, drill:<id>, cut:<i>, grp:<id>, obj:<id>, loose, plate:<uid>,
   coil:<id>, brake:<id>, screws, screw:<id>, item:<uid>:<key of plateItems(), holes, diff, or pocket>. */
const treeNow={at:null,base:null,html:''}; // the row the keyboard is on, what was picked at the last look
// What is picked, without the feature of it: a key, or null.
function pickedBase(){
  const g=S.gl;if(!g||!g.pick)return null;
  if(g.pick==='chassis')return'chassis';
  return selGroup()?'grp:'+S.selectedGroupId:selObj()?'obj:'+S.selectedObjId:sel()?'plate:'+S.selectedUid:null;
}
function pickedRow(){
  const base=pickedBase(),item=S.gl.treeItem;
  if(screwing()&&selScrew())return'screw:'+S.selectedScrewId;
  if(cuttingPane3D()&&S.chassisCuts.length)return'cut:'+S.gl.cut;
  if(base&&base.startsWith('plate:')&&selCoil())return'coil:'+S.selectedCoilId;
  return item&&item.base===base?item.key:base;
}
// The rows that a picked plate or object is in.
function parentKeys(base){
  const inst=base==='plate:'+S.selectedUid?sel():null,obj=base==='obj:'+S.selectedObjId?selObj():null,grp=inst?grpOf(inst):obj?obj.grpId??null:null;
  return[...inst?[(inst.objId??null)!==null?'obj:'+inst.objId:grp===null?'loose':'']:[],...grp===null?[]:['grp:'+grp]];
}
// Opened or closed by the user, or else open while what is picked is in it.
function isOpen(key){
  const set=S.treeOpen.get(key);if(set!==undefined)return set;
  const base=pickedBase();if(key==='screws')return screwing();
  return key===base||base!==null&&parentKeys(base).includes(key);
}
function chassisRows(){
  if(!chassisHasModel())return[];
  const rows=[{key:'chassis',name:chassisName(),shown:S.chassisOn}],{parts,axles}=S.chassisBase,seen=parts.filter(p=>!S.chassisHidden.has(p.id)).length;
  if(parts.length>1)parts.forEach(p=>{const shown=!S.chassisHidden.has(p.id);rows.push({key:'part:'+p.id,name:packText(p.name)||p.id,shown,fixed:shown&&seen===1});});
  if(axles.length)rows.push({key:'tires',name:t('chassis.039'),shown:S.chassisTires.show});
  chassisDrillsHere().forEach((d,i)=>rows.push({key:'drill:'+d.id,name:t('tree3d.drill',{0:i+1}),meta:'⌀'+fmt(d.d,1)}));
  S.chassisCuts.forEach((c,i)=>rows.push({key:'cut:'+i,name:t('tree3d.cut',{0:i+1}),meta:t({z:'move3d.cutZ',y:'move3d.cutY',x:'move3d.cutX'}[c.dir])+(c.keep?'':t('punct.sep')+t('saw.apart'))}));
  return rows.map((r,i)=>({...r,level:i?2:1}));
}
function plateRows(inst,level){
  const key='item:'+inst.uid+':',items=plateItems(inst),holes=items.filter(q=>q.type==='hole').length,cuts=items.filter(q=>q.type==='cut'&&!(inst.diff&&!q.pending&&fitsChassis(q.line))),slots=items.filter(q=>q.type==='slot');
  const cutName=(line,i)=>fitsChassis(line)?t('tool3d.clear'):line.kind==='loop'?t('tool3d.outline'):t('tree3d.line',{0:i+1});
  return[{key:'plate:'+inst.uid,name:plateLabel(inst),meta:'Z '+fmt(inst.z,1),shown:inst.visible,level},
    ...inst.diff?[{key:key+'diff',name:t('tool3d.clear'),meta:!chassisHasModel()||!diffHere(inst)?inst.diff.params.name:diffStale(inst)?t('diff.old'):'',level:level+1}]:[], // the cut that can be changed
    ...isPocket(inst)?[{key:key+'pocket',name:t('pocket.row'),meta:!chassisHasModel()||inst.pocket.params.chassis!==chassisKey()?inst.pocket.params.name:pocketStale(inst)?t('diff.old'):'',level:level+1}]:[],
    ...cuts.map((q,i)=>({key:key+q.key,name:cutName(q.line,i),meta:q.pending?t('item.pending'):'',level:level+1})),
    ...slots.map((q,i)=>({key:key+q.key,name:t('tree3d.slot',{0:i+1}),level:level+1})),
    ...holes?[{key:key+'holes',name:t('tree3d.holes'),meta:String(holes),level:level+1}]:[],
    ...S.coils.filter(q=>q.uid===inst.uid).map(q=>({key:'coil:'+q.id,name:coilTitle(q),meta:coilMotion(q)?'':t('coil.free'),level:level+1})),
    ...S.brakes.filter(b=>b.uid===inst.uid).map(b=>({key:'brake:'+b.id,name:brakeName(b),meta:brakeAbout(b),level:level+1}))];
}
export function treeRows(){
  const head=(key,name,plates,level)=>({key,name,meta:t('object.006',{0:plates.length}),shown:plates.some(p=>p.visible),level}),group=(key,name,plates,level=1)=>[head(key,name,plates,level),
    ...plates.slice().reverse().flatMap(p=>plateRows(p,level+1))];
  const blockRows=(b,level)=>b.objId===null?b.plates.flatMap(p=>plateRows(p,level)):group('obj:'+b.objId,objectName(S.objects.find(o=>o.id===b.objId)),b.plates,level);
  const tree=layerTree().reverse(),loose=tree.filter(e=>e.grpId===null&&e.blocks[0].objId===null).flatMap(e=>e.blocks[0].plates),wholes=tree.filter(e=>e.grpId!==null||e.blocks[0].objId!==null);
  const all=[...chassisRows(),
    ...wholes.flatMap(e=>e.grpId===null?blockRows(e.blocks[0],1):[head('grp:'+e.grpId,groupName(S.groups.find(g=>g.id===e.grpId)),e.blocks.flatMap(b=>b.plates),1),...e.blocks.slice().reverse().flatMap(b=>blockRows(b,2))]),
    ...!loose.length?[]:wholes.length?group('loose',t('tree3d.loose'),loose.slice().reverse()):loose.flatMap(p=>plateRows(p,1)),
    ...S.screws.length?[{key:'screws',name:t('screw.list'),meta:String(S.screws.length),shown:S.glScrews,level:1},...S.screws.map(s=>({key:'screw:'+s.id,name:screwTitle(s)+' '+t('screw.'+s.kind),meta:screwOff(s)?t('screw.offShort'):screwLenText(s),level:2}))]:[]];
  const on=pickedRow(),rows=[];let closed=Infinity; // the level below which rows are out of sight
  all.forEach((r,i)=>{
    if(r.level>closed)return;
    const open=all[i+1]&&all[i+1].level>r.level?isOpen(r.key):null;closed=open===false?r.level:Infinity;
    rows.push({meta:'',shown:null,fixed:false,...r,on:r.key===on,open});
  });
  return rows;
}

/* ---------- drawing ---------- */
const TREE_EYES=['<path d="M4 4l16 16M7 7.5C4 9.2 2 12 2 12s4 6 10 6c1.5 0 3-.4 4.2-1M11 6h1c6 0 10 6 10 6s-1 1.5-2.7 3"/>','<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>'];
const treeRowHTML=r=>'<div class="tr'+(r.on?' on':'')+(r.shown===false?' off':'')+'" role="treeitem" data-tree="'+escapeHTML(r.key)+'" aria-level="'+r.level+'" aria-selected="'+r.on+'"'
  +(r.open===null?'':' aria-expanded="'+r.open+'"')+' tabindex="'+(r.key===treeNow.at?0:-1)+'" style="--lv:'+(r.level-1)+'"><i class="tw" aria-hidden="true"></i><span class="tn" title="'+escapeHTML(r.name)+'">'+escapeHTML(r.name)+'</span>'
  +(r.meta?'<span class="tm">'+escapeHTML(r.meta)+'</span>':'')
  +(r.shown===null?'':'<button class="tree-eye" tabindex="-1" aria-pressed="'+r.shown+'"'+(r.fixed?' disabled':'')+' aria-label="'+escapeHTML(t('tree3d.show',{0:r.name}))+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+TREE_EYES[+r.shown]+'</svg></button>')+'</div>';
export function renderTree3D(){
  const list=$('#glTreeList'),base=pickedBase(),moved=base!==treeNow.base;
  if(moved){ // it comes into sight, in a branch the user had closed too
    treeNow.base=base;if(base)parentKeys(base).forEach(k=>S.treeOpen.delete(k));
  }
  const rows=treeRows(),on=rows.find(r=>r.on);
  if(moved&&on)treeNow.at=on.key;
  if(!rows.some(r=>r.key===treeNow.at))treeNow.at=(on||rows[0]||{key:null}).key;
  const html=rows.map(treeRowHTML).join('')||'<p class="note">'+t('view3d.008')+'</p>';
  if(html!==treeNow.html){
    const held=list.contains(document.activeElement);
    treeNow.html=html;list.innerHTML=html;if(held)focusRow();
  }
  if(moved&&on){const el=list.querySelector('.tr.on');if(el)el.scrollIntoView({block:'nearest'});}
}
function focusRow(){const el=$('#glTreeList [tabindex="0"]');if(el)el.focus();}
// The hole, opening, cut or part whose row was pressed, marked in the scene. Called by markPicked().
export function markFeature(){
  const item=S.gl.treeItem;setMark('itemMark',null);
  if(!item||item.base!==pickedBase())return;
  const[kind,id,key]=item.key.split(':'),color=new THREE.Color(CV.sel);
  if(kind==='part'){
    const mesh=S.gl.meshes.find(m=>m.userData.part===item.key.slice(5)&&!m.userData.tire);
    if(mesh)setMark('itemMark',new THREE.Box3Helper(new THREE.Box3().setFromObject(mesh),color));
    return;
  }
  const inst=kind==='item'&&S.instances.find(i=>i.uid===Number(id)),mesh=inst&&S.gl.meshes.find(m=>m.userData.uid===inst.uid);if(!mesh)return;
  const z=mesh.position.z+glDepth(inst,S.glShow,stlThickness(inst))+0.4,mark=new THREE.Group();
  const rings=(key==='diff'?inst.diff?[{line:inst.diff.cut.line}]:[]:key==='pocket'?isPocket(inst)?inst.pocket.layers.at(-1).loops.map(poly=>({poly})):[]:plateItems(inst)).filter(q=>key==='holes'?q.type==='hole':key==='diff'||key==='pocket'||q.key===key).flatMap(q=>q.hole
    ?[Array.from({length:24},(_,k)=>[q.hole[0]+(q.hole[2]+0.4)*Math.cos(k*Math.PI/12),q.hole[1]+(q.hole[2]+0.4)*Math.sin(k*Math.PI/12)])]
    :q.poly?[q.poly]:cutPaths(q.line,q.line.kind==='loop'?0:6).map(path=>[...path,...path.slice(1,-1).reverse()]));
  rings.forEach(ring=>{
    const bar=new THREE.Mesh(ringBar(ring.map(p=>xform(inst,p)),z),new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true}));
    bar.renderOrder=2;mark.add(bar);
  });
  setMark('itemMark',mark);
}

/* ---------- use ---------- */
function pickRow(key){
  const i=key.indexOf(':'),kind=i<0?key:key.slice(0,i),id=key.slice(i+1),g=S.gl;
  treeNow.at=key;g.treeItem=null;
  if(kind==='loose'||kind==='screws'){toggleRow(key);return;}
  if(kind==='screw'){S.selectedScrewId=Number(id);setTool3D('screw');return;}
  if(kind==='cut'){g.cut=Number(id);setTool3D('cut');return;}
  if(kind==='drill'){
    S.selectedChassisDrillId=Number(id);
    if(setTool3D('clear')){S.clear.step='holes';refresh();}
    return;
  }
  if(kind==='chassis'||kind==='part'||kind==='tires'){
    if(kind!=='chassis')g.treeItem={key,base:'chassis'};
    if(kind==='tires')S.openFolds.chassisTires=true;
    if(cuttingPane3D())g.tool='select';
    pickChassis();return;
  }
  const uid=Number(id.split(':')[0]);
  g.pick='plates';
  if(kind==='brake'){selectBrake(uid);setTool3D('brake');return;}
  if(kind==='coil'){if(!['select','move','motion'].includes(tool3D()))setTool3D('select');selectCoil(uid);refresh();return;}
  if(kind==='grp')selectGroup(uid);else if(kind==='obj')selectObject(uid);else selectPlate(uid);
  if(kind==='item')g.treeItem={key,base:'plate:'+uid};
  if(key.endsWith(':diff')){ // opens it, to be changed
    const{params}=sel().diff;
    if(!chassisHasModel())toast(t('diff.other',{0:params.name||params.chassis}));
    else if(setTool3D('clear')){S.clear.step='cut';g.treeItem={key,base:'plate:'+uid};}
  }
  if(key.endsWith(':pocket')){
    const{params}=sel().pocket;
    if(!chassisHasModel())toast(t('pocket.other',{0:params.name||params.chassis}));
    else if(setTool3D('clear'))g.treeItem={key,base:'plate:'+uid};
  }
  refresh();
}
// Over the scene the tree has done its work once something is picked.
function pressRow(key){
  if(NARROW.matches&&key!=='loose'&&key!=='screws'){S.gl.narrowTree=false;$('#glTreeHead').focus();}
  pickRow(key);
  if(['select','move'].includes(tool3D()))revealPicked();
}
function toggleRow(key,open=!isOpen(key)){S.treeOpen.set(key,open);treeNow.at=key;renderTree3D();}
function toggleEye(key){
  const i=key.indexOf(':'),kind=i<0?key:key.slice(0,i),id=key.slice(i+1);treeNow.at=key;
  if(kind==='screws'){showScrews(!S.glScrews);return;}
  if(kind==='chassis')S.chassisOn=!S.chassisOn;
  else if(kind==='part'){if(!S.chassisHidden.delete(id))S.chassisHidden.add(id);}
  else if(kind==='tires'){S.chassisTires.show=!S.chassisTires.show;placeChassis();}
  else{ // plates: as in the list of layers
    const plates=kind==='grp'?groupPlates(Number(id)):kind==='obj'?objectPlates(Number(id)):S.instances.filter(p=>kind==='loose'?(p.objId??null)===null&&grpOf(p)===null:p.uid===Number(id)),shown=plates.some(p=>p.visible);
    pushHistory();plates.forEach(p=>{p.visible=!shown;});refresh();return;
  }
  storeChassis();refresh();
}
export function treeShown(){return NARROW.matches?!!S.gl&&!!S.gl.narrowTree:S.glTree;}
// On a narrow screen the tree is closed at first and takes the place of the panel; that is not kept.
export function showTree(on){
  if(on)$('#toast').classList.remove('show'); // it would cover the rows of a phone
  if(NARROW.matches)S.gl.narrowTree=on;else{S.glTree=on;queueDraft();}
  syncTree();centreView(true);
}
export function syncTree(){
  const on=treeShown();$('#glTree').classList.toggle('folded',!on);$('#glBody').classList.toggle('tree-over',on&&NARROW.matches);$('#glTreeHead').setAttribute('aria-expanded',String(on));
}
function onTreeKey(e){
  const rows=treeRows(),i=rows.findIndex(r=>r.key===treeNow.at),r=rows[i];
  if(!r||e.target.closest('button')||e.metaKey||e.ctrlKey||e.altKey)return;
  const go=k=>{treeNow.at=rows[Math.max(0,Math.min(rows.length-1,k))].key;renderTree3D();focusRow();};
  const act={ArrowDown:()=>go(i+1),ArrowUp:()=>go(i-1),Home:()=>go(0),End:()=>go(rows.length-1),
    ArrowRight:()=>{if(r.open===false)toggleRow(r.key,true);else if(r.open)go(i+1);},
    ArrowLeft:()=>{if(r.open)toggleRow(r.key,false);else for(let k=i-1;k>=0;k--)if(rows[k].level<r.level){go(k);break;}},
    Enter:()=>pressRow(r.key),' ':()=>pressRow(r.key),v:()=>{if(r.shown!==null&&!r.fixed)toggleEye(r.key);}}[e.key];
  if(!act)return;
  e.preventDefault();e.stopPropagation();act(); // elsewhere the arrows move the picked plate
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initTree3D(){
  $('#glTreeHead').onclick=()=>showTree(!treeShown());
  $('#glTreeList').addEventListener('keydown',onTreeKey);
  $('#glTreeList').onclick=e=>{
    const row=e.target.closest('[data-tree]');if(!row)return;
    const key=row.dataset.tree;
    if(e.target.closest('.tree-eye'))toggleEye(key);
    else if(e.target.closest('.tw')&&row.hasAttribute('aria-expanded'))toggleRow(key);
    else pressRow(key);
  };
}

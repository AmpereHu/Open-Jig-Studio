// Open Jig Studio — the STL export dialog: pick jigs and plates, set the thickness, download.
import { refresh, thumbSVG } from './canvas2d.js';
import { queueDraft } from './draft.js';
import { download, holdGap, jigGapValue, makeSTLBlob, stlThickness } from './exporters.js';
import { defaultJigName } from './guide-lines.js';
import { t } from './i18n.js';
import { holdPlan } from './jig-hold.js';
import { safeFileName, zipPaths, zipStoreBlob } from './jig-set.js';
import { layerBlocks, objectName, plateLabel } from './objects.js';
import { bakeOpenings, openingStatuses, pendingOpenings } from './slots.js';
import { $, $$, S, bboxOf, bindModal, closeModal, escapeHTML, fmt, noteHTML, pushHistory, sel, selObj, toast, objectPlates } from './state.js';
import { needThree } from './view3d.js';

/* S.exportPick holds the uids that are ticked, S.exportErrors what went wrong per uid at the last try. */

const thickText=mm=>fmt(mm,mm%1?1:0);
// The holding structure the export gives a jig (see js/jig-hold.js), or null: none, or the outline cannot take one.
function holdOf(inst){
  const gap=holdGap(inst);if(gap===null)return null;
  try{return holdPlan(inst,stlThickness(inst),gap);}catch(err){return null;}
}
// Size of the solid: with a holding structure, its walls included.
function exportSize(inst,plan){
  const bb=bboxOf(plan?plan.layers.flatMap(l=>l.loops.flat()):inst.outline),top=plan?plan.layers[plan.layers.length-1].z1:stlThickness(inst);
  return fmt(bb.w,1)+' × '+fmt(bb.h,1)+' × '+thickText(top)+' mm';
}
// The nut traps a jig gets, and why some M2 holes get none. Not an error: the export goes ahead.
function holdNote(plan){
  if(!plan)return'';
  const n=why=>plan.skipped.filter(s=>s.why===why).length;
  return[t('stlExport.holdNuts',{0:plan.nuts.length}),n('thin')&&t('stlExport.holdThin'),
    n('edge')&&t('stlExport.holdEdge',{0:n('edge')}),n('nut')&&t('stlExport.holdNut',{0:n('nut')})]
    .filter(Boolean).join(t('punct.clauseSep'));
}
// What the export does with a design that is not applied yet: {text, blocked}.
function designNote(inst){
  if(S.auxForUid!==inst.uid)return{text:'',blocked:false};
  const n=pendingOpenings(),bad=openingStatuses(inst,inst).filter(st=>!st.ok).length;
  if(bad)return{text:t('stlExport.badOpenings',{0:bad}),blocked:true};
  return{text:[n&&t('stlExport.openings',{0:n}),S.auxLines.length&&t('stlExport.lines',{0:S.auxLines.length})]
    .filter(Boolean).join(t('punct.clauseSep')),blocked:false};
}
// The layer list, highest first: [{obj, plates}], obj null for plates that are in no object.
function exportGroups(){
  return layerBlocks().reverse().map(b=>({obj:S.objects.find(o=>o.id===b.objId)||null,plates:b.plates.slice().reverse()}));
}
// What is selected on the canvas; without a selection every jig that is shown.
function defaultPick(){
  const obj=selObj(),plates=obj?objectPlates(obj.id).filter(i=>i.visible):[sel()].filter(Boolean);
  return new Set((plates.length?plates:S.instances.filter(i=>i.isJig&&i.visible)).filter(i=>!designNote(i).blocked).map(i=>i.uid));
}

function renderExport(){
  const row=(inst,sub)=>{
    const note=designNote(inst),err=S.exportErrors.get(inst.uid),plan=holdOf(inst),hold=holdNote(plan);
    return '<label class="ex-row'+(sub?' sub':'')+(note.blocked?' off':'')+'"><input type="checkbox" data-ex="'+inst.uid+'"'+(note.blocked?' disabled':'')+'>'
      +thumbSVG(inst)
      +'<span class="ex-text"><b>'+escapeHTML(plateLabel(inst))+'</b><span class="ex-size">'+exportSize(inst,plan)+(inst.visible?'':' ・ '+t('stlExport.hidden'))+'</span>'
      +(note.text?'<span class="ex-note'+(note.blocked?' bad':'')+'">'+note.text+'</span>':'')
      +(hold?'<span class="ex-note">'+escapeHTML(hold)+'</span>':'')
      +(err?'<span class="ex-note bad" role="alert">'+escapeHTML(err)+'</span>':'')+'</span>'
      +(inst.isJig?'<span class="thick-tag jig">'+t('view3d.005')+'</span>':'')+'</label>';
  };
  $('#exportList').innerHTML=exportGroups().map(({obj,plates})=>!obj?plates.map(i=>row(i,false)).join('')
    :'<label class="ex-row ex-obj"><input type="checkbox" data-ex-obj="'+obj.id+'"><span class="ex-text"><b>'+escapeHTML(objectName(obj))+'</b></span>'
      +'<span class="thick-tag obj">'+t('object.006',{0:plates.length})+'</span></label>'+plates.map(i=>row(i,true)).join('')).join('')
    ||noteHTML(t('canvas.048'));
  const tick=(uids,on)=>{uids.forEach(uid=>{if(on)S.exportPick.add(uid);else S.exportPick.delete(uid);});syncExport();};
  $$('#exportList [data-ex]').forEach(b=>b.onchange=()=>tick([Number(b.dataset.ex)],b.checked));
  $$('#exportList [data-ex-obj]').forEach(b=>b.onchange=()=>tick(exportable(objectPlates(Number(b.dataset.exObj))),b.checked));
  $('#exportAll').onchange=e=>tick(exportable(S.instances),e.target.checked);
  syncExport();
}
const exportable=plates=>plates.filter(i=>!designNote(i).blocked).map(i=>i.uid);
// Ticks and the button; the rows stay, so the keyboard focus does too.
function syncExport(){
  const set=(box,uids)=>{
    const n=uids.filter(uid=>S.exportPick.has(uid)).length;
    box.checked=n>0&&n===uids.length;box.indeterminate=n>0&&n<uids.length;box.disabled=!uids.length;
  };
  $$('#exportList [data-ex]').forEach(b=>{b.checked=S.exportPick.has(Number(b.dataset.ex));});
  $$('#exportList [data-ex-obj]').forEach(b=>set(b,exportable(objectPlates(Number(b.dataset.exObj)))));
  set($('#exportAll'),exportable(S.instances));
  $('#exportAllRow').hidden=S.instances.length<2;
  const n=S.exportPick.size,go=$('#exportGo');
  go.disabled=!n;go.textContent=n>1?t('stlExport.zip',{0:n}):t(n||!S.instances.length?'jigset.015':'stlExport.none');
}

async function runExport(){
  if(!await needThree()){toast(t('exporters.023'));return;}
  if(S.modalOpen!==$('#exportOverlay'))return; // closed while Three.js was loading
  const groups=exportGroups().map(g=>({...g,plates:g.plates.filter(i=>S.exportPick.has(i.uid))})).filter(g=>g.plates.length);
  const blobs=new Map();S.exportErrors=new Map();
  const solid=inst=>{try{blobs.set(inst,makeSTLBlob(inst,stlThickness(inst),holdGap(inst)).blob);}catch(err){S.exportErrors.set(inst.uid,t('exporters.028')+err.message);}};
  // The plate with openings to put in comes last: it changes, so only when all the others are fine.
  const all=groups.flatMap(g=>g.plates),open=all.find(i=>i.uid===S.auxForUid&&pendingOpenings());
  all.filter(i=>i!==open).forEach(solid);
  if(open&&!S.exportErrors.size){
    pushHistory();bakeOpenings(open);
    open.isJig=true;if(!open.jigName)open.jigName=defaultJigName(open.srcId);
    refresh();solid(open);
  }
  if(S.exportErrors.size){renderExport();return;} // all or nothing: a set with a part missing is easy to overlook
  const base=inst=>safeFileName(inst.isJig?plateLabel(inst):'plate-'+inst.srcId)+'-'+thickText(stlThickness(inst))+'mm';
  let name;
  if(all.length===1){name=base(all[0])+'.stl';download(name,blobs.get(all[0]));}
  else{
    const paths=zipPaths(groups.map(g=>({dir:g.obj?objectName(g.obj):null,files:g.plates.map(i=>({key:i,base:base(i)}))})));
    const files=await Promise.all(all.map(async i=>({name:paths.get(i),bytes:new Uint8Array(await blobs.get(i).arrayBuffer())})));
    name='jig-studio-stl-'+all.length+'pcs.zip';download(name,zipStoreBlob(files));
  }
  closeModal($('#exportOverlay'));
  toast(t('stlExport.done',{0:all.length,1:name}),4000);
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initStlExport(){
  bindModal([$('#exportBtn'),$('#exportDesignStl')],$('#exportOverlay'),$('#exportClose'),()=>{
    S.exportErrors=new Map();S.exportPick=defaultPick();renderExport();
    return S.exportPick.size?$('#exportGo'):null;
  });
  $('#stlThick').addEventListener('change',()=>{S.exportErrors=new Map();renderExport();});
  $('#jigHold').addEventListener('change',()=>{$('#jigGap').disabled=!$('#jigHold').checked;S.exportErrors=new Map();queueDraft();renderExport();});
  $('#jigGap').addEventListener('change',()=>{$('#jigGap').value=String(jigGapValue());S.exportErrors=new Map();queueDraft();renderExport();});
  $('#exportGo').onclick=runExport;
}

// Open Jig Studio — the STL export dialog: pick jigs and plates, set the thickness, download.
import { refresh, thumbSVG } from './canvas2d.js';
import { queueDraft } from './draft.js';
import { download, holdGap, holdNote, jigGapValue, pocketNote, stlThickness, templateNote } from './exporters.js';
import { pocketStale } from './clear3d.js';
import { defaultJigName } from './guide-lines.js';
import { t } from './i18n.js';
import { holdPlan } from './jig-hold.js';
import { isPocket, pocketPlan } from './jig-pocket.js';
import { templateFace, templatePlan, templateUp } from './jig-template.js';
import { safeFileName, syncSetHold, zipPaths, zipStoreBlob } from './jig-set.js';
import { layerBlocks, objectName, plateLabel } from './objects.js';
import { bakeOpenings, openingStatuses, pendingOpenings } from './slots.js';
import { currentPage, openPage, pageDone } from './pages.js';
import { $, $$, COMPACT, S, bboxOf, bindModal, closeModal, escapeHTML, fmt, noteHTML, openModal, pushHistory, sel, selObj, toast, objectPlates, pickedPlates } from './state.js';
import { makeSTLBlob } from './stl-solid.js';
import { needThree } from './view3d.js';

/* S.exportPick holds the uids that are ticked, S.exportErrors what went wrong per uid at the last try. */

const thickText=mm=>fmt(mm,mm%1?1:0);
// The plate whose openings go in at export: runExport() makes it a jig first.
const opensAtExport=inst=>inst.uid===S.auxForUid&&pendingOpenings()>0;
// The gap of the holding structure the export gives inst, or null when it gets none.
const exportGap=inst=>inst.isJig||opensAtExport(inst)?holdGap({isJig:true,template:inst.template,pocket:inst.pocket}):null;
// The holding structure the export gives a jig (see js/jig-hold.js): null when it gets none, {error} when it cannot be built.
function holdOf(inst){
  if(isPocket(inst))try{return{...pocketPlan(inst),pocket:true};}catch(err){return{error:err,pocket:true};}
  if(inst.isJig&&inst.template)try{return{...templatePlan(inst,stlThickness(inst)),template:true};}catch(err){return{error:err,template:true};}
  const gap=exportGap(inst);if(gap===null)return null;
  try{return holdPlan(inst,stlThickness(inst),gap);}catch(err){return{error:err};}
}
// Size of the solid: with a holding structure, its walls included.
function exportSize(inst,plan){
  const bb=bboxOf(plan?plan.layers.flatMap(l=>l.loops.flat()):inst.outline),top=plan?plan.layers[plan.layers.length-1].z1:stlThickness(inst);
  return fmt(bb.w,1)+' × '+fmt(bb.h,1)+' × '+thickText(top)+' mm';
}
const sizeText=(inst,plan)=>exportSize(inst,plan)+(inst.visible?'':t('punct.sep')+t('stlExport.hidden'));
// What the export does with a design that is not applied yet: {text, blocked}.
function designNote(inst){
  if(pocketStale(inst))return{text:t('pocket.stale'),blocked:true};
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
  const plates=sel()?[sel()]:pickedPlates().filter(i=>i.visible);
  return new Set((plates.length?plates:S.instances.filter(i=>i.isJig&&i.visible)).filter(i=>!designNote(i).blocked).map(i=>i.uid));
}

// Which jig a plate is exported as: one that holds it, or a template with its upper or lower face at the chassis.
const kindOf=inst=>!inst.template?'hold':templateUp(inst)?'up':'down';
function renderExport(){
  // a jig's size and hold note wait for fillHolds(): its holding structure takes a while to work out
  const row=(inst,sub)=>{
    const note=designNote(inst),err=S.exportErrors.get(inst.uid);
    return '<label class="ex-row'+(sub?' sub':'')+(note.blocked?' off':'')+'"><input type="checkbox" data-ex="'+inst.uid+'"'+(note.blocked?' disabled':'')+'>'
      +thumbSVG(inst)
      +'<span class="ex-text"><b>'+escapeHTML(plateLabel(inst))+'</b><span class="ex-size">'+sizeText(inst,null)+'</span>'
      +(note.text?'<span class="ex-note'+(note.blocked?' bad':'')+'">'+note.text+'</span>':'')
      +(inst.isJig&&!isPocket(inst)?'<select class="ex-kind" data-ex-kind="'+inst.uid+'" aria-label="'+t('template.kind')+'">'
        +[['hold','template.hold'],['up','template.kindUp'],['down','template.kindDown']].map(([v,k])=>'<option value="'+v+'"'+(v===kindOf(inst)?' selected':'')+'>'+t(k)+'</option>').join('')+'</select>':'')
      +((exportGap(inst)!==null||inst.isJig&&inst.template||isPocket(inst))&&!note.blocked?'<span class="ex-note" data-hold="'+inst.uid+'" hidden></span>':'')
      +(err?'<span class="ex-note bad" role="alert">'+escapeHTML(err)+'</span>':'')+'</span>'
      +(inst.isJig?'<span class="thick-tag jig">'+t('view3d.005')+'</span>':'')+'</label>';
  };
  $('#exportList').innerHTML=exportGroups().map(({obj,plates})=>!obj?plates.map(i=>row(i,false)).join('')
    :'<label class="ex-row ex-obj"><input type="checkbox" data-ex-obj="'+obj.id+'"><span class="ex-text"><b>'+escapeHTML(objectName(obj))+'</b></span>'
      +'<span class="thick-tag obj">'+t('object.006',{0:plates.length})+'</span></label>'+plates.map(i=>row(i,true)).join('')).join('')
    ||noteHTML(t('canvas.048'));
  const tick=(uids,on)=>{uids.forEach(uid=>{if(on)S.exportPick.add(uid);else S.exportPick.delete(uid);});syncExport();};
  $$('#exportList [data-ex]').forEach(b=>b.onchange=()=>tick([Number(b.dataset.ex)],b.checked));
  $$('#exportList [data-ex-kind]').forEach(el=>el.onchange=()=>{
    const uid=Number(el.dataset.exKind),inst=S.instances.find(i=>i.uid===uid);if(!inst)return;
    pushHistory();inst.template=el.value==='hold'?null:templateFace(el.value==='up',inst.flip);
    S.exportErrors=new Map();refresh();renderExport();$('[data-ex-kind="'+uid+'"]').focus();
  });
  $$('#exportList [data-ex-obj]').forEach(b=>b.onchange=()=>tick(exportable(objectPlates(Number(b.dataset.exObj))),b.checked));
  $('#exportAll').onchange=e=>tick(exportable(S.instances),e.target.checked);
  syncExport();
  fillHolds();
}
let holdFillRun=0; // each render starts a new run; the rows of an older one are gone
/* The size and hold note of each jig row, one row per task, after the dialog has shown. Stops when
   the list is drawn again or the dialog closes. */
function fillHolds(){
  const run=++holdFillRun;
  const step=()=>{
    if(run!==holdFillRun||!exportOpen())return;
    const el=$('#exportList [data-hold]');if(!el)return;
    const uid=Number(el.dataset.hold),inst=S.instances.find(i=>i.uid===uid),plan=inst&&holdOf(inst);
    el.removeAttribute('data-hold');
    if(plan&&!plan.error)el.parentNode.querySelector('.ex-size').textContent=sizeText(inst,plan);
    // a failed export of the row already says why
    const text=!plan?'':plan.error?(S.exportErrors.has(uid)?'':t(plan.pocket?'pocket.fail':plan.template?'template.fail':'stlExport.holdFail')):plan.pocket?pocketNote(plan):plan.template?templateNote(plan,templateUp(inst)):holdNote(plan);
    el.textContent=text;el.hidden=!text;el.classList.toggle('bad',!!(plan&&plan.error));
    setTimeout(step,0);
  };
  requestAnimationFrame(()=>setTimeout(step,COMPACT.matches?260:0)); // after the next paint; on a phone after the slide of the page
}
// A dialog, or a page on a phone (js/pages.js).
const exportOpen=()=>S.modalOpen===$('#exportOverlay')||currentPage()==='export';
function openExport(){
  S.exportErrors=new Map();S.exportPick=defaultPick();renderExport();
  if(!openPage('export'))openModal($('#exportOverlay'),S.exportPick.size?$('#exportGo'):$('#exportClose'));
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

// The file name of its STL, without .stl.
export function stlFileBase(inst){return safeFileName(inst.isJig?plateLabel(inst):'plate-'+inst.srcId)+'-'+thickText(stlThickness(inst))+'mm';}
async function runExport(){
  if(!await needThree()){toast(t('exporters.023'));return;}
  if(!exportOpen())return; // closed while Three.js was loading
  const groups=exportGroups().map(g=>({...g,plates:g.plates.filter(i=>S.exportPick.has(i.uid))})).filter(g=>g.plates.length);
  const blobs=new Map();S.exportErrors=new Map();
  const solid=inst=>{
    if(pocketStale(inst)){S.exportErrors.set(inst.uid,t('pocket.stale'));return;}
    try{blobs.set(inst,makeSTLBlob(inst,stlThickness(inst),holdGap(inst)).blob);}catch(err){S.exportErrors.set(inst.uid,t('exporters.028')+err.message);}
  };
  // The plate with openings to put in comes last: it changes, so only when all the others are fine.
  const all=groups.flatMap(g=>g.plates),open=all.find(opensAtExport);
  all.filter(i=>i!==open).forEach(solid);
  if(open&&!S.exportErrors.size){
    pushHistory();bakeOpenings(open);
    open.isJig=true;if(!open.jigName)open.jigName=defaultJigName(open.srcId);
    refresh();solid(open);
  }
  if(S.exportErrors.size){renderExport();return;} // all or nothing: a set with a part missing is easy to overlook
  let name;
  if(all.length===1){name=stlFileBase(all[0])+'.stl';download(name,blobs.get(all[0]));}
  else{
    const paths=zipPaths(groups.map(g=>({dir:g.obj?objectName(g.obj):null,files:g.plates.map(i=>({key:i,base:stlFileBase(i)}))})));
    const files=await Promise.all(all.map(async i=>({name:paths.get(i),bytes:new Uint8Array(await blobs.get(i).arrayBuffer())})));
    name='jig-studio-stl-'+all.length+'pcs.zip';download(name,zipStoreBlob(files));
  }
  if(!pageDone('export')&&exportOpen())closeModal($('#exportOverlay'));
  toast(t('stlExport.done',{0:all.length,1:name}),4000);
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initStlExport(){
  bindModal([],$('#exportOverlay'),$('#exportClose'));
  $('#exportBtn').onclick=$('#exportDesignStl').onclick=openExport;
  $('#stlThick').addEventListener('change',()=>{S.exportErrors=new Map();renderExport();});
  $('#jigHold').addEventListener('change',()=>{$('#jigGap').disabled=!$('#jigHold').checked;S.exportErrors=new Map();queueDraft();renderExport();syncSetHold();});
  $('#jigGap').addEventListener('change',()=>{$('#jigGap').value=String(jigGapValue());S.exportErrors=new Map();queueDraft();renderExport();syncSetHold();});
  $('#exportGo').onclick=runExport;
}

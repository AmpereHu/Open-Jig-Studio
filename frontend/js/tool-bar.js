// Open Jig Studio — the tool bar of a phone: one row below the canvas with the item in hand, its quickest
// setting and the main action of the tool. Every button works through the control of the panels.
import { pickedName } from './groups.js';
import { $, COMPACT, S, fmt, sel, selCoil, selObj, objectPlates, pickedPlates, selGroup } from './state.js';
import { t } from './i18n.js';
import { measureStats } from './fit-tools.js';
import { auxDescribe, auxInst, selAux, setCutMode, setHoleDeleting } from './guide-lines.js';
import { openDetail } from './layout.js';
import { objectName, plateLabel } from './objects.js';
import { currentPage, openPage, pageDone } from './pages.js';
import { motionNote, selMotion } from './motion-panel.js';
import { askMotion } from './motion2d.js';
import { coilMotion, coilTitle } from './coils.js';
import { brakeAbout, brakeName, selBrake } from './brakes.js';

// The step of − and ＋, in mm; finer values are typed on the settings page.
const LINE_STEP=0.5,INSET_STEP=0.1;

/* ---------- what the bar shows ----------
   name and sub: the item, or what to do next; open: it has settings; bad: sub is a problem; add: ＋ is there;
   step: {field, by, value} of − and ＋; turn, end: those buttons are there; main: {text, press, off, go}. */
function barState(){
  const inst=sel(),obj=selObj();
  if(S.tool==='roller')return{name:t('ui.roller')+' Ø'+S.rollerSize,sub:t('ui.barCount',{0:S.rollers.length}),open:true,main:{text:t('ui.clear'),press:'#rollerClear',off:!S.rollers.length}};
  if(S.tool==='brake'){const b=selBrake();return b?{name:brakeName(b),sub:brakeAbout(b),open:true,main:{text:t('canvas.040'),press:'#brakeBody [data-bk-do=copy]'}}:{name:t('brake.tool'),sub:t('toolHint.brake'),open:S.brakes.length>0};}
  if(S.tool==='ruler')return rulerState();
  if(S.tool==='motion')return motionState();
  if(S.tool==='move'){
    const main={text:t('canvas.040'),press:inst?'#dupBtn':'#objDup',off:!pickedPlates().length};
    const q=selCoil();if(q)return{name:coilTitle(q),sub:plateLabel(inst),open:true,main:{text:t('canvas.040'),press:'#selBody [data-coil-do=copy]'}};
    if(obj||selGroup())return{name:pickedName(),sub:t('object.006',{0:pickedPlates().length}),open:true,turn:true,main};
    if(inst)return{name:plateLabel(inst),sub:inst.thick+' mm · Z '+fmt(inst.z,1),open:true,turn:true,main};
    return{...nextStep(),main};
  }
  if(S.cutMode!=='design')return{name:t(S.cutMode==='holes'?'html.095':'html.094'),sub:'',open:!!inst,end:true,main:{text:t('html.170'),press:'#applyCut',off:!inst,go:true}};
  if(S.holeDeleting)return{name:t('html.217'),sub:'',end:true};
  const note=$('#applyNote'),problem=note.hidden?'':note.textContent;
  const main={text:t('ui.apply'),press:'#applyDesign',off:$('#applyDesign').disabled,go:true,label:$('#applyDesign').textContent};
  const item=!inst?null:$('#paneLines').hidden?openingState():lineState();
  if(!item)return{...nextStep(),...(problem?{sub:problem,bad:true}:{}),add:true,main};
  return{...item,...(problem?{sub:problem,bad:true}:{}),open:true,add:true,main};
}
function nextStep(){
  if(!S.instances.length)return{name:'',sub:t('empty.step1')};
  if(!sel())return{name:'',sub:t('toolHint.pickPlate')};
  return{name:'',sub:$('#paneLines').hidden?t('design.noOpenings'):t('toolHint.cutDesign')};
}
function lineState(){
  const line=selAux();if(!line)return null;
  const d=auxDescribe(line),state={name:'L'+(S.auxLines.indexOf(line)+1)+' '+d.type,sub:d.pos};
  if(line.kind==='line')state.step={field:'#auxDist',by:LINE_STEP,value:fmt(d.meta.canonD,1)};
  else if(line.kind==='loop')state.step={field:'#auxInset',by:INSET_STEP,value:fmt(line.inset,1)};
  if(state.step)state.sub=''; // the value beside it says where the line is
  return state;
}
// The row of the opening in the panel says it all already.
function openingState(){
  const row=auxInst()&&$('#paneOpenings .aux-row.focus');if(!row)return null;
  const meta=row.querySelector('.ameta'),text=meta.textContent,name=meta.querySelector('b')?meta.querySelector('b').textContent:text.split(t('punct.sep'))[0];
  const sep=t('punct.sep'),rest=text.slice(name.length);
  return{name:row.querySelector('.aid').textContent+' '+name,sub:rest.startsWith(sep)?rest.slice(sep.length):rest.trimStart(),bad:row.classList.contains('bad')};
}
function motionState(){
  const m=selMotion(),q=selCoil(),note=m&&motionNote(m);
  if(S.motionAsk)return{name:'',sub:t(S.motionAsk==='pivot'?'motion.askPivot':'motion.askCoil'),open:true,end:true};
  const main=m?{text:t('motion.tryShort'),press:'#motionTry',go:true,label:t('motion.try')}:{text:t('motion.add'),press:'#motionBody [data-motion-do=add]',off:!sel()&&!selObj()};
  if(q)return{name:coilTitle(q),sub:coilMotion(q)?coilMotion(q).name:t('coil.free'),open:true,main};
  return m?{name:m.name,sub:note?note.text:'',bad:!!note&&note.bad,open:true,main}:{name:'',sub:t('motion.start'),open:true,main};
}
function rulerState(){
  const draft=S.measureDraft.length>0,pts=draft?S.measureDraft:(S.measures.find(m=>m.id===S.selectedMeasureId)||{pts:[]}).pts,st=measureStats(pts);
  const read=st.ab===null?'':[fmt(st.ab,2)+' mm',st.bc!==null&&fmt(st.bc,2)+' mm',st.angle!==null&&fmt(st.angle,1)+'°'].filter(Boolean).join(' · ');
  return{name:read,sub:read?'':t('toolHint.ruler'),open:draft||S.measures.length>0,main:{text:t('html.228'),press:'#measureFinish',off:S.measureDraft.length!==2,go:true}};
}

// settled: the design has just been drawn again as a whole. When the item is gone, so are its settings.
let shownItem='';
export function renderToolBar(settled=false){
  if(!COMPACT.matches)return;
  const s=barState(),show=(id,on)=>{$(id).hidden=!on;};
  show('#tbAdd',s.add);show('#tbStep',s.step);show('#tbTurn',s.turn);show('#tbEnd',s.end);show('#tbMain',s.main);
  $('#tbName').textContent=s.name;$('#tbSub').textContent=s.sub;
  $('#tbItem').disabled=!s.open;$('#tbItem').classList.toggle('bad',!!s.bad);
  if(s.step)$('#tbValue').textContent=s.step.value;
  if(currentPage()==='detail'){
    $('#detailTitle').textContent=s.name||$('[data-tool="'+S.tool+'"] span').textContent;
    const item=[S.selectedUid,S.selectedObjId,S.selectedGroupId,S.selectedAuxId,S.openingKind,S.selectedSpringId,S.selectedCutoutId,S.selectedMarkId,S.selectedMotionId,S.selectedCoilId].join();
    if(item!==shownItem){shownItem=item;$('#editBody').scrollTop=0;}
    if(settled&&!s.open)pageDone('detail');
  }
  $('#tbEnd').classList.toggle('primary',!s.main);
  if(s.main){
    const b=$('#tbMain');
    b.textContent=s.main.text;b.disabled=!!s.main.off;b.classList.toggle('primary',!!s.main.go);
    b.setAttribute('aria-label',s.main.label||s.main.text);
  }
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
// The bar of a drawing or of a copy takes the place of the tool bar; elsewhere it is on the canvas.
function placeBars(){
  for(const id of ['#penBar','#cutoutBar','#copyBar']){
    if(COMPACT.matches)$('#toolBar').append($(id));else $('.zoombar').before($(id));
  }
  renderToolBar();
}
function stepValue(dir){
  const{step}=barState();if(!step)return;
  const field=$(step.field);
  field.value=fmt((parseFloat(field.value)||0)+dir*step.by,2);field.dispatchEvent(new Event('change'));
}
export function initToolBar(){
  $('#tbAdd').onclick=()=>openPage('add');
  $('#tbItem').onclick=openDetail;
  $('#tbMinus').onclick=()=>stepValue(-1);
  $('#tbPlus').onclick=()=>stepValue(1);
  $('#tbTurn').onclick=()=>$(sel()?'#rotR':'#objRotR').click();
  $('#tbEnd').onclick=()=>{if(S.motionAsk)askMotion(null);else if(S.holeDeleting)setHoleDeleting(false);else setCutMode('design');};
  $('#tbMain').onclick=()=>{const{main}=barState();if(main)$(main.press).click();};
  COMPACT.addEventListener('change',placeBars);
  placeBars();
}

// Open Jig Studio — the panel of a motion: what moves, how, how far, and its springs. It changes S.motions; the
// movement itself is in the 3D view (motion3d.js), the calculation in motion.js.
import { refresh } from './canvas2d.js';
import { MOTION_LIMITS, coilsOf, comesBack, motionModel, movedPlates, pressedEnd, restAt, settledMotions } from './motion.js';
import { bindCoilPanel, claimAll, claimCoils, coilPanelHTML, shortCoil } from './coils.js';
import { linkages } from './linkage.js';
import { objectName, plateLabel } from './objects.js';
import { oilName } from './spring-dialog.js';
import { D2R, S, clamp, escapeHTML, fmt, fmtDeg, normDeg, noteHTML, pushHistory, sel, selCoil, selObj, selectCoil, selectPlate, signedDeg, toast } from './state.js';
import { listJoin, t } from './i18n.js';

export function selMotion(){return S.motions.find(m=>m.id===S.selectedMotionId)||null;}
export function linksNow(){return linkages(S.motions,S.coils,S.instances,S.screws);}
// The motion that takes a plate along, itself or by screws.
export function motionOf(uid){const links=linksNow();return S.motions.find(m=>links.get(m.id).body.includes(uid))||null;}
// The motion of one of the plates of a target, whatever screws hold to it.
export function ownMotion(target){const uids=movedPlates({target},S.instances).map(i=>i.uid);return S.motions.find(m=>movedPlates(m,S.instances).some(i=>uids.includes(i.uid)))||null;}
export function motionNow(m,links=linksNow()){
  const{body,problem,screw}=links.get(m.id);if(problem)return{problem,screw};
  return motionModel(m,coilsOf(m,S.coils),S.instances,S.springTable,body);
}
// Called first in every refresh: what a deleted plate or object leaves behind goes too, in the same step of undo.
export function settleMotions(){
  if(!S.motions.length&&!S.coils.length)return;
  const s=settledMotions(S.motions,S.coils,S.instances);S.coils=s.coils;if(!s.gone.length&&!s.lost)return;
  S.motions=s.motions;if(!selMotion())S.selectedMotionId=S.motions.at(-1)?.id??null;
  toast(s.gone.length?t('motion.gone',{0:listJoin(s.gone)}):t('motion.coilsGone',{0:s.lost}));
}
export function changeMotion(change){const m=selMotion();if(!m)return;pushHistory();change(m);refresh();}
// For what is selected; its own motion when it has one.
function addMotion(){
  const obj=selObj(),inst=sel();if(!obj&&!inst){toast(t('motion.pickFirst'));return;}
  const target=obj?{objId:obj.id}:{uid:inst.uid},has=ownMotion(target);
  if(has){S.selectedMotionId=has.id;refresh();return;}
  newTurn(target,obj?objectName(obj):plateLabel(inst),null);
}
// A motion about a hole, or the one there is (has) made to turn about it. False when there is no room for one more.
export function newTurn(target,name,pivot,has=null){
  if(!has&&S.motions.length>=MOTION_LIMITS.motions){toast(t('motion.max',{0:MOTION_LIMITS.motions}));return false;}
  pushHistory();
  const m=has||{id:S.motionSeq++,name:name.slice(0,40),target,kind:'turn',pivot:null,dir:null,min:0,max:20,grease:'none',extra:2};
  if(!has)S.motions.push(m);else if(m.kind!=='turn')Object.assign(m,{kind:'turn',min:m.min?-20:0,max:m.max?20:0});
  if(pivot)m.pivot=pivot;
  S.selectedMotionId=m.id;claimCoils(m);if(has)resetEnds(m);refresh();return true;
}
// Once it is known how it moves: the springs outside of openings are pressed at the end that does it.
function resetEnds(m){coilsOf(m,S.coils).filter(q=>q.moving!=='both').forEach(q=>{q.moving=pressedEnd(m,q,S.instances,S.springTable)||q.moving;});}
export function setPivot(hole){changeMotion(m=>{const first=!m.pivot;m.pivot=hole;if(first)resetEnds(m);});}

/* ---------- drawing ---------- */
const numField=(key,label,value,step,lo,hi)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><input type="number" id="mo-'+key+'" data-motion="'+key+'" value="'+value+'" step="'+step+'" min="'+lo+'" max="'+hi+'"></div>';
const pickField=(key,label,items,now)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><select id="mo-'+key+'" data-motion="'+key+'">'+items.map(([v,text])=>'<option value="'+v+'"'+(v===now?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
// What is wrong or worth knowing: {text, bad}
export function motionNote(m,model=motionNow(m)){
  if(model.problem==='locked')return{bad:true,text:t('motion.locked',{0:model.screw??''})};
  const unit=m.kind==='turn'?'°':' mm',shown=q=>fmt(m.kind==='turn'?q/D2R:q,1);
  if(model.problem)return{bad:true,text:t(model.problem==='pivot'?m.pivot?'motion.pivotGone':'motion.pivotNone':model.problem==='dir'?'motion.dirGone':'motion.tooShort')};
  if(linksNow().get(m.id).loose)return{text:t('motion.loose')};
  if(!coilsOf(m,S.coils).length)return{text:t('motion.noCoils')};
  const rest=restAt(model);
  if(Math.abs(m.kind==='turn'?rest/D2R:rest)>0.1)return{bad:true,text:t('motion.restsAt',{0:(rest>0?'+':'')+shown(rest)+unit})};
  if(!comesBack(model))return{bad:true,text:t('motion.noReturn')};
  if(model.shut.lo!==null||model.shut.hi!==null)return{text:t('motion.shut',{0:shown(-model.lo)+unit,1:shown(model.hi)+unit})};
  return null;
}
const coilKeys=list=>list.map(q=>'<button class="btn'+(q===selCoil()?' on':'')+'" data-motion-coil="'+q.id+'" aria-pressed="'+(q===selCoil())+'">'+q.id+' '+escapeHTML(shortCoil(q))+'<small data-coil-now="'+q.id+'">'+fmt(q.len,1)+' mm</small></button>').join('');
// The springs of the motion, then those that wait for one
function coilHTML(m){
  const mine=m?coilsOf(m,S.coils):[],free=S.coils.filter(q=>q.motion===null),q=selCoil();
  return'<div class="gl-cuts coil-keys">'+coilKeys(mine)+'<button class="btn" data-motion-do="coil">'+t('motion.addCoil')+'</button></div>'
    +(free.length?'<b class="coil-head">'+t('coil.free')+'</b><div class="gl-cuts coil-keys">'+coilKeys(free)+(m?'<button class="btn" data-motion-do="claim">'+t('coil.claim')+'</button>':'')+'</div>':'')
    +(q?coilPanelHTML(q):S.coils.length?noteHTML(t('coil.pick')):'');
}
// The name of what "add" would make move, or '' when it moves already or nothing is picked.
function addName(){const obj=selObj(),inst=sel();if(!obj&&!inst||ownMotion(obj?{objId:obj.id}:{uid:inst.uid}))return'';return obj?objectName(obj):plateLabel(inst);}
export function motionPanelHTML(asking){
  const m=selMotion();
  const list='<div class="gl-cuts">'+S.motions.map(o=>'<button class="btn'+(o===m?' on':'')+'" data-motion-id="'+o.id+'" aria-pressed="'+(o===m)+'">'+escapeHTML(o.name)+'</button>').join('')+'<button class="btn" data-motion-do="add">'+(addName()?t('motion.addFor',{0:escapeHTML(addName())}):t('motion.add'))+'</button></div>'
    +(asking?'<p class="note must" role="status">'+t(asking==='pivot'?'motion.askPivot':'motion.askCoil')+'</p>':'');
  if(!m)return list+noteHTML(t('motion.start'))+coilHTML(null);
  const turn=m.kind==='turn',far=MOTION_LIMITS[m.kind],note=motionNote(m);
  return list
    +'<div class="seg" role="group" aria-label="'+t('motion.kind')+'">'+['turn','slide'].map(k=>'<button data-motion-kind="'+k+'" class="'+(k===m.kind?'on':'')+'" aria-pressed="'+(k===m.kind)+'">'+t('motion.'+k)+'</button>').join('')+'</div>'
    +(turn?'<button class="btn" data-motion-do="pivot">'+t(m.pivot?'motion.pivotAgain':'motion.pivotPick')+'</button>':numField('dir',t('motion.dir'),m.dir?fmtDeg(signedDeg(m.dir.deg)):0,1,-180,180))
    +'<div class="grid2">'+numField('min',t(turn?'motion.minTurn':'motion.minSlide'),-m.min||0,turn?1:0.5,0,far)+numField('max',t(turn?'motion.maxTurn':'motion.maxSlide'),m.max,turn?1:0.5,0,far)
    +'</div>'+numField('extra',t('motion.extra'),m.extra,0.5,...MOTION_LIMITS.extra)
    +pickField('grease',t('motion.greaseAll'),S.springTable.oils.map(o=>[o.key,oilName(o)]),m.grease)
    +(note?'<p class="note'+(note.bad?' bad':'')+'">'+note.text+'</p>':'')
    +'<button class="btn danger" data-motion-do="del">'+t('motion.del')+'</button>'+coilHTML(m);
}

/* ---------- use ---------- */
function setMotionField(key,text){
  const m=selMotion(),v=parseFloat(text),far=MOTION_LIMITS[m.kind];
  if(key==='grease'){changeMotion(o=>{o.grease=text;});return;}
  if(!Number.isFinite(v)){refresh();return;}
  const set={min:()=>{m.min=-clamp(v,0,far)||0;},max:()=>{m.max=clamp(v,0,far);},extra:()=>{m.extra=clamp(v,...MOTION_LIMITS.extra);},
    dir:()=>{m.dir={uid:m.dir&&S.instances.some(i=>i.uid===m.dir.uid)?m.dir.uid:movedPlates(m,S.instances)[0].uid,deg:normDeg(v)};}}[key];
  changeMotion(set);
}
// ask(what): the next tap in the view gives the 'pivot' or the place of a 'coil'
export function bindMotionPanel(box,ask){
  bindCoilPanel(box);
  box.addEventListener('change',e=>{const el=e.target.closest('[data-motion]');if(el)setMotionField(el.dataset.motion,el.value);});
  box.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const{motionId,motionCoil,motionKind,motionDo}=b.dataset;
    if(motionId){S.selectedMotionId=Number(motionId);if(selCoil())selectPlate(S.selectedUid);refresh();}
    else if(motionCoil){selectCoil(Number(motionCoil));refresh();}
    else if(motionKind&&motionKind!==selMotion().kind)changeMotion(m=>{
      m.kind=motionKind;const far=motionKind==='slide'?4:20;m.min=m.min?-far:0;m.max=m.max?far:0; // degrees are no millimetres
      if(motionKind==='slide'&&!m.dir)m.dir={uid:movedPlates(m,S.instances)[0].uid,deg:0};
      resetEnds(m);
    });
    else if(motionDo)({add:addMotion,pivot:()=>ask('pivot'),coil:()=>ask('coil'),
      claim:()=>changeMotion(claimAll),
      del:()=>{pushHistory();S.motions=S.motions.filter(m=>m.id!==S.selectedMotionId);S.selectedMotionId=S.motions.at(-1)?.id??null;refresh();}})[motionDo]();
  });
}

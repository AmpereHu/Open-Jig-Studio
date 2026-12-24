// Open Jig Studio — the panel of a motion: what moves, how, how far, and its springs. It changes S.motions; the
// movement itself is in the 3D view (motion3d.js), the calculation in motion.js.
import { refresh } from './canvas2d.js';
import { MOTION_LIMITS, coilAt, comesBack, motionModel, movedPlates, openingAt, pressedEnd, restAt, settledMotions } from './motion.js';
import { objectName, plateLabel } from './objects.js';
import { coilName, oilName } from './spring-dialog.js';
import { D2R, S, clamp, escapeHTML, fmt, fmtDeg, normDeg, noteHTML, pushHistory, sel, selObj, signedDeg, toast } from './state.js';
import { listJoin, t } from './i18n.js';

export function selMotion(){return S.motions.find(m=>m.id===S.selectedMotionId)||null;}
export function selMotionCoil(){const m=selMotion();return m&&(m.coils.find(q=>q.id===S.motionCoil)||m.coils[0])||null;}
export function motionOf(uid){return S.motions.find(m=>movedPlates(m,S.instances).some(i=>i.uid===uid))||null;}
export function motionNow(m){return motionModel(m,S.instances,S.springTable);}
// Called first in every refresh: what a deleted plate or object leaves behind goes too, in the same step of undo.
export function settleMotions(){
  if(!S.motions.length)return;
  const s=settledMotions(S.motions,S.instances);if(s.motions===S.motions)return;
  S.motions=s.motions;if(!selMotion())S.selectedMotionId=S.motions.at(-1)?.id??null;
  toast(s.gone.length?t('motion.gone',{0:listJoin(s.gone)}):t('motion.coilsGone',{0:s.coils}));
}
export function changeMotion(change){const m=selMotion();if(!m)return;pushHistory();change(m);refresh();}
// For what is selected; its own motion when it has one.
function addMotion(){
  const obj=selObj(),inst=sel();if(!obj&&!inst){toast(t('motion.pickFirst'));return;}
  const target=obj?{objId:obj.id}:{uid:inst.uid},has=movedPlates({target},S.instances).map(i=>motionOf(i.uid)).find(Boolean);
  if(has){S.selectedMotionId=has.id;refresh();return;}
  if(S.motions.length>=MOTION_LIMITS.motions){toast(t('motion.max',{0:MOTION_LIMITS.motions}));return;}
  pushHistory();
  const m={id:S.motionSeq++,name:(obj?objectName(obj):plateLabel(inst)).slice(0,40),target,kind:'turn',pivot:null,dir:null,min:0,max:20,grease:'none',extra:2,coils:[]};
  S.motions.push(m);S.selectedMotionId=m.id;S.motionCoil=null;refresh();
}
// A spring for the motion in hand, at a point of a plate (its own coordinates).
export function putCoil(inst,p){
  const m=selMotion(),spec=S.springTable.coils[0];if(m.coils.length>=MOTION_LIMITS.coils)return;
  const coil={id:Math.max(0,...m.coils.map(q=>q.id))+1,spec:spec.key,uid:inst.uid,...coilAt(inst,p,spec),moving:'a'},end=pressedEnd(m,coil,S.instances,S.springTable);
  coil.moving=openingAt(inst,p)?'both':end||'a';S.motionCoil=coil.id;
  changeMotion(o=>{o.coils.push(coil);});
  if(!end&&!motionNow(m).problem)toast(t('motion.notPressed'));
}

/* ---------- drawing ---------- */
const numField=(key,label,value,step,lo,hi)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><input type="number" id="mo-'+key+'" data-motion="'+key+'" value="'+value+'" step="'+step+'" min="'+lo+'" max="'+hi+'"></div>';
const pickField=(key,label,items,now)=>'<div class="field"><label for="mo-'+key+'">'+label+'</label><select id="mo-'+key+'" data-motion="'+key+'">'+items.map(([v,text])=>'<option value="'+v+'"'+(v===now?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
// What is wrong or worth knowing: {text, bad}
export function motionNote(m,model=motionNow(m)){
  const unit=m.kind==='turn'?'°':' mm',shown=q=>fmt(m.kind==='turn'?q/D2R:q,1);
  if(model.problem)return{bad:true,text:t(model.problem==='pivot'?m.pivot?'motion.pivotGone':'motion.pivotNone':model.problem==='dir'?'motion.dirGone':'motion.tooShort')};
  if(!m.coils.length)return{text:t('motion.noCoils')};
  const rest=restAt(model);
  if(Math.abs(m.kind==='turn'?rest/D2R:rest)>0.1)return{bad:true,text:t('motion.restsAt',{0:(rest>0?'+':'')+shown(rest)+unit})};
  if(!comesBack(model))return{bad:true,text:t('motion.noReturn')};
  if(model.shut.lo!==null||model.shut.hi!==null)return{text:t('motion.shut',{0:shown(-model.lo)+unit,1:shown(model.hi)+unit})};
  return null;
}
// Without the item number, which the list of types shows; a name given by the user stays as it is.
const shortName=spec=>spec.name||coilName(spec).replace(/ (AO-)?\d+$/,'');
const specOf=q=>S.springTable.coils.find(s=>s.key===q.spec);
function coilHTML(m){
  const q=selMotionCoil(),mixed=q&&m.coils.some(c=>c.spec!==q.spec);
  return '<div class="gl-cuts coil-keys">'+m.coils.map((c,i)=>'<button class="btn'+(c===q?' on':'')+'" data-motion-coil="'+c.id+'" aria-pressed="'+(c===q)+'">'+(i+1)+' '+escapeHTML(shortName(specOf(c)))+'<small data-coil-now="'+c.id+'"></small></button>').join('')
    +(m.coils.length<MOTION_LIMITS.coils?'<button class="btn" data-motion-do="coil">'+t('motion.addCoil')+'</button>':'')+'</div>'
    +(q?'<b class="coil-head">'+t('motion.coilSet',{0:m.coils.indexOf(q)+1})+'</b>':'')
    +(q?pickField('spec',t('motion.spec'),S.springTable.coils.map(s=>[s.key,coilName(s)]),q.spec)
      +(mixed?'<button class="btn" data-motion-do="allCoils">'+t('motion.allCoils',{0:escapeHTML(shortName(specOf(q)))})+'</button>':'')
      +'<div class="grid2">'+numField('len',t('motion.len'),q.len,0.1,...MOTION_LIMITS.len)+numField('deg',t('motion.deg'),fmtDeg(signedDeg(q.deg)),1,-180,180)+numField('x','X (mm)',q.x,0.1,-1000,1000)+numField('y','Y (mm)',q.y,0.1,-1000,1000)+'</div>'
      +'<div class="seg" role="group" aria-label="'+t('motion.press')+'">'+[['both',q.moving==='both'],['one',q.moving!=='both']].map(([k,on])=>'<button data-motion-press="'+k+'" class="'+(on?'on':'')+'" aria-pressed="'+on+'">'+t('motion.press.'+k)+'</button>').join('')+'</div>'
      +'<div class="gl-turns">'+(q.moving==='both'?'':'<button class="btn" data-motion-do="swap">'+t('motion.swap')+'</button>')+'<button class="btn danger" data-motion-do="delCoil">'+t('motion.delCoil')+'</button></div>':'');
}
export function motionPanelHTML(asking){
  const m=selMotion();
  const list='<div class="gl-cuts">'+S.motions.map(o=>'<button class="btn'+(o===m?' on':'')+'" data-motion-id="'+o.id+'" aria-pressed="'+(o===m)+'">'+escapeHTML(o.name)+'</button>').join('')+'<button class="btn" data-motion-do="add">'+t('motion.add')+'</button></div>';
  if(!m)return list+noteHTML(t('motion.start'));
  const turn=m.kind==='turn',far=MOTION_LIMITS[m.kind],note=motionNote(m);
  return list+(asking?'<p class="note must" role="status">'+t(asking==='pivot'?'motion.askPivot':'motion.askCoil')+'</p>':'')
    +'<div class="seg" role="group" aria-label="'+t('motion.kind')+'">'+['turn','slide'].map(k=>'<button data-motion-kind="'+k+'" class="'+(k===m.kind?'on':'')+'" aria-pressed="'+(k===m.kind)+'">'+t('motion.'+k)+'</button>').join('')+'</div>'
    +(turn?'<button class="btn" data-motion-do="pivot">'+t(m.pivot?'motion.pivotAgain':'motion.pivotPick')+'</button>':numField('dir',t('motion.dir'),m.dir?fmtDeg(signedDeg(m.dir.deg)):0,1,-180,180))
    +'<div class="grid2">'+numField('min',t(turn?'motion.minTurn':'motion.minSlide'),-m.min||0,turn?1:0.5,0,far)+numField('max',t(turn?'motion.maxTurn':'motion.maxSlide'),m.max,turn?1:0.5,0,far)
    +'</div>'+numField('extra',t('motion.extra'),m.extra,0.5,...MOTION_LIMITS.extra)
    +pickField('grease',t('motion.greaseAll'),S.springTable.oils.map(o=>[o.key,oilName(o)]),m.grease)
    +coilHTML(m)+(note?'<p class="note'+(note.bad?' bad':'')+'">'+note.text+'</p>':'')
    +'<button class="btn danger" data-motion-do="del">'+t('motion.del')+'</button>';
}

/* ---------- use ---------- */
function setMotionField(key,text){
  const m=selMotion(),q=selMotionCoil(),v=parseFloat(text),far=MOTION_LIMITS[m.kind];
  if(key==='grease'){changeMotion(o=>{o.grease=text;});return;}
  if(key==='spec'){changeMotion(()=>{q.spec=text;});return;}
  if(!Number.isFinite(v)){refresh();return;}
  const set={min:()=>{m.min=-clamp(v,0,far)||0;},max:()=>{m.max=clamp(v,0,far);},extra:()=>{m.extra=clamp(v,...MOTION_LIMITS.extra);},
    dir:()=>{m.dir={uid:m.dir&&S.instances.some(i=>i.uid===m.dir.uid)?m.dir.uid:movedPlates(m,S.instances)[0].uid,deg:normDeg(v)};},
    len:()=>{q.len=clamp(v,...MOTION_LIMITS.len);},deg:()=>{q.deg=normDeg(v);},x:()=>{q.x=clamp(v,-1000,1000);},y:()=>{q.y=clamp(v,-1000,1000);}}[key];
  changeMotion(set);
}
// ask(what): the next tap in the view gives the 'pivot' or the place of a 'coil'
export function bindMotionPanel(box,ask){
  box.addEventListener('change',e=>{const el=e.target.closest('[data-motion]');if(el)setMotionField(el.dataset.motion,el.value);});
  box.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const{motionId,motionCoil,motionKind,motionPress,motionDo}=b.dataset;
    if(motionId){S.selectedMotionId=Number(motionId);S.motionCoil=null;refresh();}
    else if(motionCoil){S.motionCoil=Number(motionCoil);refresh();}
    else if(motionKind&&motionKind!==selMotion().kind)changeMotion(m=>{
      m.kind=motionKind;const far=motionKind==='slide'?4:20;m.min=m.min?-far:0;m.max=m.max?far:0; // degrees are no millimetres
      if(motionKind==='slide'&&!m.dir)m.dir={uid:movedPlates(m,S.instances)[0].uid,deg:0};
    });
    else if(motionPress){
      const q=selMotionCoil();if(motionPress==='both'===(q.moving==='both'))return;
      changeMotion(m=>{q.moving=motionPress==='both'?'both':pressedEnd(m,q,S.instances,S.springTable)||'a';});
    }
    else if(motionDo)({add:addMotion,pivot:()=>ask('pivot'),coil:()=>ask('coil'),
      swap:()=>changeMotion(()=>{const q=selMotionCoil();q.moving=q.moving==='a'?'b':'a';}),
      allCoils:()=>changeMotion(m=>{const{spec}=selMotionCoil();m.coils.forEach(q=>{q.spec=spec;});}),
      delCoil:()=>changeMotion(m=>{m.coils=m.coils.filter(q=>q!==selMotionCoil());S.motionCoil=null;}),
      del:()=>{pushHistory();S.motions=S.motions.filter(m=>m.id!==S.selectedMotionId);S.selectedMotionId=S.motions.at(-1)?.id??null;refresh();}})[motionDo]();
  });
}

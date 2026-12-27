// Open Jig Studio — the dialog of the spring values: what the app comes with, changed by the user when the real
// parts differ. S.springTable is what this design uses and goes into its project file; S.springMine is what the
// user changed, kept in this browser for every new design (spring-specs.js).
import { refresh } from './canvas2d.js';
import { COILS_MAX, COIL_LIMITS, OIL_LIMITS, changedMine, coilOrigin, coilProblem, defaultTable, isBuiltCoil, oilOrigin, sameTable, tableFrom } from './spring-specs.js';
import { $, $$, S, bindModal, escapeHTML, pushHistory, toast } from './state.js';
import { t } from './i18n.js';

const SPRING_STORE='open-jig-studio-springs';
let springsKept='null'; // what the browser holds, as text
const flexUses=key=>S.corner.flex.on&&[S.corner.flex.front,S.corner.flex.rear].some(q=>q.spec===key);
export function coilName(coil){return coil.name||t('coil.'+coil.key);}
export function oilName(oil){return oil.name||t('oil.'+oil.key);}
// Called on every refresh, so that undo and redo are kept too.
export function keepSprings(){
  const text=JSON.stringify(S.springMine);if(text===springsKept)return;
  springsKept=text;
  try{localStorage.setItem(SPRING_STORE,text);}catch(e){/* storage blocked: this visit only */}
}

/* ---------- drawing ---------- */
const FIELD_KEYS=['free','od','end','wire','solid','rate'];
let coilOpen='black'; // key of the spring whose values are shown
function valueField(id,label,value,origin,attrs){
  return '<div class="field"><label for="'+id+'">'+label+' <span class="origin '+origin+'">'+t('coilSpec.'+origin)+'</span></label><input type="number" id="'+id+'" step="any" value="'+value+'" '+attrs+'></div>';
}
function renderSprings(){
  const table=S.springTable,coil=table.coils.find(q=>q.key===coilOpen)||table.coils[0];coilOpen=coil.key;
  const built=isBuiltCoil(coil.key),other=!sameTable(table,tableFrom(S.springMine));
  $('#springBody').innerHTML='<p class="disc-lead">'+t('coilSpec.lead')+'</p>'
    +(other?'<div class="spec-row"><p>'+t('coilSpec.other')+'</p><button class="btn" id="springMine">'+t('coilSpec.useMine')+'</button></div>':'')
    +'<h3>'+t('coilSpec.coils')+'</h3><div class="spec-list">'+table.coils.map(q=>'<button class="btn'+(q===coil?' on':'')+'" data-coil-key="'+q.key+'" aria-pressed="'+(q===coil)+'"><i style="background:'+q.color+'"></i>'+escapeHTML(coilName(q))+'</button>').join('')
    +'<button class="btn" id="springAdd"'+(table.coils.length>=COILS_MAX?' disabled':'')+'>'+t('coilSpec.add')+'</button></div>'
    +'<div class="grid2"><div class="field"><label for="specName">'+t('coilSpec.name')+'</label><input type="text" id="specName" maxlength="40" value="'+escapeHTML(coilName(coil))+'"></div>'
    +'<div class="field"><label for="specShape">'+t('coilSpec.shape')+'</label><select id="specShape">'+['straight','barrel'].map(s=>'<option value="'+s+'"'+(s===coil.shape?' selected':'')+'>'+t('coilSpec.'+s)+'</option>').join('')+'</select></div>'
    +FIELD_KEYS.map(f=>valueField('spec-'+f,t('coilSpec.'+f),coil[f],coilOrigin(coil,f),'data-spec="'+f+'" min="'+COIL_LIMITS[f][0]+'" max="'+COIL_LIMITS[f][1]+'"')).join('')
    +'<div class="field"><label for="specColor">'+t('coilSpec.color')+'</label><input type="color" id="specColor" value="'+coil.color+'"></div></div>'
    +'<button class="btn" id="specReset">'+t(built?'coilSpec.reset':'coilSpec.del')+'</button>'
    +'<h3>'+t('coilSpec.oils')+'</h3><div class="grid2">'+table.oils.map(o=>valueField('oil-'+o.key,escapeHTML(oilName(o)),o.c,oilOrigin(o),'data-oil="'+o.key+'" min="'+OIL_LIMITS[0]+'" max="'+OIL_LIMITS[1]+'"')).join('')+'</div>'
    +'<button class="btn" id="oilReset">'+t('coilSpec.resetOils')+'</button>';
  bindSprings(coil,built);
}

/* ---------- changes ---------- */
function commitSprings(table,mine,focus){
  pushHistory();S.springTable=table;S.springMine=mine;refresh();renderSprings();
  const el=focus&&document.getElementById(focus);if(el)el.focus();
}
function setCoil(coil,field,value,focus){
  const next={...coil,[field]:value},bad=coilProblem(next);
  if(bad){toast(t('coilSpec.range',{0:t('coilSpec.'+bad.field),1:bad.lo,2:bad.hi}));renderSprings();return;}
  if(coil[field]===value)return;
  // a spring of the user's own is kept whole, of the others only what differs
  const mine=changedMine(S.springMine,'coils',coil.key,field,value);
  if(!isBuiltCoil(coil.key))mine.coils[coil.key]=next;
  commitSprings({...S.springTable,coils:S.springTable.coils.map(q=>q===coil?next:q)},mine,focus);
}
function bindSprings(coil,built){
  const table=S.springTable;
  $$('[data-coil-key]').forEach(b=>b.onclick=()=>{coilOpen=b.dataset.coilKey;renderSprings();$('[data-coil-key="'+coilOpen+'"]').focus();});
  $$('[data-spec]').forEach(el=>el.onchange=()=>setCoil(coil,el.dataset.spec,parseFloat(el.value),el.id));
  $('#specName').onchange=e=>{const name=e.target.value.trim();setCoil(coil,'name',built&&name===t('coil.'+coil.key)?'':name||coilName(coil),'specName');};
  $('#specShape').onchange=e=>setCoil(coil,'shape',e.target.value,'specShape');
  $('#specColor').onchange=e=>setCoil(coil,'color',e.target.value,'specColor');
  $('#springAdd').onclick=()=>{
    const key='own'+Math.random().toString(36).slice(2,10),own={...coil,key,name:t('coilSpec.copyOf',{0:coilName(coil)}).slice(0,40)};
    const mine=changedMine(S.springMine,'coils',key,'key',key);mine.coils[key]=own;coilOpen=key;
    commitSprings({...table,coils:[...table.coils,own]},mine,'specName');
  };
  $('#specReset').onclick=()=>{
    const mine=changedMine(S.springMine,'coils',coil.key,null);
    if(built){commitSprings({...table,coils:table.coils.map(q=>q===coil?defaultTable().coils.find(d=>d.key===coil.key):q)},mine,'specReset');return;}
    const user=S.coils.find(q=>q.spec===coil.key);
    if(user){toast(t('coilSpec.used',{0:t('motion.coilNo',{0:user.id})}));return;}
    if(flexUses(coil.key)){toast(t('coilSpec.used',{0:t('flex.title')}));return;}
    coilOpen='black';commitSprings({...table,coils:table.coils.filter(q=>q!==coil)},mine,'springAdd');
  };
  $$('[data-oil]').forEach(el=>el.onchange=()=>{
    const c=parseFloat(el.value),key=el.dataset.oil;
    if(!(c>=OIL_LIMITS[0]&&c<=OIL_LIMITS[1])){toast(t('coilSpec.range',{0:t('coilSpec.c'),1:OIL_LIMITS[0],2:OIL_LIMITS[1]}));renderSprings();return;}
    commitSprings({...table,oils:table.oils.map(o=>o.key===key?{...o,c}:o)},changedMine(S.springMine,'oils',key,'c',c),el.id);
  });
  $('#oilReset').onclick=()=>commitSprings({...table,oils:defaultTable().oils},{coils:{...S.springMine?.coils},oils:{}},'oilReset');
  const own=$('#springMine');
  if(own)own.onclick=()=>{ // springs that only this project has stay while it uses them
    const next=tableFrom(S.springMine),used=table.coils.filter(q=>!next.coils.some(n=>n.key===q.key)&&(S.coils.some(k=>k.spec===q.key)||flexUses(q.key)));
    commitSprings({...next,coils:[...next.coils,...used]},S.springMine,'springAdd');
  };
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initSpringDialog(){
  try{springsKept=localStorage.getItem(SPRING_STORE)||'null';S.springMine=JSON.parse(springsKept);}catch(e){S.springMine=null;}
  S.springTable=tableFrom(S.springMine);
  bindModal([$('#glMotionSpecs'),$('#motionSpecs')],$('#springOverlay'),$('#springClose'),renderSprings);
}

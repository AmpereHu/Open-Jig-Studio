// Open Jig Studio — groups: objects and single plates picked, moved, turned and copied as one. S.groups holds
// {id, name, rot}, like S.objects. An object is in a group through obj.grpId; a plate through that of its object,
// or inst.grpId when it is in none. A group only matters for picking and moving, not for motions, cuts or STL.
import { BRAKE_MAX } from './brake-shape.js';
import { refresh } from './canvas2d.js';
import { cloneJSON } from './geometry.js';
import { listJoin, t } from './i18n.js';
import { MOTION_LIMITS, movedPlates } from './motion.js';
import { flattenBlocks, layerBlocks, objectName, plateLabel, shiftPlates } from './objects.js';
import { SCREW } from './screws.js';
import { plainCoil } from './coils.js';
import { $, $$, S, escapeHTML, fixSelection, fmt, groupPlates, grpOf, objectPlates, pushHistory, sel, selGroup, selObj, selectGroup, selectObject, selectPlate, toast } from './state.js';

export const GROUP_LIMITS={plates:200,objects:200,rollers:100}; // what a project file takes
export function groupName(grp){return grp.name||t('grp.001');}
export function pickedName(){const grp=selGroup(),obj=selObj(),inst=sel();return grp?groupName(grp):obj?objectName(obj):inst?plateLabel(inst):'';}

/* ---------- members ----------
   A member is written as a key: o<id> an object, p<uid> a plate that is in none. */
const memberOf=key=>key[0]==='o'?S.objects.find(o=>o.id===Number(key.slice(1))):S.instances.find(i=>i.uid===Number(key.slice(1)));
const memberName=key=>key[0]==='o'?objectName(memberOf(key)):plateLabel(memberOf(key));
const memberPlates=key=>key[0]==='o'?objectPlates(Number(key.slice(1))):[memberOf(key)];
// id null: those that are in no group. The highest first, as in the list of layers.
export function groupMembers(id){
  return layerBlocks().reverse().filter(b=>b.grpId===id).flatMap(b=>b.objId===null?b.plates.map(p=>'p'+p.uid):['o'+b.objId]);
}
export function assignMembers(keys,id){keys.forEach(k=>{memberOf(k).grpId=id;});S.instances=flattenBlocks(layerBlocks());fixSelection();}
export function createGroup(keys,name){
  const grp={id:S.grpSeq++,name:'',rot:0};grp.name=(name||t('grp.002',{0:grp.id})).slice(0,40);
  S.groups.push(grp);assignMembers(keys,grp.id);return grp;
}

/* ---------- picking ---------- */
// What a tap on a plate picks with the move tool: the group; a member once something in that group is picked; the
// plate itself only when it is the picked one. deeper: a double tap, one level further down.
export function tapPick(inst,deeper=false){
  const id=grpOf(inst),picked=sel(),obj=selObj(),here=picked?grpOf(picked):obj?obj.grpId??null:null,inside=id===null||here===id,whole=(inst.objId??null)!==null;
  if(deeper)return id!==null&&S.selectedGroupId===id&&whole?['object',inst.objId]:['plate',inst.uid];
  if(inst.uid===S.selectedUid)return['plate',inst.uid];
  return!inside?['group',id]:whole?['object',inst.objId]:['plate',inst.uid];
}
export function pickAs([kind,id]){if(kind==='group')selectGroup(id);else if(kind==='object')selectObject(id);else selectPlate(id);}
export function platesOf([kind,id]){return kind==='group'?groupPlates(id):kind==='object'?objectPlates(id):S.instances.filter(i=>i.uid===id);}

/* ---------- mirrored ---------- */
// Seen in a mirror clockwise is anticlockwise: the travel of what turns changes ends.
export function mirrorTurns(plates){
  S.motions.forEach(m=>{
    const moved=m.kind==='turn'?movedPlates(m,S.instances):[];
    if(moved.length&&moved.every(i=>plates.includes(i)))[m.min,m.max]=[0-m.max,0-m.min];
  });
}
// The screws that go through these plates alone.
function screwsWithin(plates){return S.screws.filter(s=>s.holes.every(h=>plates.some(i=>i.uid===h.uid)));}
// With the stack upside down up is down: for what tips, and for springs that stand.
export function turnTiltsOver(plates){
  S.motions.filter(m=>m.kind==='tilt'&&movedPlates(m,S.instances).every(i=>plates.includes(i))).forEach(m=>{[m.min,m.max]=[0-m.max,0-m.min];if(m.pivot?.rise)m.pivot.rise=-m.pivot.rise;});
  S.coils.forEach(q=>{if(q.stand&&plates.some(i=>i.uid===q.uid))q.stand=q.stand==='up'?'down':'up';});
}
export function turnScrewsOver(plates){screwsWithin(plates).forEach(s=>{s.head=s.head==='bottom'?'top':'bottom';});}

/* ---------- copy ---------- */
/* A second set that moves by itself: plates, rollers, springs, screws and motions, those that need nothing from
   outside of the group. {grp}, or {over: names of what there would be too much of} and nothing is changed. before: called
   when it can be done, before anything changes. */
export function duplicateGroup(grp,before=()=>{}){
  const plates=groupPlates(grp.id),has=uid=>plates.some(i=>i.uid===uid),objs=S.objects.filter(o=>o.grpId===grp.id);
  const rollers=S.rollers.filter(r=>has(r.uid)),coils=S.coils.filter(q=>has(q.uid)),screws=screwsWithin(plates),brakes=S.brakes.filter(b=>has(b.uid));
  const motions=S.motions.filter(m=>movedPlates(m,S.instances).every(i=>plates.includes(i))&&[m.pivot,m.dir].every(p=>!p||has(p.uid)));
  const over=[['grp.plates',S.instances,plates,GROUP_LIMITS.plates],['grp.objects',S.objects,objs,GROUP_LIMITS.objects],['grp.rollers',S.rollers,rollers,GROUP_LIMITS.rollers],['grp.coils',S.coils,coils,MOTION_LIMITS.all],['grp.motions',S.motions,motions,MOTION_LIMITS.motions],['grp.screws',S.screws,screws,SCREW.max],['grp.brakes',S.brakes,brakes,BRAKE_MAX]]
    .filter(([,all,more,max])=>all.length+more.length>max).map(([key,,,max])=>t(key,{0:max}));
  if(over.length)return{over};
  before();
  const copy={id:S.grpSeq++,name:t('object.025',{0:groupName(grp)}).slice(0,40),rot:grp.rot||0};S.groups.push(copy);
  const fresh=(list,seq)=>new Map(list.map(x=>[x.uid??x.id,S[seq]++]));
  const uid=fresh(plates,'uidSeq'),oid=new Map(objs.map(o=>[o.id,S.objSeq++])),mid=new Map(motions.map(m=>[m.id,S.motionSeq++])),at=p=>p&&{...p,uid:uid.get(p.uid)};
  S.objects.push(...objs.map(o=>({...o,id:oid.get(o.id),grpId:copy.id})));
  const made=plates.map(i=>({...cloneJSON(i),uid:uid.get(i.uid),objId:oid.get(i.objId)??null,grpId:(i.objId??null)===null?copy.id:null}));
  shiftPlates(made,6,-6);S.instances=flattenBlocks(layerBlocks([...S.instances,...made]));
  S.rollers.push(...rollers.map(r=>({...r,id:S.rollerSeq++,uid:uid.get(r.uid)})));
  S.brakes.push(...brakes.map(b=>({...cloneJSON(b),id:S.brakeSeq++,uid:uid.get(b.uid)})));
  S.motions.push(...motions.map(m=>({...cloneJSON(m),id:mid.get(m.id),target:m.target.objId!==undefined?{objId:oid.get(m.target.objId)}:{uid:uid.get(m.target.uid)},pivot:at(m.pivot),dir:at(m.dir)})));
  S.coils.push(...coils.map(q=>({...plainCoil(q),id:S.coilSeq++,uid:uid.get(q.uid),motion:mid.get(q.motion)??null,...q.tongue&&q.tongue.at.every(o=>has(o.uid))?{tongue:{...cloneJSON(q.tongue),at:q.tongue.at.map(o=>({...cloneJSON(o),uid:uid.get(o.uid)}))}}:{}})));
  S.screws.push(...screws.map(s=>({...s,id:S.screwSeq++,holes:s.holes.map(at)})));
  selectGroup(copy.id);return{grp:copy};
}

/* ---------- panel ---------- */
export function memberListHTML(grp){
  const free=groupMembers(null);
  return'<div class="field"><label>'+t('grp.003')+'</label><div class="obj-plates">'
    +groupMembers(grp.id).map(k=>'<div class="obj-plate"><button class="btn" data-member="'+k+'">'+escapeHTML(memberName(k))+' <small>'+t('object.006',{0:memberPlates(k).length})+' · Z '+fmt(Math.min(...memberPlates(k).map(i=>i.z)),1)+'</small></button>'
      +'<button class="btn" data-obj-out="'+k+'" aria-label="'+t('grp.004')+'" title="'+t('grp.004')+'">✕</button></div>').join('')
    +(free.length?'<select id="grpAdd" aria-label="'+t('grp.005')+'"><option value="">'+t('grp.005')+'</option>'+free.map(k=>'<option value="'+k+'">'+escapeHTML(memberName(k))+'</option>').join('')+'</select>':'')
    +'</div></div>';
}
export function bindMemberList(grp){
  $$('#selBody [data-member]').forEach(b=>b.onclick=()=>{pickAs([b.dataset.member[0]==='o'?'object':'plate',Number(b.dataset.member.slice(1))]);refresh();});
  $$('#selBody [data-obj-out]').forEach(b=>b.onclick=()=>{const k=b.dataset.objOut,name=memberName(k);pushHistory();assignMembers([k],null);refresh();toast(t('grp.006',{0:name}));});
  if($('#grpAdd'))$('#grpAdd').onchange=e=>{if(!e.target.value)return;pushHistory();assignMembers([e.target.value],grp.id);refresh();toast(t('object.019',{0:groupName(grp)}));};
}
// The group of an object or of a plate that is in none.
export function groupFieldHTML(key){
  const id=memberOf(key).grpId??null;
  return'<div class="field"><label for="grpField">'+t('grp.001')+'</label><select id="grpField"><option value="">'+t('grp.007')+'</option>'
    +S.groups.map(g=>'<option value="'+g.id+'"'+(g.id===id?' selected':'')+'>'+escapeHTML(groupName(g))+'</option>').join('')+'<option value="new">'+t('grp.008')+'</option></select></div>';
}
export function bindGroupField(key){
  const el=$('#grpField');if(!el)return;
  el.onchange=()=>{
    const v=el.value;pushHistory();
    if(v==='new')toast(t('grp.009',{0:groupName(createGroup([key])),1:1}));else assignMembers([key],v?Number(v):null);
    refresh();
  };
}
// Below the list of layers: everything that is in no group, once there are objects to join.
export function groupAllHTML(){const n=groupMembers(null);return n.length>1&&n.some(k=>k[0]==='o')?'<button class="btn" id="groupAll">'+t('grp.010',{0:n.length})+'</button>':'';}
export function bindGroupAll(){
  const b=$('#groupAll');if(!b)return;
  b.onclick=()=>{const keys=groupMembers(null);pushHistory();const grp=createGroup(keys);selectGroup(grp.id);refresh();toast(t('grp.009',{0:groupName(grp),1:keys.length}));};
}
export function copyGroup(grp){
  const{over}=duplicateGroup(grp,pushHistory);
  if(over){toast(t('grp.011',{0:listJoin(over)}));return;}
  refresh();toast(t('object.023',{0:groupName(grp)}));
}
export function ungroup(grp){
  const keys=groupMembers(grp.id),name=groupName(grp);pushHistory();
  pickAs([keys[0][0]==='o'?'object':'plate',Number(keys[0].slice(1))]);assignMembers(keys,null);refresh();toast(t('grp.012',{0:name}));
}

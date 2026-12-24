// Open Jig Studio — a cut that fits the chassis and can be changed later.
// inst.diff keeps the plate as it was before that cut (from), the cut itself (cut: {line, marks}: an outline loop
// and the drill items that came with it), what it was worked out from (params, place: clear3d.js) and everything
// done to the plate since (steps: what was put in, not what came out). Changing the cut runs all of it again from
// the start. Whatever changes the outline, holes or openings of a plate has to call recordStep().
//   {kind: 'design', lines, springs, cutouts, marks}   guide lines and the openings that went in with them
//   {kind: 'edge', planes, lines}                      cut along the reference line
//   {kind: 'paste', items, reverse}                    copied from another plate, in the coordinates of this one
//   {kind: 'tongue', poly, off}                       a strip for a spring put on, or taken off again
//   {kind: 'delHole', at: [x, y, r]}, {kind: 'delSlot', poly}
import { cloneJSON, drilledHoles } from './geometry.js';
import { cutByPlanes, cutPlate, designCut, fitsChassis } from './guide-lines.js';
import { pastedPlate, planCopy } from './plate-items.js';
import { bakeInto, drillHoles, polyOverlapArea, springShapeLabel } from './slots.js';
import { S, centroid, fmt } from './state.js';
import { growPlate, shavePlate } from './tongues.js';
import { t } from './i18n.js';

const DIFF_FROM=['outline','holes','slots','curves','cuts','drilled','isJig','template','machiningNotes'];
const DIFF_SAME=0.01; // mm; a hole this close is the same one

export function diffSource(inst){return cloneJSON(Object.fromEntries(DIFF_FROM.map(k=>[k,inst[k]??null])));}
export function recordStep(inst,step){if(inst.diff)inst.diff.steps.push(cloneJSON(step));}
// The openings of pend that went in, left: those that did not.
export function openingsDone(pend,left){return Object.fromEntries(['springs','cutouts','marks'].map(k=>[k,pend[k].filter(q=>!left[k].includes(q))]));}

/* ---------- names ---------- */
const at=(x,y)=>'('+fmt(x,1)+', '+fmt(y,1)+')';
function openingText(kind,q){
  if(kind==='springs')return springShapeLabel(q.shape)+' '+at(q.cx,q.cy);
  if(kind==='cutouts')return t('slots.040')+' '+at(...centroid(q.pts));
  return q.type==='drill'?t('slots.034')+fmt(q.dia,1)+(drillHoles(q).length>1?' ×'+drillHoles(q).length:'')+' '+at(q.x,q.y):t('slots.035')+' '+at(q.x,q.y);
}
const lineText=line=>line.kind==='loop'?t(fitsChassis(line)?'clear.type':'guide.loopType'):t('diff.line')+' '+at(...centroid(line.pts));

/* ---------- running it again ---------- */
/* The plate that from, cut and steps make: {plate, failed, steps}. failed: what no longer fits, {key, step: its
   number (0: the cut itself), text}; plate is then what the rest makes. skip: keys to leave out; steps: what was
   done, without them. pose: {flip}, which a template needs. Nothing of S changes. */
export function runDiff(from,cut,steps,skip=new Set(),pose={}){
  let plate={...cloneJSON(from),srcId:'',jigName:'',flip:!!pose.flip};
  const failed=[],kept=[],fail=(key,step,text)=>failed.push({key,step,text});
  const design=(s,name,step)=>{
    const key=(kind,q)=>name+kind+s[kind].indexOf(q),did={kind:'design'};
    ['lines','springs','cutouts','marks'].forEach(k=>{did[k]=s[k].filter(q=>!skip.has(key(k,q)));});
    let lines=did.lines.map((line,i)=>({...line,id:i+1})),c=lines.length?designCut(plate,lines):null;
    if(c){
      const all=c.pieces.length!==1||c.area<5,bad=c.invalid.length?lines.filter(l=>c.invalid.includes(l.id)):all?lines:[];
      bad.forEach(l=>fail(key('lines',did.lines[l.id-1]),step,lineText(l)+(c.pieces.length>1?t('punct.clauseSep')+t('diff.splits'):'')));
      if(bad.length){lines=lines.filter(l=>!bad.includes(l));c=lines.length?designCut(plate,lines):null;if(c&&(c.invalid.length||c.pieces.length!==1))c=null;}
    }
    const pend={springs:did.springs,cutouts:did.cutouts,marks:did.marks};let left;
    if(c){const got=cutPlate(plate,lines,pend,c);plate=got.jigs[0];left=got.done.left;}
    else left=bakeInto(plate,pend).left;
    ['springs','cutouts','marks'].forEach(k=>left[k].forEach(q=>fail(key(k,q),step,openingText(k,q))));
    plate.isJig=true;
    return did.lines.length+did.springs.length+did.cutouts.length+did.marks.length?did:null;
  };
  const redo={
    design,
    edge(s,name,step){
      if(skip.has(name))return null;
      const got=cutByPlanes(plate,s.planes,s.lines);
      if(got)plate=got.plate;else fail(name,step,t('diff.line'));
      return s;
    },
    paste(s,name,step){
      const items=s.items.filter((q,i)=>!skip.has(name+i));if(!items.length)return null;
      const plan=planCopy(plate,items.map((q,i)=>({...q,key:String(i)})),plate,'center',s.reverse),split=plan.cut&&plan.pieces.length>1;
      plan.items.forEach((q,i)=>{if(q.status==='bad'||split&&q.line)fail(name+s.items.indexOf(items[i]),step,q.hole?t('slots.034')+fmt(q.hole[2]*2,1)+' '+at(...q.hole):q.poly?t('slots.040')+' '+at(...centroid(q.poly)):lineText(q.line)+(split?t('punct.clauseSep')+t('diff.splits'):''));});
      if(split)return s;
      plate=pastedPlate(plate,plan);
      return{...s,items};
    },
    tongue(s,name,step){
      if(skip.has(name))return null;
      const got=(s.off?shavePlate:growPlate)(plate,s.poly);if(got)Object.assign(plate,got);else fail(name,step,t('tongue.title')+' '+at(...centroid(s.poly)));
      return s;
    },
    delHole(s){
      const i=plate.holes.findIndex(h=>Math.hypot(h[0]-s.at[0],h[1]-s.at[1])<DIFF_SAME&&Math.abs(h[2]-s.at[2])<DIFF_SAME);
      if(i>=0){plate.holes.splice(i,1);if(plate.drilled)plate.drilled=drilledHoles(plate.holes,plate.slots,plate.drilled);} // else the cut took it
      return s;
    },
    delSlot(s,name,step){
      if(skip.has(name))return null;
      const same=plate.slots.findIndex(p=>p.length===s.poly.length&&p.every(a=>s.poly.some(b=>Math.hypot(a[0]-b[0],a[1]-b[1])<DIFF_SAME)));
      if(same>=0)plate.slots.splice(same,1);
      else if(plate.slots.some(p=>polyOverlapArea(p,s.poly)))fail(name,step,t('diff.delSlot')+' '+at(...centroid(s.poly)));
      return s;
    }
  };
  if(cut)design({lines:[cut.line],springs:[],cutouts:[],marks:cut.marks},'cut:',0);
  steps.forEach((s,i)=>{const done=redo[s.kind](s,i+':',i+1);if(done)kept.push(done);});
  return{plate,failed,steps:kept};
}
// Is the plate what its steps make of it? Not when something changed it without a record: it cannot be worked out anew then.
const intactMemo={key:null,result:false};
export function diffIntact(inst){
  if(!inst.diff)return false;
  const{from,cut,steps}=inst.diff,key=[inst.outline,inst.holes,inst.slots,from,cut,steps,inst.holes.length,inst.slots.length,steps.length,inst.flip];
  if(!intactMemo.key||key.some((v,i)=>v!==intactMemo.key[i])){
    const{plate,failed}=runDiff(from,cut,steps,new Set(),inst),near=(a,b)=>Array.isArray(a)?Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>near(v,b[i])):Math.abs(a-b)<1e-4;
    intactMemo.key=key;intactMemo.result=!failed.length&&['outline','holes','slots'].every(k=>near(plate[k],inst[k]));
  }
  return intactMemo.result;
}

/* ---------- the plate itself ---------- */
const sameHole=(holes,h)=>h?holes.findIndex(q=>Math.hypot(q[0]-h[0],q[1]-h[1])<DIFF_SAME&&Math.abs(q[2]-h[2])<DIFF_SAME):-1;
// The rollers of the plate that have no hole in what is to replace it.
export function lostRollers(inst,plate){return S.rollers.filter(r=>r.uid===inst.uid&&sameHole(plate.holes,inst.holes[r.holeIdx])<0);}
// The plate gets the geometry of another one; whatever refers to its holes by number follows them, or lets go.
export function replacePlate(inst,plate){
  const fix=v=>{if(v===null||v===undefined)return v;const i=sameHole(plate.holes,inst.holes[v]);return i<0?null:i;};
  S.rollers=S.rollers.filter(r=>{if(r.uid!==inst.uid)return true;const i=fix(r.holeIdx);if(i===null)return false;r.holeIdx=i;return true;});
  if(!S.rollers.some(r=>r.id===S.selectedRollerId))S.selectedRollerId=null;
  if(S.auxForUid===inst.uid)[...S.auxLines,...S.springSlots].forEach(q=>{q.datumIdx=fix(q.datumIdx);});
  if(S.refForUid===inst.uid){S.datumHole=null;S.holePick=[];}
  DIFF_FROM.forEach(k=>{inst[k]=cloneJSON(plate[k]??null);});
}

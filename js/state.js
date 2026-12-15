// Open Jig Studio — shared state, geometry helpers, history, instance factory.
// All mutable app state lives on S so modules share live values without circular-binding issues.
import { PLATES } from './data/plates.js';

export const S = {
  locale: 'zh-TW',
  toastTimer: null,
  instances: [],
  selectedUid: null,
  uidSeq: 1,
  jig: null,            // legacy field kept for project-file compatibility; always null
  auxLines: [],         // jig-design guide lines, plate-local mm
  auxSeq: 1,
  selectedAuxId: null,
  auxForUid: null,
  springSlots: [],      // pending spring slots (plate-local mm), target = auxForUid
  springSeq: 1,
  selectedSpringId: null,
  cutouts: [],          // pending polygon cutouts {id,pts}, plate-local mm
  cutoutSeq: 1,
  selectedCutoutId: null,
  cutoutPicking: false,
  cutoutDraft: [],      // in-progress polygon points
  machines: [],         // drill/chamfer annotations {id,type,x,y,dia}
  machineSeq: 1,
  selectedMachineId: null,
  jigSet: {name:'',pieces:[]}, // multi-piece jig set
  rollers: [],
  rollerSeq: 1,
  selectedRollerId: null,
  rollerSize: 19,
  rollerHover: null,
  measures: [],
  measureSeq: 1,
  selectedMeasureId: null,
  measureDraft: [],
  measureHover: null,
  pieceSeq: 1,
  projectMeta: {name:'',createdAt:null,modifiedAt:null,notes:''},
  tool: 'move',
  snapOn: true,
  frameOn: true,
  undoStack: [],
  redoStack: [],
  view: {scale:3.2,ox:0,oy:0},
  snapPoint: null,
  weavePattern: null,
  drag: null,
  pinch: null,
  nudgeStep: 0.5,
  cutDir: 'right',
  holeDia: 2,
  holeMode: 'add', // new-hole tool: 'add' holes or 'delete' holes / slots
  holeDelHover: null, // {kind:'hole'|'slot', idx} under the pointer in delete mode
  refLine: null,
  removeSign: 1,
  refForUid: null,
  cutMode: 'design',
  datumHole: null,
  holePick: [],
  lastNest: null,
  dragDepth: 0,
  gl: null,
  currentTheme: 'slate',
  discLastFocus: null,
  discOpen: false,
};
// Late-bound callbacks registered by feature modules (avoids import cycles at evaluation time).
export const hooks = { refresh: ()=>{}, localeChange: ()=>{} };
// Group values are stored data (project files); display via groupLabelKey().
export const GROUP_KEYS = { '前':'group.front', '後':'group.rear', '側':'group.side', '其他':'group.other' };
export function groupLabelKey(g){ return GROUP_KEYS[g] || 'group.other'; }
export const $ = s => document.querySelector(s);
export const $$ = s => Array.from(document.querySelectorAll(s));
// Round to d decimals (default 2) and format; DXF writers rely on d=3 keeping 3 real decimals.
export const fmt = (n,d=2) => { const f=10**d; return (Math.round(n*f)/f).toFixed(d); };
// True when a key event comes from a text field, so global shortcuts must not fire.
export function isTypingTarget(el){return !!el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.isContentEditable);}
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const D2R=Math.PI/180;

export function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(S.toastTimer);S.toastTimer=setTimeout(()=>t.classList.remove('show'),2600);}

/* ---------- geometry helpers ---------- */
export function plateById(id){return PLATES.find(p=>String(p.id)===String(id));}
// Returns an i18n key; display via t(category(p)).
export function category(p){ if(p.w>=90) return 'category.wide'; if(p.h<=8) return 'category.long'; if(p.w<50) return 'category.small'; return 'category.medium'; }
export function polyArea(pts){let a=0;for(let i=0;i<pts.length;i++){const [x1,y1]=pts[i],[x2,y2]=pts[(i+1)%pts.length];a+=x1*y2-x2*y1;}return a/2;}
export function bboxOf(pts){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const[x,y]of pts){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}return{x0,y0,x1,y1,w:x1-x0,h:y1-y0};}
export function pointInPoly(x,y,pts){let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const[xi,yi]=pts[i],[xj,yj]=pts[j];if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi))inside=!inside;}return inside;}
export function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}

/* ---------- history (undo/redo snapshots) ---------- */
export function snapshot(){return JSON.stringify({instances:S.instances,jig:S.jig,selectedUid:S.selectedUid,uidSeq:S.uidSeq,auxLines:S.auxLines,auxSeq:S.auxSeq,selectedAuxId:S.selectedAuxId,auxForUid:S.auxForUid,springSlots:S.springSlots,springSeq:S.springSeq,selectedSpringId:S.selectedSpringId,cutouts:S.cutouts,cutoutSeq:S.cutoutSeq,selectedCutoutId:S.selectedCutoutId,machines:S.machines,machineSeq:S.machineSeq,selectedMachineId:S.selectedMachineId,jigSet:S.jigSet,pieceSeq:S.pieceSeq,rollers:S.rollers,rollerSeq:S.rollerSeq,selectedRollerId:S.selectedRollerId,measures:S.measures,measureSeq:S.measureSeq,selectedMeasureId:S.selectedMeasureId});}
export function pushHistory(){S.undoStack.push(snapshot());if(S.undoStack.length>60)S.undoStack.shift();S.redoStack=[];syncUndoBtns();}
export function restore(json){
  const data=JSON.parse(json);
  S.instances=data.instances||[];S.jig=data.jig||null;S.selectedUid=data.selectedUid;S.uidSeq=data.uidSeq||S.instances.reduce((m,i)=>Math.max(m,i.uid||0),0)+1;
    S.auxLines=data.auxLines||[];S.auxSeq=data.auxSeq||S.auxLines.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedAuxId=data.selectedAuxId??null;S.auxForUid=data.auxForUid??null;
    S.springSlots=data.springSlots||[];S.springSeq=data.springSeq||S.springSlots.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedSpringId=data.selectedSpringId??null;
    S.cutouts=data.cutouts||[];S.cutoutSeq=data.cutoutSeq||S.cutouts.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedCutoutId=data.selectedCutoutId??null;
    S.machines=data.machines||[];S.machineSeq=data.machineSeq||S.machines.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedMachineId=data.selectedMachineId??null;
    S.jigSet=data.jigSet&&Array.isArray(data.jigSet.pieces)?data.jigSet:{name:'',pieces:[]};
    S.pieceSeq=data.pieceSeq||S.jigSet.pieces.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.rollers=Array.isArray(data.rollers)?data.rollers:[];
    S.rollerSeq=data.rollerSeq||S.rollers.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedRollerId=data.selectedRollerId??null;
    S.measures=Array.isArray(data.measures)?data.measures:[];
    S.measureSeq=data.measureSeq||S.measures.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    S.selectedMeasureId=data.selectedMeasureId??null;
  S.cutoutPicking=false;S.cutoutDraft=[];S.measureDraft=[];S.measureHover=null;S.rollerHover=null;
  if(!S.instances.find(i=>i.uid===S.selectedUid))S.selectedUid=S.instances.length?S.instances[S.instances.length-1].uid:null;
  hooks.refresh();
}
export function syncUndoBtns(){$('#undoBtn').disabled=!S.undoStack.length;$('#redoBtn').disabled=!S.redoStack.length;}
$('#undoBtn').onclick=()=>{if(!S.undoStack.length)return;S.redoStack.push(snapshot());restore(S.undoStack.pop());syncUndoBtns();};
$('#redoBtn').onclick=()=>{if(!S.redoStack.length)return;S.undoStack.push(snapshot());restore(S.redoStack.pop());syncUndoBtns();};

export function makeInstance(srcId,opts={}){
  const p=plateById(srcId);
  return {uid:S.uidSeq++,srcId:String(srcId),
    outline:JSON.parse(JSON.stringify(p.outline)),
    holes:JSON.parse(JSON.stringify(p.holes||[])),
    slots:JSON.parse(JSON.stringify(p.slots||[])),
    curves:JSON.parse(JSON.stringify(p.curves||[])),
    x:opts.x||0,y:opts.y||0,rot:opts.rot||0,flip:!!opts.flip,
    thick:opts.thick||1.5,z:opts.z||0,group:opts.group||'其他',visible:true,isJig:!!opts.isJig,jigName:opts.jigName||'',
    machiningNotes:opts.machiningNotes?JSON.parse(JSON.stringify(opts.machiningNotes)):[]};
}
export function sel(){return S.instances.find(i=>i.uid===S.selectedUid)||null;}
export function xform(inst,pt){ // local -> world (sx is used by the adjustable jig width)
  let[x,y]=pt; x*=inst.sx||1; if(inst.flip)x=-x;
  const c=Math.cos(inst.rot*D2R),s=Math.sin(inst.rot*D2R);
  return [inst.x+x*c-y*s, inst.y+x*s+y*c];
}
export function invXform(inst,pt){ // world -> local
  const dx=pt[0]-inst.x,dy=pt[1]-inst.y;
  const c=Math.cos(-inst.rot*D2R),s=Math.sin(-inst.rot*D2R);
  let x=dx*c-dy*s, y=dx*s+dy*c; if(inst.flip)x=-x; x/=inst.sx||1;
  return [x,y];
}
export function worldOutline(inst){return inst.outline.map(p=>xform(inst,p));}
export function instArea(inst){
  let a=Math.abs(polyArea(inst.outline));
  inst.holes.forEach(h=>{a-=Math.PI*h[2]*h[2];});
  inst.slots.forEach(s=>{a-=Math.abs(polyArea(s));});
  return Math.max(a,0);
}


// Open Jig Studio — screws that hold plates together: which holes lie over each other, and what becomes of a screw
// when a plate goes away. Neither the page nor S is touched. S.screws: {id, kind: 'fixed' | 'axle', head: 'top' | 'bottom', holes: [{uid, x, y}], len: its length in mm when
// it was chosen, one of SCREW_LONG}; without len it is the shortest that fits (screwLong()). holes are
// centres in the coordinates of their plates. A fixed screw makes one body of its plates; about an axle they can turn.
import { cutHoles } from './geometry.js';
import { clamp, xform } from './state.js';

export const SCREW_SIZE={head:{r:1.9,h:1.5},nut:{r:2.3,h:1.6},tip:0.6}; // of an M2 screw, mm; tip: how far it comes out of its nut while its length is not known
export const SCREW_LONG=[5,6,8,10,12,15,20,25,30,40]; // mm under the head: the 2 mm screws TAMIYA sells for Mini 4WD (items 95233, 15233, 15407, 15508); there is none of 35
export const SCREW={max:200,reach:0.3}; // reach: how far apart (mm) the centres of holes may lie
const cutHoleAt=(inst,x,y)=>cutHoles(inst.holes,inst.slots).find(h=>Math.hypot(h[0]-x,h[1]-y)<0.05);
// The holes that lie over each other at a point of the board, one of each plate: [{uid, x, y}]. An opening is no hole.
export function alignedHoles(plates,at){
  return plates.flatMap(i=>{
    let best=null;
    cutHoles(i.holes,i.slots).forEach(h=>{const p=xform(i,h),d=Math.hypot(p[0]-at[0],p[1]-at[1]);if(d<=SCREW.reach&&(!best||d<best.d))best={d,uid:i.uid,x:h[0],y:h[1]};});
    return best?[{uid:best.uid,x:best.x,y:best.y}]:[];
  });
}
// Where a screw is on the board, or null while its holes do not lie over each other: it then holds nothing.
export function screwAt(screw,plates){
  const pts=screw.holes.map(h=>{const i=plates.find(p=>p.uid===h.uid);return i&&xform(i,[h.x,h.y]);});
  return pts.length>1&&pts.every(p=>p&&Math.hypot(p[0]-pts[0][0],p[1]-pts[0][1])<=SCREW.reach)?pts[0]:null;
}
/* The length of a screw, from the carbon plates it goes through and what lies between them, not from the printed jigs:
   {stack: mm from head to nut, need: the least length, through the whole nut, auto: the shortest there is, or null, len: the
   one it has, or null, tip: how far it comes out of the nut, negative when it is too short}. null: a plate is missing. */
export function screwLong(screw,plates){
  const on=screw.holes.map(h=>plates.find(p=>p.uid===h.uid));if(!on.length||!on.every(Boolean))return null;
  const mm=v=>Math.round(v*1000)/1000,stack=mm(Math.max(...on.map(i=>i.z+i.thick))-Math.min(...on.map(i=>i.z))),need=mm(stack+SCREW_SIZE.nut.h);
  const auto=SCREW_LONG.find(v=>v>=need)??null,len=screw.len??auto;
  return{stack,need,auto,len,tip:len===null?SCREW_SIZE.tip:mm(len-need)};
}
// How far the screw comes out of the nut in a drawing: one that is too short ends inside of it, or before.
export function screwTip(screw,plates){return Math.max(-SCREW_SIZE.nut.h,screwLong(screw,plates)?.tip??SCREW_SIZE.tip);}
// How many of each length there are: [[length, or null when none is long enough, number]], short ones first.
export function screwCounts(screws,plates){
  const n=new Map();screws.forEach(s=>{const q=screwLong(s,plates);if(q)n.set(q.len,(n.get(q.len)||0)+1);});
  return[...n].sort((a,b)=>(a[0]??Infinity)-(b[0]??Infinity));
}
// The screws without the holes that went: {screws, lost: numbers of those left with fewer than two plates}. The same list when nothing changed.
export function settledScrews(screws,plates){
  const lost=[];let same=true;
  const kept=screws.flatMap(s=>{
    const holes=s.holes.filter(h=>{const i=plates.find(p=>p.uid===h.uid);return i&&cutHoleAt(i,h.x,h.y);});
    if(holes.length===s.holes.length)return[s];
    same=false;if(holes.length<2){lost.push(s.id);return[];}
    return[{...s,holes}];
  });
  return{screws:same?screws:kept,lost};
}
// The screws of a file; lost gets the numbers of those that cannot be used.
export function cleanScrews(raw,plates,lost=[]){
  const out=[];
  (Array.isArray(raw)?raw:[]).slice(0,SCREW.max).forEach((s,k)=>{
    const holes=[];
    (Array.isArray(s?.holes)?s.holes:[]).slice(0,SCREW.max).forEach(h=>{
      const uid=Number(h?.uid),x=Number(h?.x),y=Number(h?.y),i=plates.find(p=>p.uid===uid);
      if(i&&!holes.some(o=>o.uid===uid)&&Number.isFinite(x)&&Number.isFinite(y)&&cutHoleAt(i,clamp(x,-1000,1000),clamp(y,-1000,1000)))holes.push({uid,x,y});
    });
    if(holes.length<2){lost.push(Number(s?.id)||k+1);return;}
    out.push({id:Number.isInteger(s.id)&&s.id>0&&!out.some(o=>o.id===s.id)?s.id:0,kind:s.kind==='axle'?'axle':'fixed',head:s.head==='bottom'?'bottom':'top',holes,...(SCREW_LONG.includes(s.len)?{len:s.len}:{})});
  });
  let next=Math.max(0,...out.map(s=>s.id));out.forEach(s=>{if(!s.id)s.id=++next;});
  return out;
}

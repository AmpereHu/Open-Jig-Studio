// Open Jig Studio — what the build guide (build-guide.js) says: which plate of the library each part comes from and
// where it lies on it, what has to be cut, which parts share a plate, and in what order everything goes together.
// Neither the page nor S is touched.
import { circlePoly, cutHoles, pointInPolyInclusive, polyEdgeDist, polyMinDist, polygonDifferenceLoops, polygonIntersectionLoops, simplifyCollinear } from './geometry.js';
import { SCREW_SIZE, screwAt } from './screws.js';
import { bboxOf, centroid, plateById, polyArea, xform } from './state.js';

export const BUILD={same:0.06,kerf:1,lost:0.2,seg:3}; // mm: on the edge of the plate; least room for the saw between two parts; the share of a part that may lie outside of its plate; the shortest side that gets its length
const areaOf=loops=>loops.reduce((n,l)=>n+Math.abs(polyArea(l)),0),moved=(pts,d)=>pts.map(p=>[p[0]+d[0],p[1]+d[1]]);
const overlap=(a,b)=>areaOf(polygonIntersectionLoops(a,b)),holeNear=(holes,h,e=BUILD.same)=>holes.find(o=>Math.hypot(o[0]-h[0],o[1]-h[1])<e);

/* ---------- a part and its plate ---------- */
/* Where a part lies on its plate of the library: {src, d: from the coordinates of the part to those of the plate,
   outside: mm² that the plate does not have}, or null for a shape that is not from there. A plate cut into several
   pieces has its origin moved, so its holes, or else its corners, are laid over those of the library. */
export function placeOnSource(inst){
  const src=plateById(inst.srcId);if(!src)return null;
  const own=inst.holes.filter(h=>!holeNear(inst.drilled||[],h)),fits=d=>own.filter(h=>holeNear(src.holes,[h[0]+d[0],h[1]+d[1]])).length;
  const tries=[[0,0],...own.length?src.holes.map(s=>[s[0]-own[0][0],s[1]-own[0][1]]):inst.outline.slice(0,8).flatMap(p=>src.outline.map(s=>[s[0]-p[0],s[1]-p[1]]))];
  const a=bboxOf(inst.outline),b=bboxOf(src.outline),far=5;let best=null; // far: mm a tongue may reach out of the plate
  for(const d of tries){
    if(a.x0+d[0]<b.x0-far||a.y0+d[1]<b.y0-far||a.x1+d[0]>b.x1+far||a.y1+d[1]>b.y1+far)continue;
    if(own.length&&fits(d)<own.length)continue;
    const outside=areaOf(polygonDifferenceLoops(moved(inst.outline,d),[src.outline]));
    // holes at an even pitch fit in several places: the right one has the most of its sides on the edge of the plate
    const off=cutRuns(moved(inst.outline,d),src.outline).reduce((n,r)=>n+r.length,0);
    if(!best||outside<best.outside-0.01||outside<best.outside+0.01&&off<best.off-0.01)best={src,d,outside,off};
    if(outside<0.01&&(off<0.01||!d[0]&&!d[1]))break;
  }
  return best&&best.outside<=BUILD.lost*Math.abs(polyArea(inst.outline))?best:null;
}
/* The strokes of the saw: the runs of an outline that are not the edge of the plate, [{pts, closed, length, sides:
   the straight ones [{a, b, long}]}]. */
export function cutRuns(outline,edge){
  const pts=simplifyCollinear(outline),n=pts.length,on=pts.map((a,i)=>{const b=pts[(i+1)%n];return[0,0.25,0.5,0.75,1].every(f=>polyEdgeDist(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,edge)<BUILD.same);});
  const runs=[],make=(from,count)=>{
    const p=Array.from({length:count+1},(_,k)=>pts[(from+k)%n]),sides=[];let length=0;
    for(let k=1;k<p.length;k++){const long=Math.hypot(p[k][0]-p[k-1][0],p[k][1]-p[k-1][1]);length+=long;if(long>=BUILD.seg)sides.push({a:p[k-1],b:p[k],long});}
    if(length>=0.5)runs.push({pts:p,closed:count===n,length,sides});
  };
  if(on.every(v=>!v)){make(0,n);return runs;}
  for(let i=0;i<n;i++)if(!on[i]&&on[(i+n-1)%n]){let c=1;while(!on[(i+c)%n])c++;make(i,c);}
  return runs;
}
const twoNear=(holes,p)=>holes.map(h=>({h,d:Math.hypot(h[0]-p[0],h[1]-p[1])})).sort((a,b)=>a.d-b.d).slice(0,2);
/* Everything there is to do to one plate, in the coordinates of the library plate (of the part itself without one):
   {inst, src, d, outside, edge: the plate before, outline, holes: those it had and keeps, runs, drills, slots: new ones,
   box, plain: nothing to do}. A run has near, the hole next to it; drills and slots have the two holes next to them. */
export function partPlan(inst){
  const at=placeOnSource(inst),d=at?at.d:[0,0],edge=at?at.src.outline:inst.outline,outline=moved(inst.outline,d);
  const holes=cutHoles(inst.holes,inst.slots).map(h=>[h[0]+d[0],h[1]+d[1],h[2]]),made=at?h=>!holeNear(at.src.holes,h):h=>!!holeNear(inst.drilled||[],[h[0]-d[0],h[1]-d[1]]);
  const stock=holes.filter(h=>!made(h)),had=at?at.src.slots||[]:inst.slots;
  const slots=inst.slots.map(s=>moved(s,d)).filter(s=>!had.some(o=>Math.abs(areaOf([o])-areaOf([s]))<0.05&&Math.hypot(centroid(o)[0]-centroid(s)[0],centroid(o)[1]-centroid(s)[1])<BUILD.same));
  const runs=at?cutRuns(outline,edge).map(r=>{const near=stock.map(h=>({h,d:Math.min(...r.pts.slice(1).map((b,k)=>polyEdgeDist(h[0],h[1],[r.pts[k],b])))})).sort((a,b)=>a.d-b.d)[0]||null;return{...r,near};}):[];
  const drills=holes.filter(made).map(h=>({h,near:twoNear(stock,h)})),cuts=slots.map(poly=>{const b=bboxOf(poly),c=[(b.x0+b.x1)/2,(b.y0+b.y1)/2];return{poly,c,w:b.w,h:b.h,near:twoNear(stock,c)};});
  return{inst,src:at?at.src:null,d,outside:at?at.outside:0,edge,outline,holes:stock,runs,drills,slots:cuts,box:bboxOf(outline),plain:!runs.length&&!drills.length&&!cuts.length};
}
/* The plates to buy: parts of the same plate and thickness that lie clear of each other come from one.
   [{srcId, thick, src, parts}], largest part first; a part whose place is not known takes a plate of its own. */
export function sharePlates(parts){
  const out=[];
  parts.slice().sort((a,b)=>Math.abs(polyArea(b.outline))-Math.abs(polyArea(a.outline))).forEach(p=>{
    const{srcId,thick}=p.inst,room=out.find(o=>p.src&&o.src&&o.srcId===srcId&&o.thick===thick&&o.parts.every(q=>overlap(p.outline,q.outline)<1e-3&&polyMinDist(p.outline,q.outline)>=BUILD.kerf-1e-6));
    if(room)room.parts.push(p);else out.push({srcId,thick,src:p.src,parts:[p]});
  });
  return out.sort((a,b)=>String(a.srcId).localeCompare(String(b.srcId),'en',{numeric:true}));
}

/* ---------- putting it together ---------- */
/* The order in which the plates go together: {units: [uids], steps: [{unit, uids, screws: to put in now, before: those whose
   lower end is out of reach later, coils, motions}]}. Plates that fixed screws hold are put together first, unless a
   plate of another unit lies between them; units go on from below. */
export function buildOrder(plates,screws,coils=[],motions=[],bodies=new Map()){
  const shape=new Map(plates.map(i=>[i.uid,i.outline.map(p=>xform(i,p))])),of=uid=>plates.find(i=>i.uid===uid),top=i=>i.z+i.thick,memo=new Map();
  const over=(a,b)=>{const k=a.uid<b.uid?a.uid+' '+b.uid:b.uid+' '+a.uid;if(!memo.has(k))memo.set(k,overlap(shape.get(a.uid),shape.get(b.uid))>0.5);return memo.get(k);};
  const live=screws.map(s=>({s,at:screwAt(s,plates),on:s.holes.map(h=>of(h.uid)).filter(Boolean)})).filter(q=>q.at&&q.on.length>1);
  const lowest=u=>Math.min(...u.map(i=>i.z)),size=u=>u.reduce((n,i)=>n+Math.abs(polyArea(i.outline)),0);
  // held together by themselves
  const up=new Map(plates.map(i=>[i.uid,i.uid])),root=k=>{while(up.get(k)!==k)k=up.get(k);return k;};
  live.filter(q=>q.s.kind==='fixed').forEach(({at,on})=>{
    const lo=Math.min(...on.map(i=>i.z)),hi=Math.max(...on.map(top));
    if(plates.some(f=>!on.includes(f)&&f.z>lo+1e-6&&top(f)<hi-1e-6&&pointInPolyInclusive(at[0],at[1],shape.get(f.uid))))return;
    on.slice(1).forEach(i=>up.set(root(i.uid),root(on[0].uid)));
  });
  let units=[...new Set(plates.map(i=>root(i.uid)))].map(r=>plates.filter(i=>root(i.uid)===r));
  const open=u=>!plates.some(r=>!u.includes(r)&&u.some(p=>p.z<r.z-1e-6&&over(p,r))&&u.some(q=>q.z>r.z+1e-6&&over(q,r)));
  units=units.flatMap(u=>u.length<2||open(u)?[u]:u.map(i=>[i]));
  // from below; units that lie over each other both ways come apart
  let order=[];
  for(;;){
    const left=units.slice();order=[];
    while(left.length){
      const free=left.filter(u=>!left.some(v=>v!==u&&u.some(p=>v.some(q=>p.z>q.z+1e-6&&over(p,q)))));if(!free.length)break;
      const next=free.sort((a,b)=>lowest(a)-lowest(b)||size(b)-size(a))[0];order.push(next);left.splice(left.indexOf(next),1);
    }
    if(!left.length)break;
    const wide=left.filter(u=>u.length>1).sort((a,b)=>b.length-a.length)[0];if(!wide){order.push(...left);break;}
    units=units.flatMap(u=>u===wide?u.map(i=>[i]):[u]);
  }
  const stepOf=uid=>order.findIndex(u=>u.some(i=>i.uid===uid)),last=uids=>Math.max(...uids.map(stepOf));
  const steps=order.map((u,k)=>({unit:k,uids:u.slice().sort((a,b)=>a.z-b.z).map(i=>i.uid),inner:[],screws:[],before:[],coils:[],motions:[]}));
  live.forEach(({s,at,on})=>{
    const k=last(on.map(i=>i.uid)),inside=on.every(i=>order[k].includes(i));steps[k][inside?'inner':'screws'].push(s.id);
    // what goes in from below has to be in before its lowest plate lies on one that covers it
    const low=on.reduce((a,b)=>b.z<a.z?b:a),j=stepOf(low.uid),r=(s.head==='bottom'?SCREW_SIZE.head:SCREW_SIZE.nut).r,ring=circlePoly(at[0],at[1],r);
    if(!inside&&order.slice(0,j).flat().some(f=>top(f)<=low.z+1e-6&&areaOf(polygonIntersectionLoops(ring,shape.get(f.uid)))>0.1))steps[j].before.push(s.id);
  });
  coils.forEach(q=>{
    const uids=[...new Set([q.uid,...(q.tongue?q.tongue.at.map(o=>o.uid):bodies.get(q.motion)||[])])].filter(of);if(uids.length)steps[last(uids)].coils.push(q.id);
  });
  motions.forEach(m=>{const uids=[...(bodies.get(m.id)||[]),m.pivot?.uid,m.dir?.uid].filter(u=>u!==undefined&&of(u));if(uids.length)steps[last(uids)].motions.push(m.id);});
  return{units:order.map(u=>u.map(i=>i.uid)),steps};
}

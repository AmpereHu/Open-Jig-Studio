// Open Jig Studio — tongues that hold a spring: thin strips that grow from the edge of a plate into each end of the
// spring, so that it cannot fall out. Neither the page nor S is touched.
// coil.tongue: {w, l: width and length (mm), auto: the size follows the spring, was: where the spring was, at: [{uid, end,
// add: [loops]}]}; add is the material a plate got, in its own coordinates, which is also what is taken off again.
import { circlePoly, cleanPoly, pointInPolyInclusive, polyEdgeDist, polygonIntersectionLoops, regionLoops } from './geometry.js';
import { coilEnds, movedPoint } from './motion.js';
import { invXform, polyArea, xform } from './state.js';

export const TONGUE={w:[1,6],l:[1,20]};
const SLIP=0.15,TIPS=0.6,BEHIND=0.8,BEYOND=1.5,ROOT=0.5,SPAN=0.35,WIDE=0.5,HOLD=0.7; // mm: room to the coil, between two tips; how far the wall may lie inside or beyond the end of the spring; depth of the root. Of the length and the inner width: the usual size. HOLD: the part of the root that has to be in the plate
const hit=(a,b)=>polygonIntersectionLoops(a,b).some(l=>Math.abs(polyArea(l))>1e-4),down=v=>Math.floor(v*10+1e-6)/10;

/* ---------- a plate ---------- */
/* {outline, slots} of the plate with a strip more, or null when that would close an opening off, split it or leave
   the plate in pieces. Openings it does not meet stay the same arrays. */
export function growPlate({outline,slots},poly){return remade(outline,slots,poly,true);}
export function shavePlate({outline,slots},poly){return remade(outline,slots,poly,false);}
function remade(outline,slots,poly,more){
  const reach=s=>more?hit(s,poly):hit(s,poly)||poly.some(p=>polyEdgeDist(p[0],p[1],s)<0.02);
  const met=slots.filter(reach),loops=regionLoops([outline,...met,poly].map(cleanPoly),([o,...f])=>{const on=f.pop();return more?on||o&&!f.some(Boolean):o&&!f.some(Boolean)&&!on;}).filter(l=>Math.abs(polyArea(l))>1e-3);
  const outer=loops.filter(l=>polyArea(l)>0),holes=loops.filter(l=>polyArea(l)<0).map(l=>l.slice().reverse());
  if(outer.length!==1||holes.length!==met.length)return null;
  const same=Math.abs(polyArea(outer[0])-Math.abs(polyArea(outline)))<1e-6;let k=0;
  return{outline:same?outline:outer[0].map(tidy),slots:slots.map(s=>met.includes(s)?holes[k++].map(tidy):s)};
}
const tidy=p=>p.map(v=>Math.round(v*1e5)/1e5);

/* ---------- one tongue ---------- */
// How far from the middle of the spring the way out along d meets the material of the plate, or null.
function wallAt(plate,c,d,half){
  const solid=t=>{const x=c[0]+d[0]*t,y=c[1]+d[1]*t;return pointInPolyInclusive(x,y,plate.outline)&&!plate.slots.some(s=>pointInPolyInclusive(x,y,s,-1e-7));};
  if(solid(0))return null;
  for(let t=0;t<=half+BEYOND;t+=0.1)if(solid(t)){let a=t-0.1,b=t;for(let i=0;i<20;i++){const m=(a+b)/2;if(solid(m))b=m;else a=m;}return b>=half-BEHIND?b:null;}
  return null;
}
// From root (distance along d) to tip, with round corners at the tip.
function strip(c,d,root,tip,w){
  const r=Math.min(0.5,w/4),n=[-d[1],d[0]],h=w/2,pts=[[root,-h],[root,h]];
  for(let i=0;i<=4;i++){const a=i*Math.PI/8;pts.push([tip+r-r*Math.sin(a),h-r+r*Math.cos(a)]);}
  for(let i=4;i>=0;i--){const a=i*Math.PI/8;pts.push([tip+r-r*Math.sin(a),-h+r-r*Math.cos(a)]);}
  const out=pts.map(([t,s])=>tidy([c[0]+d[0]*t+n[0]*s,c[1]+d[1]*t+n[1]*s]));return polyArea(out)<0?out.reverse():out;
}
const onBoard=(plate,poly)=>poly.map(p=>xform(plate,p));
/* Tongues for a spring, on plates that have none of it yet: at both ends, from every layer of plates that has an edge
   there and passes through the spring; without such a layer, one for each end from whatever plate there is.
   plates: those in view; spec: of the spring; body: uids of the plates that move with its motion, or null without one;
   model: the motion (motion.js), or null; short: length (mm) of the spring where it is pressed most.
   size: {w, l} wanted, or null for the usual one.
   {problem: 'wall' | 'thin' | 'short'}, or {rise, w, l, max: {w, l}, at: [{uid, end, add}], plates: Map of uid to {outline,
   slots}, steps: [{uid, poly}] for growPlate(), missing: the end of each tongue that could not be made, why}. rise: the height of the spring, changed only when its ends need it. */
export function planTongues(coil,spec,plates,{body=null,model=null,short=spec.solid},size=null){
  const own=plates.find(i=>i.uid===coil.uid),ends=coilEnds(coil),mid=xform(own,[coil.x,coil.y]),half=coil.len/2,inner=Math.min(spec.end,spec.od)/2-spec.wire-SLIP,base=own.z+own.thick/2;
  const walls={};
  for(const end of['a','b'])walls[end]=plates.flatMap(plate=>{
    const c=invXform(plate,mid),e=invXform(plate,xform(own,ends[end])),n=Math.hypot(e[0]-c[0],e[1]-c[1])||1,d=[(e[0]-c[0])/n,(e[1]-c[1])/n],t=wallAt(plate,c,d,half);
    return t===null?[]:[{plate,end,c,d,wall:t,z0:plate.z,z1:plate.z+plate.thick}];
  });
  // who may hold which end: with a motion the moving side one and the rest the other, or both of them both
  const moves=w=>body.includes(w.plate.uid),needs=body===null?['a','b'].map(end=>({end,fits:()=>true}))
    :coil.moving==='both'?['a','b'].flatMap(end=>[{end,fits:moves},{end,fits:w=>!moves(w)}]):['a','b'].map(end=>({end,fits:w=>moves(w)===(end===coil.moving)}));
  const off=(w,z)=>Math.max(Math.abs(w.z0-z),Math.abs(w.z1-z)),widest=(w,z)=>2*Math.sqrt(Math.max(0,inner*inner-off(w,z)**2));
  const pickAt=z=>needs.map(({end,fits})=>walls[end].filter(w=>fits(w)&&widest(w,z)>=TONGUE.w[0]).sort((p,q)=>off(p,z)-off(q,z))[0]||null);
  const all=[...walls.a,...walls.b];if(!all.length)return{problem:'wall'};
  // layers with an edge at both ends: each of them holds both ends
  const level=(p,q)=>Math.abs(p.z0-q.z0)<0.02&&Math.abs(p.z1-q.z1)<0.02,near=(end,p)=>walls[end].filter(w=>level(w,p)).sort((v,w)=>v.wall-w.wall)[0];
  const layers=all.filter((w,i)=>all.findIndex(v=>level(v,w))===i).map(w=>[near('a',w),near('b',w)]).filter(l=>l.every(Boolean)),layersAt=z=>layers.filter(([w])=>widest(w,z)>=TONGUE.w[0]);
  const now=base+(coil.rise||0),heights=[now,...all.flatMap(p=>all.map(q=>(Math.min(p.z0,q.z0)+Math.max(p.z1,q.z1))/2))];
  // most layers, then (without one) most ends held and most tongues, then the least change of height
  const wallsAt=z=>{const l=layersAt(z);return l.length?l.flat():[...new Set(pickAt(z).filter(Boolean))];};
  const rate=z=>{const got=wallsAt(z);return[layersAt(z).length,new Set(got.map(w=>w.end)).size,got.length,-Math.abs(z-now)];};
  const best=heights.map(z=>({z,n:rate(z)})).sort((p,q)=>{const k=p.n.findIndex((v,i)=>Math.abs(v-q.n[i])>1e-9);return k<0?0:q.n[k]-p.n[k];})[0];
  if(!best.n[1])return{problem:all.some(w=>needs.some(n=>n.end===w.end&&n.fits(w)))?'thin':'wall'};
  const chosen=wallsAt(best.z),max={w:down(Math.min(TONGUE.w[1],...chosen.map(w=>widest(w,best.z)))),l:down(Math.min(TONGUE.l[1],(short-TIPS)/2))};
  if(max.l<TONGUE.l[0])return{problem:'short'};
  const fit=(k,v)=>Math.min(max[k],Math.max(TONGUE[k][0],Math.round(v*10)/10)),w=fit('w',size?size.w:WIDE*2*(inner+SLIP)),l=fit('l',size?size.l:SPAN*coil.len);
  const made=new Map(),at=[],steps=[],why=new Set(),shape=p=>made.get(p.uid)||p;
  chosen.forEach(q=>{
    const plate={...q.plate,...shape(q.plate)},from=Math.max(half,q.wall),poly=strip(q.c,q.d,q.wall+ROOT,from-l,w),tip=onBoard(plate,poly);
    // most of the root has to lie in the plate; no hole in it
    const solid=p=>pointInPolyInclusive(p[0],p[1],plate.outline)&&!plate.slots.some(s=>pointInPolyInclusive(p[0],p[1],s,-1e-7));
    const root=k=>[q.c[0]+q.d[0]*(q.wall+ROOT)-q.d[1]*w*k,q.c[1]+q.d[1]*(q.wall+ROOT)+q.d[0]*w*k],across=Array.from({length:21},(_,k)=>k/20-0.5);
    if(!solid(root(0))||across.filter(k=>solid(root(k))).length<across.length*HOLD){why.add('wall');return;}
    if(plate.holes.some(h=>hit(poly,circlePoly(h[0],h[1],h[2])))){why.add('hole');return;}
    // another plate at its height, now and at both ends of the travel
    const rides=body!==null&&body.includes(plate.uid),clash=plates.some(o=>{
      if(o.uid===plate.uid||Math.min(o.z+o.thick,q.z1)-Math.max(o.z,q.z0)<0.02)return false;
      const s={...o,...shape(o)},apart=model&&rides!==body.includes(o.uid);
      return[0,...apart?[model.lo,model.hi]:[]].some(v=>{
        const ring=tip.map(p=>invXform(o,v?movedPoint(model,p,rides?v:-v):p)); // seen from the other plate
        return regionLoops([ring,s.outline,...s.slots].map(cleanPoly),([a,b,...f])=>a&&b&&!f.some(Boolean)).some(k=>Math.abs(polyArea(k))>0.01);
      });
    });
    if(clash){why.add('clash');return;}
    const got=growPlate(plate,poly);if(!got){why.add('wall');return;}
    const add=regionLoops([poly,plate.outline,...plate.slots].map(cleanPoly),([a,b,...f])=>a&&!(b&&!f.some(Boolean))).filter(k=>polyArea(k)>1e-3).map(k=>k.map(tidy));
    made.set(plate.uid,got);at.push({uid:plate.uid,end:q.end,add});steps.push({uid:plate.uid,poly});
  });
  const missing=[...chosen.filter(q=>!at.some(o=>o.uid===q.plate.uid&&o.end===q.end)).map(q=>q.end),...['a','b'].filter(end=>!chosen.some(q=>q.end===end))];
  if(!at.length)return{problem:[...why][0]||'wall'};
  return{rise:Math.round((best.z-base)*100)/100+0,w,l,max,at,steps,plates:made,missing,why:[...why][0]||(missing.length?'wall':null)};
}
// Read from a file: null when there is nothing in it.
export function cleanTongue(raw,plates){
  const num=(v,[lo,hi])=>Number.isFinite(Number(v))?Math.min(hi,Math.max(lo,Number(v))):lo,ring=l=>Array.isArray(l)&&l.length>=3&&l.length<=2000&&l.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000));
  const at=(Array.isArray(raw?.at)?raw.at:[]).slice(0,8).filter(q=>q&&plates.some(i=>i.uid===Number(q.uid))&&Array.isArray(q.add)&&q.add.length&&q.add.length<=8&&q.add.every(ring)).map(q=>({uid:Number(q.uid),end:q.end==='b'?'b':'a',add:q.add.map(l=>l.map(p=>[p[0],p[1]]))}));
  return at.length?{w:num(raw.w,TONGUE.w),l:num(raw.l,TONGUE.l),auto:raw.auto!==false,was:String(raw.was||'').slice(0,1000),at}:null;
}

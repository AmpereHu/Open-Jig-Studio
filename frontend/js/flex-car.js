// Open Jig Studio — a chassis cut in three (S.corner.flex) and the weights added to the car (S.corner.ballast), as the
// design has them now: which section each thing rides on, what the sections weigh and how far the car sinks on its
// springs. The calculation is in chassis-flex.js; corner-car.js makes the car of the run from it. Nothing here is changed.
import { flexSag, flexSprings } from './chassis-flex.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { materialAt, sawParts, seatOf, slideRoom, splitsOf } from './chassis-saw.js';
import { chassisHasModel, chassisToWorld, worldToChassis } from './chassis.js';
import { carAxes, carGround, chassisLow } from './corner-car.js';
import { CORNER_LIMITS } from './corner-specs.js';
import { isPocket } from './jig-pocket.js';
import { movedPlates, plateMass } from './motion.js';
import { screwAt } from './screws.js';
import { S, clamp, invXform, pointInPoly, xform } from './state.js';

const RING=3,SPLIT_FIRST=18,SECTION_REST=18; // estimates: mm from an axle to the cut; g of a section with its wheels and without plates
export const FLEX_ENDS=['front','rear']; // their places are the numbers of the sections in corner-sim.js; the middle is −1
// Where the chassis is cut, mm from each axle towards the middle, {front, rear, own: the parts of the model that are a
// section of their own: Map id → end}: as entered, else where the part with that axle ends.
export function flexSplit(axes){
  const{split}=S.corner.flex,own=endParts(axes),pieces=sawnPieces(axes),out={};
  FLEX_ENDS.forEach((end,i)=>{
    // what of the model is that section: its pieces once the chassis is sawn, which leaves nothing to enter
    const of=pieces?pieces.filter(q=>q.seat===end).map(q=>q.mesh):S.chassisPart.parts.filter(p=>own.get(p.id)===end).map(p=>p.mesh),set=pieces?null:split[end];let deep=0;
    if(set===null)of.forEach(({xyz})=>{for(let k=0;k<xyz.length;k+=3)deep=Math.max(deep,axes.base/2-axes.ahead(chassisToWorld([xyz[k]*MESH_UNIT,xyz[k+1]*MESH_UNIT]))*(i?-1:1));});
    out[end]=set??(of.length?Math.round(clamp(deep,...CORNER_LIMITS.flexSplit)*10)/10:SPLIT_FIRST);
  });
  return{...out,own};
}
// The parts of the model that hold an axle each: Map id → end; empty when one part holds both.
function endParts(axes){
  const own=new Map(),ids=[1,-1].map(k=>S.chassisPart.axles.find(a=>axes.ahead(chassisToWorld([0,a.y]))*k>0)?.part);
  if(chassisHasModel()&&ids[0]!==ids[1]&&ids.every(id=>S.chassisPart.parts.some(p=>p.id===id)))FLEX_ENDS.forEach((end,i)=>own.set(ids[i],end));
  return own;
}
/* The pieces of a chassis that is sawn apart (chassis-saw.js) or whose ends are parts of their own, or null for any other: {part, sides, mesh, box, whole, no: from
   the front, auto: the section it lies in, chosen: what the user gave it, or null, seat: the one it goes to, or 'off'}. Without
   axles there is no front: all of it is the middle. */
const sawHeld={parts:null,key:'',list:null,slides:{},high:{key:'',at:new Map()}};
export function sawnPieces(axes=carAxes()){
  const splits=splitsOf(S.chassisCuts),{parts}=S.chassisPart||{};if(!chassisHasModel())return null;
  const key=JSON.stringify(splits);if(sawHeld.parts!==parts||sawHeld.key!==key)Object.assign(sawHeld,{parts,key,list:sawParts(parts,splits),slides:{},high:{key:'',at:new Map()}});
  const own=axes?endParts(axes):new Map();if(!splits.length&&!own.size)return null;
  const reach=q=>{const v=[0,1].flatMap(i=>[2,3].map(j=>axes?axes.ahead(chassisToWorld([q.box[i],q.box[j]])):0));return[Math.min(...v),Math.max(...v)];};
  const all=sawHeld.list.map(q=>{
    const[from,to]=reach(q),mid=(from+to)/2,auto=!axes?'mid':own.get(q.part.id)||(q.whole?Math.abs(mid)<axes.base/2-SPLIT_FIRST:from<=0&&to>=0)?own.get(q.part.id)||'mid':mid>0?'front':'rear',chosen=seatOf(S.chassisSeats,q);
    return{...q,at:mid,auto,chosen,seat:chosen||auto};
  });
  all.forEach(q=>{q.no=1+all.filter(o=>o.part===q.part&&(o.at>q.at+0.01||Math.abs(o.at-q.at)<=0.01&&all.indexOf(o)<all.indexOf(q))).length;});
  const order=q=>parts.indexOf(q.part)*1000+q.no;return all.sort((a,b)=>order(a)-order(b));
}
// What there is of the chassis in view: [{part, mesh, seat: of a sawn one, else null}].
export function chassisBodies(axes=carAxes()){
  const pieces=sawnPieces(axes),list=pieces?pieces.filter(q=>q.seat!=='off'):S.chassisPart.parts.map(part=>({part,mesh:part.mesh,seat:null}));
  return list.filter(q=>!S.chassisHidden.has(q.part.id)&&q.mesh.tri.length);
}
export function sectionBodies(axes,seat){return chassisBodies(axes).filter(q=>q.seat===seat);}
// The plates of a section as slideRoom() takes them, in chassis coordinates.
function sectionPlates(seats,seat){
  const round=(x,y,r)=>Array.from({length:12},(_,k)=>[x+r*Math.cos(k*Math.PI/6),y+r*Math.sin(k*Math.PI/6)]),z=S.chassisPos.z;
  return S.instances.filter(i=>i.visible&&!isPocket(i)&&seats.get(i.uid)===seat).map(i=>({rings:[i.outline,...i.slots,...i.holes.map(h=>round(...h))].map(r=>r.map(p=>worldToChassis(xform(i,p)))),z:[i.z-z,i.z-z+i.thick]}));
}
// How far a section slides up beside the middle, with the plates of both: slideRoom(), or no limit for a chassis that is not sawn.
function sectionSlide(end,axes,seats){
  if(!sawnPieces(axes))return{room:null,gaps:[],rod:null,rods:[]};
  const own=sectionPlates(seats,end),mid=sectionPlates(seats,'mid'),key=JSON.stringify([chassisBodies(axes).map(q=>[q.part.id,q.sides,q.seat]),own,mid]),was=sawHeld.slides[end];if(was?.key===key)return was.slide;
  const slide=slideRoom([...sectionBodies(axes,end).map(q=>q.mesh),...own],[...sectionBodies(axes,'mid').map(q=>q.mesh),...mid]);sawHeld.slides[end]={key,slide};return slide;
}
// The section that a point of the board lies on.
export function flexSectionAt(axes,split,p){const a=axes.ahead(p);return a>axes.base/2-split.front?'front':a<split.rear-axes.base/2?'rear':'mid';}
// The plates in view, those together that screws or motions hold to each other.
function heldTogether(){
  const plates=S.instances.filter(i=>i.visible&&!isPocket(i)),up=new Map(plates.map(i=>[i.uid,i.uid])),root=k=>{while(up.get(k)!==k)k=up.get(k);return k;};
  const tie=uids=>{const all=uids.filter(u=>up.has(u));all.forEach(u=>up.set(root(u),root(all[0])));};
  S.screws.filter(s=>screwAt(s,plates)).forEach(s=>tie(s.holes.map(h=>h.uid)));
  S.motions.forEach(m=>tie([...movedPlates(m,plates).map(i=>i.uid),m.pivot?.uid,m.dir?.uid]));
  return[...new Set(plates.map(i=>root(i.uid)))].map(r=>plates.filter(i=>root(i.uid)===r));
}
/* The weight of the car with what was added to it, or null while the axles are not weighed: {m, added: g, front, rear: g on
   the axles, along: mm ahead of the middle between them, right: mm, high: mm or null}. Without axles only m and added. */
export function carLoads(axes=carAxes()){
  const{front,rear,height,ballast}=S.corner;if(front===null||rear===null)return null;
  const own=front+rear,added=ballast.reduce((n,q)=>n+q.g,0),m=own+added;if(!axes)return{m,added};
  const sum=k=>ballast.reduce((n,q)=>n+q.g*q[k],0),along=(axes.base*(front-rear)/2+sum('along'))/m;
  return{m,added,front:m*(0.5+along/axes.base),rear:m*(0.5-along/axes.base),along,right:sum('right')/m,high:height===null?null:(own*height+sum('high'))/m};
}
/* The sections as they are now, or null without axles: {base: mm between the axles, split, groups: [{plates, auto: the section they lie on, seat: the one
   they ride on}], seats: Map uid → section, ends: {front, rear: {mass: g, auto: the estimate, load: g that its springs carry,
   springs: of flexSprings(), sag: mm, or null while the axles are not weighed, slide: of slideRoom(), shafts: of shaftPlaces()}}, clear: mm under the middle, or null}. */
export function flexFacts(axes=carAxes()){
  if(!axes)return null;
  const F=S.corner.flex,split=flexSplit(axes),groups=heldTogether().map(plates=>{
    const all=plates.map(plateMass),m=all.reduce((n,q)=>n+q.m,0),auto=flexSectionAt(axes,split,[0,1].map(k=>all.reduce((n,q)=>n+q.m*(k?q.y:q.x),0)/m));
    return{plates,m,auto,seat:plates.map(i=>F.seats[i.uid]).find(Boolean)||auto};
  }),seats=new Map(groups.flatMap(g=>g.plates.map(i=>[i.uid,g.seat]))),loads=carLoads(axes),on=q=>ballastSeat(q,axes,split),ends={};
  FLEX_ENDS.forEach(end=>{
    const extra=S.motions.reduce((n,m)=>n+(movedPlates(m,S.instances).some(i=>seats.get(i.uid)===end)?m.extra:0),0),auto=Math.round(SECTION_REST+groups.reduce((n,g)=>n+(g.seat===end?g.m:0),0)+extra),mass=F[end].mass??auto;
    const load=loads?loads[end]-mass-S.corner.ballast.reduce((n,q)=>n+(on(q)===end?q.g:0),0):null;
    const slide=sectionSlide(end,axes,seats),springs=flexSprings(F[end],S.springTable);ends[end]={mass,auto,load,slide,shafts:shaftPlaces(end,axes,split,slide,seats,springs),springs,sag:load===null?null:flexSag(F[end],S.springTable,load)};
  });
  const under=[...chassisLow(axes).filter(p=>(p[3]||flexSectionAt(axes,split,p))==='mid').map(p=>p[2]),...S.instances.filter(i=>seats.get(i.uid)==='mid').map(i=>i.z)];
  return{base:axes.base,split,groups,seats,ends,clear:chassisHasModel()&&under.length?Math.min(...under)-carGround(axes):null};
}
export function ballastSeat(q,axes,split){return q.on||flexSectionAt(axes,split,axes.at(q.along,q.right));}

/* ---------- where the shafts go ---------- */
/* Of one end: {x, y: mm to either side and from the axle towards the middle, spots: [{p: place on the board, low, top: the
   heights that the material reaches there, roof: underside of the middle over the section, or null}], holds: {section, middle:
   there is something of it at every shaft}, long: mm, inside: the spring is on a post of the middle, in a hole of the section
   (else it stands on the section, under a washer), deep: mm that hole has to be, through: that is more than there is}.
   What is there is looked for around the shaft as well, since a chassis often has a hole at the very place.
   A chassis that is not sawn has no material here but that of its plates. */
function shaftPlaces(end,axes,split,slide,seats,springs){
  const own=S.corner.flex[end],sign=end==='front'?1:-1,rod=slide.rod,n=own.n,from=q=>Math.round((axes.base/2-sign*axes.ahead(chassisToWorld(q)))*2)/2;
  const y0=rod?from(rod):Math.max(CORNER_LIMITS.shaftY[0],split[end]-4),x=own.shaftX??(rod?rod[0]:10),y=own.shaftY??Math.round(y0*2)/2;
  const next=n===4&&own.shaftX===null&&own.shaftY===null?slide.rods[1]:null; // with four of them, the second pair of posts
  const across=n===1?[[0,0]]:n===2?[[-x,0],[x,0]]:n===3?[[-x,0],[0,0],[x,0]]:next?[[-x,0],[x,0],[-next[0],sign*(y-from(next))],[next[0],sign*(y-from(next))]]:[[-x,-4],[x,-4],[-x,4],[x,4]],z=S.chassisPos.z,plates=S.instances.filter(i=>i.visible&&!isPocket(i));
  const bodies=JSON.stringify(chassisBodies(axes).map(q=>[q.part.id,q.sides,q.seat])),high=sawHeld.high;if(high.key!==bodies){high.key=bodies;high.at=new Map();}
  const solid=(seat,[cx,cy])=>{const k=seat+cx.toFixed(2)+','+cy.toFixed(2);if(!high.at.has(k))high.at.set(k,materialAt(sectionBodies(axes,seat).map(b=>b.mesh),cx,cy));return high.at.get(k);};
  const heights=(seat,p)=>[...solid(seat,worldToChassis(p)).map(q=>q.map(v=>v+z)),...plates.filter(i=>seats.get(i.uid)===seat&&pointInPoly(...invXform(i,p),i.outline)).map(i=>[i.z,i.z+i.thick])];
  const spots=across.map(([u,v])=>{
    const p=axes.at(sign*(axes.base/2-y)+v,u),around=[[RING,0],[-RING,0],[0,RING],[0,-RING]].map(([dx,dy])=>[p[0]+dx,p[1]+dy]),a=around.map(q=>heights(end,q)),b=around.map(q=>heights('mid',q));
    let roof=null,face=null,under=null; // of the middle that lies over the section, and the section below it
    a.forEach((own,k)=>{ // the lowest at each place, the highest of them all: a post itself hangs lower
      const near=own.flatMap(([lo,hi])=>b[k].filter(([from,to])=>from+to>lo+hi&&from>=hi-0.3).map(([from])=>[from,hi,lo])).reduce((m,q)=>!m||q[0]<m[0]||q[0]===m[0]&&q[1]>m[1]?q:m,null);
      if(near&&(roof===null||near[0]>roof))[roof,face,under]=near;
    });
    const all=[...a,...b,heights(end,p),heights('mid',p)].flat(2),own=a.flat(2),mid=b.flat(2),on=own.length?own:mid;
    return{p,a:own.length>0,b:mid.length>0,low:all.length?Math.min(...all):z,top:on.length?Math.max(...on):z,roof,face,under};
  }),inside=spots.every(q=>q.roof!==null),deep=inside?Math.max(0,...spots.map(q=>springs.len-(q.roof-q.face))):0;
  return{x,y,spots,holds:{section:spots.every(q=>q.a),middle:spots.every(q=>q.b)},long:Math.max(...spots.map(q=>(inside?q.roof:q.top)-q.low)),inside,deep,through:inside&&spots.some(q=>springs.len-(q.roof-q.face)>q.face-q.under-0.5)};
}

// Open Jig Studio — a chassis cut in three (S.corner.flex) and the weights added to the car (S.corner.ballast), as the
// design has them now: which section each thing rides on, what the sections weigh and how far the car sinks on its
// springs. The calculation is in chassis-flex.js; corner-car.js makes the car of the run from it. Nothing here is changed.
import { flexSag, flexSprings } from './chassis-flex.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { chassisHasModel, chassisToWorld } from './chassis.js';
import { carAxes, carGround, chassisLow } from './corner-car.js';
import { CORNER_LIMITS } from './corner-specs.js';
import { isPocket } from './jig-pocket.js';
import { movedPlates, plateMass } from './motion.js';
import { screwAt } from './screws.js';
import { S, clamp } from './state.js';

const SPLIT_FIRST=18,SECTION_REST=18; // estimates: mm from an axle to the cut; g of a section with its wheels and without plates
export const FLEX_ENDS=['front','rear']; // their places are the numbers of the sections in corner-sim.js; the middle is −1
// Where the chassis is cut, mm from each axle towards the middle, {front, rear, own: the parts of the model that are a
// section of their own: Map id → end}: as entered, else where the part with that axle ends.
export function flexSplit(axes){
  const{split}=S.corner.flex,own=new Map(),of=k=>S.chassisPart.axles.find(a=>axes.ahead(chassisToWorld([0,a.y]))*k>0)?.part,ids=[of(1),of(-1)],out={};
  if(chassisHasModel()&&ids[0]!==ids[1])FLEX_ENDS.forEach((end,i)=>{if(S.chassisPart.parts.some(p=>p.id===ids[i]))own.set(ids[i],end);});
  FLEX_ENDS.forEach((end,i)=>{
    const part=own.size===2?S.chassisPart.parts.find(p=>p.id===ids[i]):null;let mm=SPLIT_FIRST;
    if(part&&split[end]===null){let deep=0;const{xyz}=part.mesh;for(let k=0;k<xyz.length;k+=3)deep=Math.max(deep,axes.base/2-axes.ahead(chassisToWorld([xyz[k]*MESH_UNIT,xyz[k+1]*MESH_UNIT]))*(i?-1:1));mm=Math.round(clamp(deep,...CORNER_LIMITS.flexSplit)*10)/10;}
    out[end]=split[end]??mm;
  });
  return{...out,own:own.size===2?own:new Map()};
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
   springs: of flexSprings(), sag: mm, or null while the axles are not weighed}}, clear: mm under the middle, or null}. */
export function flexFacts(axes=carAxes()){
  if(!axes)return null;
  const F=S.corner.flex,split=flexSplit(axes),groups=heldTogether().map(plates=>{
    const all=plates.map(plateMass),m=all.reduce((n,q)=>n+q.m,0),auto=flexSectionAt(axes,split,[0,1].map(k=>all.reduce((n,q)=>n+q.m*(k?q.y:q.x),0)/m));
    return{plates,m,auto,seat:plates.map(i=>F.seats[i.uid]).find(Boolean)||auto};
  }),seats=new Map(groups.flatMap(g=>g.plates.map(i=>[i.uid,g.seat]))),loads=carLoads(axes),on=q=>ballastSeat(q,axes,split),ends={};
  FLEX_ENDS.forEach(end=>{
    const extra=S.motions.reduce((n,m)=>n+(movedPlates(m,S.instances).some(i=>seats.get(i.uid)===end)?m.extra:0),0),auto=Math.round(SECTION_REST+groups.reduce((n,g)=>n+(g.seat===end?g.m:0),0)+extra),mass=F[end].mass??auto;
    const load=loads?loads[end]-mass-S.corner.ballast.reduce((n,q)=>n+(on(q)===end?q.g:0),0):null;
    ends[end]={mass,auto,load,springs:flexSprings(F[end],S.springTable),sag:load===null?null:flexSag(F[end],S.springTable,load)};
  });
  const under=[...chassisLow(axes).filter(p=>flexSectionAt(axes,split,p)==='mid').map(p=>p[2]),...S.instances.filter(i=>seats.get(i.uid)==='mid').map(i=>i.z)];
  return{base:axes.base,split,groups,seats,ends,clear:chassisHasModel()&&under.length?Math.min(...under)-carGround(axes):null};
}
export function ballastSeat(q,axes,split){return q.on||flexSectionAt(axes,split,axes.at(q.along,q.right));}

// Open Jig Studio — the car of the cornering simulation (corner-sim.js) as the design has it now: what the user gave, the
// chassis with its axles, the plates, the rollers and what they move with; or what is still missing.
import { chassisShown, chassisToWorld } from './chassis.js';
import { tireFacing, tirePlaces } from './chassis-tires.js';
import { SPREAD, faceOf, gripOf } from './corner-specs.js';
import { rollerSpans } from './fit-check.js';
import { listJoin, t } from './i18n.js';
import { isPocket } from './jig-pocket.js';
import { linkIds, startLink } from './linkage.js';
import { plateMass, restAt } from './motion.js';
import { linksNow, motionNow } from './motion-panel.js';
import { plateLabel } from './objects.js';
import { rollerName } from './roller-fit.js';
import { S, fmt, worldOutline, xform } from './state.js';

// The hull of some points, anticlockwise: all that can touch a wall.
export function hullOf(pts){
  const p=pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]),half=list=>{const h=[];for(const q of list){while(h.length>1){const a=h.at(-2),b=h.at(-1);if((b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0])<=0)h.pop();else break;}h.push(q);}return h.slice(0,-1);};
  return p.length<3?p:[...half(p),...half(p.reverse())];
}
const roller=r=>{const inst=S.instances.find(i=>i.uid===r.uid),hole=inst&&inst.visible&&!isPocket(inst)&&inst.holes[r.holeIdx];return hole?{r,inst,p:xform(inst,hole)}:null;};
// The rollers that are on a plate in view, each {r, inst, p: place on the board, at: 'frontLeft' …, or null without axles}.
export function cornerRollers(){
  const c=chassisAxes();
  return S.rollers.map(roller).filter(Boolean).map(o=>({...o,at:c?(c.ahead(o.p)>=0?'front':'rear')+(c.right(o.p)>=0?'Right':'Left'):null}));
}
// Where the car is and which way it faces, or null without a chassis with two axles.
function chassisAxes(){
  if(!chassisShown()||S.chassisPart.axles.length!==2)return null;
  const{axles}=S.chassisPart,facing=tireFacing(S.chassisBase.pack,S.chassisPos.rot),[front,rear]=axles.slice().sort((a,b)=>(b.y-a.y)*facing);
  const a=chassisToWorld([0,front.y]),b=chassisToWorld([0,rear.y]),base=Math.hypot(a[0]-b[0],a[1]-b[1]),f=[(a[0]-b[0])/base,(a[1]-b[1])/base],o=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  return{o,f,base,facing,ahead:p=>(p[0]-o[0])*f[0]+(p[1]-o[1])*f[1],right:p=>(p[0]-o[0])*f[1]-(p[1]-o[1])*f[0],
    at:(along,across)=>[o[0]+f[0]*along+f[1]*across,o[1]+f[1]*along-f[0]*across]};
}
/* {missing: texts of what has to be put right first, car: for runCorner(), or null, plates: [{inst, sim, i}] to draw, wheels:
   outlines of the tyres on the board, notes}. */
export function cornerSetup(){
  const C=S.corner,missing=[],axes=chassisAxes(),rollers=cornerRollers(),{track}=S,say=(key,...v)=>{missing.push(t(key,Object.fromEntries(v.map((x,i)=>[i,x]))));};
  if(!chassisShown())say('corner.needChassis');else if(!axes)say('corner.needAxles');
  if(C.front===null||C.rear===null)say('corner.needLoad');
  if(C.speed===null)say('corner.needSpeed');
  if(!rollers.length)say('corner.needRollers');
  if(!track.parts.some(q=>q.kind==='turn'))say('corner.needTurn');
  if(!axes||!rollers.length)return{missing,car:null,plates:[],wheels:[]};
  // the height of the walls counts from the ground
  const{o,f,base,ahead,right,at}=axes,spots=tirePlaces(S.chassisPart.axles,{...S.chassisTires,show:true},axes.facing).map(w=>({p:chassisToWorld([w.x,w.y]),d:w.d,w:w.w,z:w.z+S.chassisPos.z}));
  const ground=Math.min(...spots.map(q=>q.z-q.d/2)),low=(lo,hi)=>hi>ground&&lo<ground+track.wall;
  const used=[],high=[];rollers.forEach(q=>{const[lo,hi]=rollerSpans(q.r,q.inst).wheel,mid=(lo+hi)/2;(mid>ground&&mid<ground+track.wall?used:high).push(q);});
  if(high.length)say('corner.rollerHigh',listJoin(high.map(q=>rollerName(q.r))),track.wall);
  const gone=['frontLeft','frontRight','rearLeft','rearRight'].filter(k=>!used.some(q=>q.at===k));
  if(gone.length)say('corner.needCorners',listJoin(gone.map(k=>t('corner.at.'+k))));
  // what sticks out furthest on each side has to be a roller
  const shown=S.instances.filter(i=>i.visible&&!isPocket(i)),wheels=spots.map(q=>{const a=ahead(q.p),b=right(q.p);return[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>at(a+u*q.d/2,b+v*q.w/2));});
  const parts=[{name:t('chassis.039'),pts:wheels.flat()},{name:t('fit.chassis'),pts:hullOf(S.chassis.outline)},...shown.filter(i=>low(i.z,i.z+i.thick)).map(i=>({name:plateLabel(i),uid:i.uid,pts:hullOf(worldOutline(i))}))];
  const reach=sign=>Math.max(...used.map(q=>sign*right(q.p)+q.r.dia/2));
  if(!gone.length){
    const wide=[-1,1].flatMap(sign=>parts.filter(q=>Math.max(...q.pts.map(p=>sign*right(p)))>reach(sign)).map(q=>q.name));
    if(wide.length)say('corner.notOutermost',listJoin([...new Set(wide)]));
    const across=reach(-1)+reach(1);if(across>=track.width)say('corner.tooWide',fmt(across,1),track.width);
  }
  // rollers on something that moves
  const links=linksNow(),models=new Map(S.motions.map(m=>[m.id,motionNow(m,links)])),sims=[];
  S.motions.filter(m=>links.get(m.id).parent===null).forEach(m=>{
    const ids=linkIds(links,m.id);if(!ids.some(id=>links.get(id).body.some(uid=>used.some(q=>q.r.uid===uid))))return;
    const bad=ids.filter(id=>links.get(id).problem||models.get(id).problem);
    if(bad.length){say('corner.needMotion',listJoin(bad.map(id=>S.motions.find(q=>q.id===id).name)));return;}
    const sim=startLink(m.id,links,models,S.instances,S.motions);sim.q=sim.list.map(b=>restAt(b.model));sims.push(sim);
  });
  const seat=uid=>{for(let g=0;g<sims.length;g++){const i=sims[g].list.findIndex(b=>b.uids.includes(uid));if(i>=0)return{sim:g,i};}return{sim:-1,i:0};};
  const plates=shown.map(inst=>({inst,...seat(inst.uid)}));
  // the masses: what is neither a plate nor added to a motion is spread along the car as its axles carry it
  const fixed=plates.filter(q=>q.sim<0).map(q=>plateMass(q.inst)),moving=sims.flatMap(s=>s.list),light=[...fixed,...moving].reduce((n,q)=>n+q.m,0);
  const m=(C.front??0)+(C.rear??0),rest=m-light;
  if(C.front!==null&&C.rear!==null&&rest<=0.2*m)say('corner.tooLight',fmt(m,0),fmt(light,0));
  const out=missing.length?null:(()=>{
    const cg=at(base*(C.front/m-0.5),0),sum=k=>(m*cg[k]-[...fixed,...moving].reduce((n,q)=>n+q.m*(k?q.y:q.x),0))/rest,p=[sum(0),sum(1)],a=ahead(p),k2=Math.max((base/4)**2,(base/2-a)*(base/2+a));
    const all=[{m:rest,x:p[0],y:p[1],j:rest*k2},...fixed],mass=m-moving.reduce((n,q)=>n+q.m,0),x=all.reduce((n,q)=>n+q.m*q.x,0)/mass,y=all.reduce((n,q)=>n+q.m*q.y,0)/mass;
    return{o,f,body:{m:mass,x,y,j:all.reduce((n,q)=>n+q.j+q.m*((q.x-x)**2+(q.y-y)**2),0)},sims,speed:C.speed*1000,
      tires:spots.map(q=>{const front=ahead(q.p)>0,tire=C.tires[front?'front':'rear'];return{p:q.p,d:q.d,load:C[front?'front':'rear']/2*9810,grip:gripOf(tire),off:tire.grip===null?SPREAD.listed:SPREAD.own};}),
      rollers:used.map(q=>{const face=faceOf(q.r),off=k=>face.own[k]?SPREAD.own:SPREAD.listed;return{id:q.r.id,p:q.p,r:q.r.dia/2,...seat(q.r.uid),bounce:face.bounce,drag:face.drag,off:{bounce:off('bounce'),drag:off('drag')}};}),
      parts:parts.map(q=>({name:q.name,pts:q.pts,...q.uid===undefined?{sim:-1,i:0}:seat(q.uid)}))};
  })();
  return{missing,car:out,plates,wheels};
}
// The whole car on its scales: {m: g, behind: mm from the front axle to its middle of mass}, or null.
export function cornerBalance(){
  const{front,rear}=S.corner,c=chassisAxes();if(front===null||rear===null)return null;
  return{m:front+rear,behind:c?c.base*rear/(front+rear):null};
}

// Open Jig Studio — the car of the cornering simulation (corner-sim.js) as the design has it now: what the user gave, the
// chassis with its axles, the plates, the rollers and what they move with; or what is still missing.
import { chassisHasModel, chassisShown, chassisToWorld } from './chassis.js';
import { tireFacing, tirePlaces } from './chassis-tires.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { brakeCells, brakeGain, brakeGrid, brakeGrip, brakePlace } from './brake-shape.js';
import { brakeName } from './brakes.js';
import { PULL, SPREAD, faceOf, gripOf, reboundOf } from './corner-specs.js';
import { flexModel } from './chassis-flex.js';
import { rollerSpans } from './fit-check.js';
import { FLEX_ENDS, ballastSeat, carLoads, chassisBodies, flexFacts, flexSectionAt } from './flex-car.js';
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
  const c=carAxes();
  return S.rollers.map(roller).filter(Boolean).map(o=>({...o,at:c?(c.ahead(o.p)>=0?'front':'rear')+(c.right(o.p)>=0?'Right':'Left'):null}));
}
// Where the car is and which way it faces, or null without a chassis with two axles.
export function carAxes(){
  if(!chassisShown()||S.chassisPart.axles.length!==2)return null;
  const{axles}=S.chassisPart,facing=tireFacing(S.chassisBase.pack,S.chassisPos.rot),[front,rear]=axles.slice().sort((a,b)=>(b.y-a.y)*facing);
  const a=chassisToWorld([0,front.y]),b=chassisToWorld([0,rear.y]),base=Math.hypot(a[0]-b[0],a[1]-b[1]),f=[(a[0]-b[0])/base,(a[1]-b[1])/base],o=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  return{o,f,base,facing,ahead:p=>(p[0]-o[0])*f[0]+(p[1]-o[1])*f[1],right:p=>(p[0]-o[0])*f[1]-(p[1]-o[1])*f[0],
    at:(along,across)=>[o[0]+f[0]*along+f[1]*across,o[1]+f[1]*along-f[0]*across]};
}
// Its tyres, shown or not, and the height that they stand on.
const wheelRing=(axes,q)=>{const a=axes.ahead(q.p),b=axes.right(q.p);return[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>axes.at(a+u*q.d/2,b+v*q.w/2));};
const tireSpots=axes=>tirePlaces(S.chassisPart.axles,{...S.chassisTires,show:true},axes.facing).map(w=>({p:chassisToWorld([w.x,w.y]),d:w.d,w:w.w,z:w.z+S.chassisPos.z}));
export function wheelOutlines(axes){return tireSpots(axes).map(q=>wheelRing(axes,q));}
export function carGround(axes){return Math.min(...tireSpots(axes).map(q=>q.z-q.d/2));}
// The lowest points of the chassis, one in each field of a grid along it: [x, y, z on the board, section, or null unless it is sawn]. Kept while it stays as it is.
const lowHeld={key:null,pts:[]};
export function chassisLow(axes){
  if(!chassisHasModel())return[];
  const{x,y,z,rot}=S.chassisPos,bodies=chassisBodies(axes),key=[S.chassisPart.parts,x,y,z,rot,...bodies.flatMap(b=>[b.part.id,b.sides,b.seat,b.mesh.xyz.length])];if(lowHeld.key&&key.length===lowHeld.key.length&&key.every((v,i)=>v===lowHeld.key[i]))return lowHeld.pts;
  const cells=new Map();
  bodies.forEach(({mesh:{xyz},seat})=>{for(let i=0;i<xyz.length;i+=3){
    const p=chassisToWorld([xyz[i]*MESH_UNIT,xyz[i+1]*MESH_UNIT]),h=xyz[i+2]*MESH_UNIT+z,cell=Math.floor(axes.ahead(p)/25)+','+Math.round(axes.right(p)/25)+','+seat,was=cells.get(cell);if(!was||h<was[2])cells.set(cell,[...p,h,seat]);
  }});
  lowHeld.key=key;lowHeld.pts=[...cells.values()];return lowHeld.pts;
}
// The corners of an outline that can come down first.
const firstDown=pts=>[...new Set([0,1,2,3,4,5,6,7].map(k=>{const a=(k+0.5)*Math.PI/4,c=Math.cos(a),s=Math.sin(a);return pts.reduce((b,p)=>p[0]*c+p[1]*s>b[0]*c+b[1]*s?p:b);}))];
/* {missing: texts of what has to be put right first, car: for runCorner(), or null, sectionOf: number of the section a point of the board lies on, weights: [{g, p, z, sec}], plates: [{inst, sim, i, sec}] to draw, flex: flexFacts() of a chassis cut in three, or null, wheels:
   outlines of the tyres on the board, axle: height of the axles, outline: of the chassis}. */
export function cornerSetup(){
  const C=S.corner,missing=[],axes=carAxes(),rollers=cornerRollers(),{track}=S,say=(key,...v)=>{missing.push(t(key,Object.fromEntries(v.map((x,i)=>[i,x]))));};
  if(!chassisShown())say('corner.needChassis');else if(!axes)say('corner.needAxles');
  if(C.front===null||C.rear===null)say('corner.needLoad');
  if(C.height===null)say('corner.needHeight');
  if(C.speed===null)say('corner.needSpeed');
  if(!rollers.length)say('corner.needRollers');
  if(!axes||!rollers.length)return{missing,car:null,plates:[],wheels:[],axle:0,flex:null};
  // the sections of a chassis that is cut in three; −1 is the middle, and everything of any other chassis
  const flex=C.flex.on?flexFacts(axes):null,secOf=p=>flex?FLEX_ENDS.indexOf(flexSectionAt(axes,flex.split,p)):-1,ridesOn=uid=>flex?FLEX_ENDS.indexOf(flex.seats.get(uid)):-1;
  // the height of the walls counts from the ground
  const{o,f,base,ahead,right,at}=axes,spots=tireSpots(axes),ground=carGround(axes);
  const low=(lo,hi)=>hi>ground&&lo<ground+track.wall;
  const used=[],high=[];rollers.forEach(q=>{const[lo,hi]=rollerSpans(q.r,q.inst).wheel,mid=(lo+hi)/2;(mid>ground&&mid<ground+track.wall?used:high).push(q);});
  if(high.length)say('corner.rollerHigh',listJoin(high.map(q=>rollerName(q.r))),track.wall);
  const gone=['frontLeft','frontRight','rearLeft','rearRight'].filter(k=>!used.some(q=>q.at===k));
  if(gone.length)say('corner.needCorners',listJoin(gone.map(k=>t('corner.at.'+k))));
  // what sticks out furthest on each side has to be a roller
  const shown=S.instances.filter(i=>i.visible&&!isPocket(i)),wheels=spots.map(q=>wheelRing(axes,q));
  const axle=ground+Math.max(...spots.map(q=>q.d))/2,parts=[{name:t('chassis.039'),z:axle,pts:wheels.flat()},{name:t('fit.chassis'),z:axle,pts:hullOf(S.chassis.outline)},...shown.filter(i=>low(i.z,i.z+i.thick)).map(i=>({name:plateLabel(i),uid:i.uid,z:i.z+i.thick/2,pts:hullOf(worldOutline(i))}))];
  // what may come down on the floor
  const feet=[...chassisLow(axes).map(p=>({name:t('fit.chassis'),p:[p[0],p[1]],z:p[2],seat:p[3]})),...shown.flatMap(i=>firstDown(hullOf(worldOutline(i))).map(p=>({name:plateLabel(i),uid:i.uid,p,z:i.z}))),
    ...used.flatMap(q=>{const r=q.r.dia/2,z=rollerSpans(q.r,q.inst).wheel[0];return[[1,0],[0,1],[-1,0],[0,-1]].map(([x,y])=>({name:rollerName(q.r),uid:q.r.uid,p:[q.p[0]+f[0]*x*r+f[1]*y*r,q.p[1]+f[1]*x*r-f[0]*y*r],z}));})];
  const brakes=S.brakes.flatMap(b=>{const inst=shown.find(i=>i.uid===b.uid);if(!inst)return[];const grid=brakeGrid(b);return[{b,name:brakeName(b),uid:b.uid,place:brakePlace(b,inst,grid),grid}];}).map(q=>({...q,z:q.place.low}));
  const under=[...new Set([...feet,...brakes].filter(q=>q.z<ground-0.05).map(q=>q.name))];if(under.length)say('corner.tooLow',listJoin(under));
  const reach=sign=>Math.max(...used.map(q=>sign*right(q.p)+q.r.dia/2));
  if(!gone.length){
    const wide=[-1,1].flatMap(sign=>parts.filter(q=>Math.max(...q.pts.map(p=>sign*right(p)))>reach(sign)).map(q=>q.name));
    if(wide.length)say('corner.notOutermost',listJoin([...new Set(wide)]));
    const across=reach(-1)+reach(1);if(across>=track.width)say('corner.tooWide',fmt(across,1),track.width);
  }
  // rollers on something that moves
  const links=linksNow(),models=new Map(S.motions.map(m=>[m.id,motionNow(m,links)])),sims=[];
  S.motions.filter(m=>links.get(m.id).parent===null).forEach(m=>{
    const ids=linkIds(links,m.id);if(!ids.some(id=>links.get(id).body.some(uid=>used.some(q=>q.r.uid===uid)||brakes.some(q=>q.uid===uid))))return;
    const bad=ids.filter(id=>links.get(id).problem||models.get(id).problem);
    if(bad.length){say('corner.needMotion',listJoin(bad.map(id=>S.motions.find(q=>q.id===id).name)));return;}
    const sim=startLink(m.id,links,models,S.instances,S.motions);sim.q=sim.list.map(b=>b.model.still?0:restAt(models.get(b.id)));
    sim.list.forEach(b=>{if(b.model.weight)b.model={...b.model,weight:null};});sim.sec=ridesOn(sim.list[0].uids[0]);sims.push(sim); // the run weighs everything itself
  });
  const seat=uid=>{const sec=ridesOn(uid);for(let g=0;g<sims.length;g++){const i=sims[g].list.findIndex(b=>b.uids.includes(uid));if(i>=0)return{sim:g,i,sec};}return{sim:-1,i:0,sec};};
  const plates=shown.map(inst=>({inst,...seat(inst.uid)}));
  // the masses: what is neither a plate nor added to a motion is spread along the car as its axles carry it
  const fixed=plates.filter(q=>q.sim<0).map(q=>plateMass(q.inst)),moving=sims.flatMap(s=>s.list.map(b=>Object.assign(b,{sec:s.sec}))),light=[...fixed,...moving].reduce((n,q)=>n+q.m,0);
  const m=(C.front??0)+(C.rear??0),rest=m-light;
  if(C.front!==null&&C.rear!==null&&rest<=0.2*m)say('corner.tooLight',fmt(m,0),fmt(light,0));
  // what a section weighs without its plates: chassis, wheels, rollers
  const bare=flex?FLEX_ENDS.map((end,k)=>flex.ends[end].mass-plates.reduce((n,q)=>n+(q.sim<0&&q.sec===k?plateMass(q.inst).m:0),0)-moving.reduce((n,b)=>n+(b.sec===k?b.m:0),0)):[];
  if(flex)FLEX_ENDS.forEach((end,k)=>{const{mass,load,springs}=flex.ends[end],name=t('flex.'+end);if(bare[k]<3)say('flex.tooLight',name,fmt(mass,0),fmt(mass-bare[k],1));else if(load!==null&&load<1)say('flex.tooHeavy',name,fmt(mass,0));if(C.flex[end].travel&&springs.room<=0)say('flex.shut',name);});
  if(flex&&!missing.length&&rest-bare[0]-bare[1]<0.2*m)say('flex.noMiddle');
  const out=missing.length?null:(()=>{
    // pieces: {m, p: x, y, z, j: about x, y and z through its middle}
    const flat=(q,z)=>({m:q.m,p:[q.x,q.y,z],I:[[q.j/2,0,0],[0,q.j/2,0],[0,0,q.j]]}),held=plates.filter(q=>q.sim<0).map(q=>flat(plateMass(q.inst),q.inst.z+q.inst.thick/2));
    sims.forEach(sim=>sim.list.forEach(b=>{const on=shown.filter(i=>b.uids.includes(i.uid)).map(i=>[plateMass(i).m,i.z+i.thick/2]),sum=on.reduce((n,[m])=>n+m,0)||1;b.z=on.reduce((n,[m,z])=>n+m*z,0)/sum;}));
    const cg=[...at(base*(C.front/m-0.5),0),ground+C.height],all=[...held,...moving.map(b=>flat(b,b.z))],p=[0,1,2].map(k=>(m*cg[k]-all.reduce((n,q)=>n+q.m*q.p[k],0))/rest),a=ahead(p);
    // it reaches from axle to axle, and most of it lies between the wheels: estimates
    const long=Math.max((base/4)**2,(base/2-a)*(base/2+a)),wide=(Math.max(...spots.map(q=>Math.abs(right(q.p))))/2)**2,d=[f[1],-f[0]];
    const spread=(m,long,wide)=>[0,1,2].map(i=>[0,1,2].map(j=>m*(i<2&&j<2?d[i]*d[j]*long+f[i]*f[j]*wide:i===j?long:0))),chassis={m:rest,p,I:spread(rest,long,wide)};
    // one body of several pieces, or, with a negative mass, without them
    const joined=list=>{
      const m=list.reduce((n,q)=>n+q.m,0),c=[0,1,2].map(k=>list.reduce((n,q)=>n+q.m*q.p[k],0)/m);
      return{m,p:c,I:[0,1,2].map(i=>[0,1,2].map(j=>list.reduce((n,q)=>{const r=q.p.map((v,k)=>v-c[k]);return n+q.I[i][j]+q.m*((i===j?r[0]*r[0]+r[1]*r[1]+r[2]*r[2]:0)-r[i]*r[j]);},0)))};
    };
    // the bare sections come out of the chassis at the axles, so that the car as a whole stays the same; their wheels are most of them
    const cut=bare.map((m,k)=>({m,p:[...at(base/2*(k?-1:1),0),axle],I:spread(m,64,wide)})),middle=cut.length?joined([chassis,...cut.map(q=>({m:-q.m,p:q.p,I:q.I.map(r=>r.map(v=>-v))}))]):chassis;
    const added=C.ballast.map(q=>({m:q.g,p:[...at(q.along,q.right),ground+q.high],I:spread(q.g,2,2),sec:flex?FLEX_ENDS.indexOf(ballastSeat(q,axes,flex.split)):-1})),heldOn=plates.filter(q=>q.sim<0).map(q=>q.sec);
    const riding=k=>[...held.filter((_,i)=>heldOn[i]===k),...added.filter(q=>q.sec===k)],asBody=({m,p,I})=>({m,x:p[0],y:p[1],z:p[2],I}),body=asBody(joined([middle,...riding(-1)]));
    const on=q=>q.uid===undefined?{sim:-1,i:0,sec:flex&&q.seat?FLEX_ENDS.indexOf(q.seat):secOf(q.p||o)}:seat(q.uid);
    return{o,f,ground,body,flex:cut.map((q,k)=>({id:FLEX_ENDS[k],model:flexModel(C.flex[FLEX_ENDS[k]],S.springTable),q:flex.ends[FLEX_ENDS[k]].sag,...asBody(joined([q,...riding(k)]))})),sims,speed:C.speed*1000,pull:(C.pull??PULL)*1e6,
      tires:spots.map(q=>{const front=ahead(q.p)>0,tire=C.tires[front?'front':'rear'],off=k=>tire[k]===null?SPREAD.listed:SPREAD.own;return{p:q.p,z:q.z,d:q.d,w:q.w,sec:flex?front?0:1:-1,grip:gripOf(tire),bounce:reboundOf(tire),off:{grip:off('grip'),bounce:off('bounce')}};}),
      rollers:used.map(q=>{const face=faceOf(q.r),off=k=>face.own[k]?SPREAD.own:SPREAD.listed,[lo,hi]=rollerSpans(q.r,q.inst).wheel;return{id:q.r.id,p:q.p,z:(lo+hi)/2,r:q.r.dia/2,...seat(q.r.uid),bounce:face.bounce,drag:face.drag,slide:face.slide,thrust:q.r.thrust||0,off:{bounce:off('bounce'),drag:off('drag'),slide:off('slide')}};}),
      feet:feet.map(q=>({name:q.name,p:q.p,z:q.z,...on(q)})),
      brakes:brakes.map(({b,name,z,place,grid,uid})=>{const c=brakeCells(b,grid);return{id:b.id,name,p:place.at,z,right:place.right,front:place.front,w:b.w,l:b.l,cells:c.cells,cx:c.cx,cy:c.cy,step:c.step,grip:brakeGrip(b)*brakeGain(b),off:b.grip===undefined?SPREAD.listed:SPREAD.own,...seat(uid)};}),parts:parts.map(q=>({name:q.name,z:q.z,pts:q.pts,...on(q)}))};
  })();
  return{missing,car:out,plates,wheels,axle,outline:S.chassis.outline,flex,weights:C.ballast.map(q=>({g:q.g,p:at(q.along,q.right),z:ground+q.high,sec:flex?FLEX_ENDS.indexOf(ballastSeat(q,axes,flex.split)):-1})),sectionOf:secOf};
}
// The whole car on its scales, with the weights added to it: what carLoads() gives and behind: mm from the front axle to its middle of mass, or null.
export function cornerBalance(){
  const c=carAxes(),q=carLoads(c);return q&&{...q,behind:c?c.base/2-q.along:null};
}
// From one side of the tyres to the other, mm, as the scales for tipping the car need it, or null.
export function cornerTread(){
  const c=carAxes();return c?2*Math.max(...tirePlaces(S.chassisPart.axles,{...S.chassisTires,show:true},c.facing).map(w=>Math.abs(c.right(chassisToWorld([w.x,w.y])))+w.w/2)):null;
}

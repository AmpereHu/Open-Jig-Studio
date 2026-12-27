// Open Jig Studio — a plate or an object that turns about a hole, slides, or tips up and down about a level axis,
// against springs: where the ends of
// the springs are, their force, and the movement once it is let go. Neither the page nor S is touched.
// One value says it all, q: radians (anticlockwise on the board, or upwards) or mm, 0 where the plates lie.
// Units: mm, g, s; a force is in g·mm/s², 1 N = 1e6 of them.
import { cutHoles, pointInPolyInclusive } from './geometry.js';
import { D2R, clamp, invXform, normDeg, xform } from './state.js';
import { cleanTongue } from './tongues.js';

const NEWTON=1e6,CARBON=1.6e-3,OIL_REACH=15; // CARBON: g/mm³; OIL_REACH: mean distance (mm) of the grease from the pivot
export const STEP=5e-5; // s
const BOUNCE=0.2; // the part of the speed left after a stop
export const MOTION_SPEEDS=[1,0.1,0.02]; // how fast the movement can be shown
export const GRAVITY=9810; // mm/s²; only what tips feels its weight
export const MOTION_LIMITS={tilt:45,hinge:[-30,30],rise:[-10,10],motions:20,coils:8,all:160,turn:180,slide:50,extra:[0,50],len:[1,40]};

/* ---------- mass ---------- */
// {a: area, x, y: centroid, j: polar moment of area about it, xx, xy, yy: its parts}, whatever the direction of the ring.
function ringMoments(pts){
  let a=0,x=0,y=0,j=0,xx=0,xy=0,yy=0;
  pts.forEach(([x0,y0],i)=>{
    const[x1,y1]=pts[(i+1)%pts.length],c=x0*y1-x1*y0;
    a+=c/2;x+=(x0+x1)*c/6;y+=(y0+y1)*c/6;j+=c*(x0*x0+x0*x1+x1*x1+y0*y0+y0*y1+y1*y1)/12;
    xx+=c*(x0*x0+x0*x1+x1*x1)/12;yy+=c*(y0*y0+y0*y1+y1*y1)/12;xy+=c*(x0*y1+2*x0*y0+2*x1*y1+x1*y0)/24;
  });
  if(!a)return{a:0,x:0,y:0,j:0,xx:0,xy:0,yy:0};
  const s=Math.sign(a);x/=a;y/=a;a*=s;
  return{a,x,y,j:j*s-a*(x*x+y*y),xx:xx*s-a*x*x,xy:xy*s-a*x*y,yy:yy*s-a*y*y};
}
// {m, x, y: centre on the board, j: moment of inertia about it, xx, xy, yy: how the mass is spread along the board} of a carbon plate
export function plateMass(inst){
  const parts=[{...ringMoments(inst.outline),s:1},...inst.slots.map(r=>({...ringMoments(r),s:-1})),
    ...cutHoles(inst.holes,inst.slots).map(([x,y,r])=>({a:Math.PI*r*r,x,y,j:Math.PI*r**4/2,xx:Math.PI*r**4/4,xy:0,yy:Math.PI*r**4/4,s:-1}))];
  const a=parts.reduce((n,p)=>n+p.s*p.a,0),x=parts.reduce((n,p)=>n+p.s*p.a*p.x,0)/a,y=parts.reduce((n,p)=>n+p.s*p.a*p.y,0)/a;
  const j=parts.reduce((n,p)=>n+p.s*(p.j+p.a*((p.x-x)**2+(p.y-y)**2)),0),[wx,wy]=xform(inst,[x,y]),d=inst.thick*CARBON;
  const spread=(k,u,v)=>parts.reduce((n,p)=>n+p.s*(p[k]+p.a*(p[u]-(u==='x'?x:y))*(p[v]-(v==='x'?x:y))),0)*d,xx=spread('xx','x','x'),yy=spread('yy','y','y'),xy=spread('xy','x','y')*(inst.flip?-1:1);
  const c=Math.cos(inst.rot*D2R),s=Math.sin(inst.rot*D2R);
  return{m:a*d,x:wx,y:wy,j:j*d,xx:c*c*xx-2*c*s*xy+s*s*yy,xy:c*s*(xx-yy)+(c*c-s*s)*xy,yy:s*s*xx+2*c*s*xy+c*c*yy};
}

/* ---------- the model ---------- */
// The ends a and b of a spring in the coordinates of its plate.
export function coilEnds(coil){
  const c=Math.cos(coil.deg*D2R)*coil.len/2,s=Math.sin(coil.deg*D2R)*coil.len/2;
  return{a:[coil.x-c,coil.y-s],b:[coil.x+c,coil.y+s]};
}
/* The same on the board, with their heights. A spring that stands (coil.stand: 'up' or 'down') has its end a on that
   face of its plate and b at its length above or below it. thick: of the plate as it is shown */
export function coilSpan(inst,coil,thick=inst.thick){
  if(coil.stand){const p=xform(inst,[coil.x,coil.y]),up=coil.stand==='up',z=up?inst.z+thick:inst.z;return{a:[...p,z],b:[...p,z+(up?coil.len:-coil.len)]};}
  const{a,b}=coilEnds(coil),z=inst.z+thick/2+(coil.rise||0);return{a:[...xform(inst,a),z],b:[...xform(inst,b),z]};
}
export function pivotHole(inst,x,y){return inst?inst.holes.find(h=>Math.hypot(h[0]-x,h[1]-y)<0.05)||null:null;}
export function movedPlates(m,plates){return plates.filter(i=>m.target.objId!==undefined?i.objId===m.target.objId:i.uid===m.target.uid);}
/* What is needed to work a motion out with the springs of list, or {problem: 'pivot' | 'dir' | 'solid', coil}: the hole it turns about is gone,
   it has no direction, or a spring is pressed shut where the plates lie. */
// The springs that a motion presses.
export function coilsOf(m,coils){return coils.filter(q=>q.motion===m.id);}
// body: uids of all the plates that move with it, when screws hold more to them (linkage.js)
export function motionModel(m,list,plates,table,body=null){
  const of=uid=>plates.find(i=>i.uid===uid),turn=m.kind==='turn',tilt=m.kind==='tilt',moved=body?body.map(of):movedPlates(m,plates);
  const base=of((turn||tilt?m.pivot:m.dir)?.uid);
  if(!base||tilt&&!of(m.dir?.uid)||turn&&!pivotHole(base,m.pivot.x,m.pivot.y))return{problem:turn||tilt?'pivot':'dir'};
  const pivot=turn?xform(base,[m.pivot.x,m.pivot.y]):tilt?[...xform(base,[m.pivot.x,m.pivot.y]),base.z+base.thick/2+(m.pivot.rise||0)]:null;
  const along=tilt?of(m.dir.uid):base,o=xform(along,[0,0]),to=turn?null:xform(along,[Math.cos(m.dir.deg*D2R),Math.sin(m.dir.deg*D2R)]),dir=turn?null:[to[0]-o[0],to[1]-o[1]];
  const mass=moved.map(plateMass),sum=mass.reduce((n,p)=>n+p.m,0)||1,cx=mass.reduce((n,p)=>n+p.m*p.x,0)/sum,cy=mass.reduce((n,p)=>n+p.m*p.y,0)/sum;
  const far=(x,y)=>(x-pivot[0])**2+(y-pivot[1])**2;
  /* It tips about dir, a level line through pivot. Whichever way that was entered, up is where the middle of what moves
     goes up. n: the way from the axis to that middle, seen from above */
  let weight=null,heavy=0;
  if(tilt){
    if((cx-pivot[0])*-dir[1]+(cy-pivot[1])*dir[0]<0){dir[0]=-dir[0];dir[1]=-dir[1];}
    const n=[-dir[1],dir[0]],arm=(x,y)=>(x-pivot[0])*n[0]+(y-pivot[1])*n[1],high=moved.map(i=>i.z+i.thick/2-pivot[2]),h=mass.reduce((s,p,k)=>s+p.m*high[k],0)/sum;
    heavy=mass.reduce((s,p,k)=>s+n[0]*n[0]*p.xx+2*n[0]*n[1]*p.xy+n[1]*n[1]*p.yy+p.m*(arm(p.x,p.y)**2+high[k]**2),0)+m.extra*(arm(cx,cy)**2+h*h);
    weight={force:(sum+m.extra)*GRAVITY,arm:arm(cx,cy),high:h};
  }
  const inertia=tilt?Math.max(20,heavy):turn?Math.max(20,mass.reduce((n,p)=>n+p.j+p.m*far(p.x,p.y),0)+m.extra*far(cx,cy)):Math.max(0.5,sum+m.extra);
  const c=(table.oils.find(q=>q.key===m.grease)||table.oils[0]).c*NEWTON*(turn||tilt?OIL_REACH**2:1);
  const coils=list.map(q=>{
    const inst=of(q.uid),spec=table.coils.find(s=>s.key===q.spec);if(!inst||!spec||tilt!==!!q.stand)return null; // only one that stands is pressed by tipping
    const{a,b}=coilSpan(inst,q),ways=(tilt?[moved.includes(inst)?'a':'b']:q.moving==='both'?['a','b']:[q.moving]).map(moving=>({moving,from:moving==='a'?a:b,fixed:moving==='a'?b:a}));
    return{id:q.id,spec,ways};
  }).filter(Boolean);
  const unit=turn||tilt?D2R:1,model={turn,tilt,angle:turn||tilt,pivot,dir,weight,inertia,c,coils,lo:m.min*unit,hi:m.max*unit,shut:{lo:null,hi:null}};
  const pressed=coils.find(q=>coilLength(model,q,0)<=q.spec.solid);if(pressed)return{problem:'solid',coil:pressed.id};
  ['lo','hi'].forEach(side=>shorten(model,side));
  // pressed whichever way they move: the springs hold the plates at 0 with the force they were put in with
  model.held=coils.some(q=>q.ways.length>1)&&(!model.hi||pushAt(model,0,1)<=0)&&(!model.lo||pushAt(model,0,-1)>=0);
  return model;
}
// Where a point that belongs to the moving plates is at q, with its height when it has one; what tips always gives one,
// and takes a point without for one as high as its axis.
export function movedPoint(model,p,q){
  if(model.tilt){const{pivot}=model,to=movedWay(model,[p[0]-pivot[0],p[1]-pivot[1],(p[2]??pivot[2])-pivot[2]],q);return[pivot[0]+to[0],pivot[1]+to[1],pivot[2]+to[2]];}
  const[x,y]=p,up=p.length>2?[p[2]]:[];
  if(!model.turn)return[x+model.dir[0]*q,y+model.dir[1]*q,...up];
  const c=Math.cos(q),s=Math.sin(q),dx=x-model.pivot[0],dy=y-model.pivot[1];
  return[model.pivot[0]+dx*c-dy*s,model.pivot[1]+dx*s+dy*c,...up];
}
// The same for a direction [x, y, z].
export function movedWay(model,[x,y,z],q){
  if(!model.angle)return[x,y,z];
  const c=Math.cos(q),s=Math.sin(q);if(model.turn)return[x*c-y*s,x*s+y*c,z];
  const[u,v]=model.dir,k=(u*x+v*y)*(1-c);return[x*c+v*z*s+u*k,y*c-u*z*s+v*k,z*c+(u*y-v*x)*s];
}
const wayLength=(model,way,q)=>{const p=movedPoint(model,way.from,q);return model.tilt?Math.hypot(p[0]-way.fixed[0],p[1]-way.fixed[1],p[2]-way.fixed[2]):Math.hypot(p[0]-way.fixed[0],p[1]-way.fixed[1]);};
/* The end that is moved: {moving, from, fixed}. A spring in an opening that both plates have is pressed whichever way
   they move: by the wall of the moving plate at one end and the wall of the other plate at the other end, so the
   shorter way counts. At 0 both are as long; side (1 or -1) says where it is seen from. */
export function coilWay(model,coil,q,side=model.hi>0?1:-1){
  const[a,b]=coil.ways;if(!b)return a;
  const at=Math.abs(q)<1e-6?side*1e-6:q;return wayLength(model,b,at)<wayLength(model,a,at)?b:a;
}
export function coilLength(model,coil,q){return Math.min(...coil.ways.map(w=>wayLength(model,w,q)));}
function lengthRate(model,coil,q,side){ // dL/dq
  const way=coilWay(model,coil,q,side),p=movedPoint(model,way.from,q);
  if(model.tilt){const{pivot,dir}=model,r=p.map((v,k)=>v-pivot[k]),d=p.map((v,k)=>v-way.fixed[k]);return(dir[1]*r[2]*d[0]-dir[0]*r[2]*d[1]+(dir[0]*r[1]-dir[1]*r[0])*d[2])/(Math.hypot(...d)||1e-9);}
  const dx=p[0]-way.fixed[0],dy=p[1]-way.fixed[1],l=Math.hypot(dx,dy)||1e-9;
  const by=model.turn?[-(p[1]-model.pivot[1]),p[0]-model.pivot[0]]:model.dir;
  return(dx*by[0]+dy*by[1])/l;
}
const weightAt=({force,arm,high},q)=>-force*(arm*Math.cos(q)-high*Math.sin(q));
// The force along q (when it turns or tips, the torque) of the springs, which push and never pull, and of the weight.
export function pushAt(model,q,side){
  return (model.weight?weightAt(model.weight,q):0)+model.coils.reduce((n,s)=>n+s.spec.rate*Math.max(0,s.spec.free-coilLength(model,s,q))*lengthRate(model,s,q,side),0)*NEWTON;
}
// Ends the travel to one side where the first spring is pressed shut.
function shorten(model,side){
  const end=model[side],N=360,shutBy=q=>model.coils.find(s=>coilLength(model,s,q)<=s.spec.solid);
  for(let k=1;k<=N;k++){
    const coil=shutBy(end*k/N);if(!coil)continue;
    let a=end*(k-1)/N,b=end*k/N;
    for(let i=0;i<30;i++){const mid=(a+b)/2;if(shutBy(mid))b=mid;else a=mid;}
    model[side]=a;model.shut[side]=coil.id;return;
  }
}

/* ---------- movement ---------- */
// Goes on by dt seconds; false once it has come to rest. state: {q, v, left: time not used yet}
export function moveOn(model,state,dt){
  state.left=(state.left||0)+dt;
  const slow=model.angle?0.005:0.05,weak=(model.angle?0.01:0.002)*NEWTON;
  while(state.left>=STEP){
    state.left-=STEP;
    const push=pushAt(model,state.q),was=state.q;
    state.v=(state.v+STEP*push/model.inertia)/(1+STEP*model.c/model.inertia);state.q+=STEP*state.v;
    if(model.held&&was*state.q<=0){ // the push turns round at 0: it stays there, or gets each push for its share of the step
      if(Math.abs(state.v)<=Math.max(slow,2*STEP*Math.abs(push)/model.inertia)){state.q=state.v=0;return false;}
      if(was)state.v+=(0.5-was/(was-state.q))*STEP*(pushAt(model,0,-Math.sign(was))-pushAt(model,0,Math.sign(was)))/model.inertia;
    }
    const end=state.q<=model.lo?-1:state.q>=model.hi?1:0;
    if(end){state.q=end<0?model.lo:model.hi;if(state.v*end>0)state.v*=-BOUNCE;}
    // at a stop the force gives it some speed in every step, which is not a movement
    if(end?push*end>=0&&Math.abs(state.v)<=Math.max(slow,2*STEP*Math.abs(push)/model.inertia):Math.abs(state.v)<slow&&Math.abs(push)<weak){state.v=0;return false;}
  }
  return true;
}
// Where it stays when it is let go at 0.
export function restAt(model){
  if(model.held)return 0;
  const push=pushAt(model,0),end=push>0?model.hi:model.lo;if(!push||!end)return 0;
  if(pushAt(model,end)*push>0)return end;
  let a=0,b=end;for(let i=0;i<50;i++){const mid=(a+b)/2;if(pushAt(model,mid)*push>0)a=mid;else b=mid;}
  return a;
}
// The springs push it back from the far end of every side it can move to.
export function comesBack(model){return[model.lo,model.hi].every(q=>!q||pushAt(model,q)*q<0);}

/* ---------- placing a spring ---------- */
// The narrowest box around a ring: {x, y, deg: of its long side, len}
function ringAxis(pts){
  let best=null;
  pts.forEach((p,i)=>{
    const n=pts[(i+1)%pts.length],dx=n[0]-p[0],dy=n[1]-p[1],l=Math.hypot(dx,dy);if(l<1e-6)return;
    const u=[dx/l,dy/l],along=pts.map(q=>q[0]*u[0]+q[1]*u[1]),over=pts.map(q=>q[1]*u[0]-q[0]*u[1]);
    const a0=Math.min(...along),a1=Math.max(...along),b0=Math.min(...over),b1=Math.max(...over),area=(a1-a0)*(b1-b0);
    if(best&&area>=best.area-1e-9)return;
    const am=(a0+a1)/2,bm=(b0+b1)/2,long=a1-a0>=b1-b0;
    best={area,x:am*u[0]-bm*u[1],y:am*u[1]+bm*u[0],len:long?a1-a0:b1-b0,deg:Math.atan2(u[1],u[0])/D2R+(long?0:90)};
  });
  return best;
}
const round=v=>Math.round(v*100)/100;
// A spring put down at a point of the plate (its own coordinates): it fills the opening there, or lies free.
export function openingAt(inst,[x,y]){return inst.slots.find(r=>pointInPolyInclusive(x,y,r,1e-7))||null;}
export function coilAt(inst,[x,y],spec){
  const slot=openingAt(inst,[x,y]),box=slot&&ringAxis(slot);
  if(!box)return{x:round(x),y:round(y),deg:0,len:round(spec.free*0.85)};
  return{x:round(box.x),y:round(box.y),deg:round(normDeg(box.deg)%180),len:round(clamp(box.len,MOTION_LIMITS.len[0],spec.free))};
}
// The end that has to move for the spring to be pressed on the longer side of the travel, or null.
export function pressedEnd(m,coil,plates,table){
  for(const moving of['a','b']){
    const model=motionModel(m,[{...coil,moving}],plates,table);if(model.problem)continue;
    const way=m.max>=-m.min?1:-1;
    if(lengthRate(model,model.coils[0],0)*way<-0.05*(model.angle?5:1))return moving;
  }
  return null;
}
/* How a spring has to stand to be pressed on the longer side of the travel of what tips: 'up' or 'down', from the face
   of its plate, or null when it does nothing there. */
export function standFor(m,coil,plates,table){
  for(const stand of['up','down']){
    const model=motionModel(m,[{...coil,stand}],plates,table);if(model.problem)continue;
    if(lengthRate(model,model.coils[0],0)*(m.max>=-m.min?1:-1)<-0.25)return stand;
  }
  return null;
}
// Where a spring that stands goes when it is put at p: on a hole, for the screw it sits on, when there is one.
export function standAt(inst,p){const h=inst.holes.find(h=>Math.hypot(h[0]-p[0],h[1]-p[1])<=2.5);return h?{x:round(h[0]),y:round(h[1])}:{x:round(p[0]),y:round(p[1])};}
// What moves carries the spring, or lies over or under its middle.
function reaches(m,coil,plates){
  const inst=plates.find(i=>i.uid===coil.uid),at=xform(inst,[coil.x,coil.y]);
  return movedPlates(m,plates).some(i=>i===inst||pointInPolyInclusive(...invXform(i,at),i.outline,1e-7));
}
export function freeCoils(m,coils,plates){return coils.filter(q=>q.motion===null&&reaches(m,q,plates));}
// The motion that would press a spring: that of its plate, then the one in hand (id first), then the first of the list; or null.
export function motionFor(coil,motions,plates,first){
  const fits=motions.filter(m=>reaches(m,coil,plates));
  return fits.find(m=>movedPlates(m,plates).some(i=>i.uid===coil.uid))||fits.find(m=>m.id===first)||fits[0]||null;
}
// The spring as it is pressed by a motion: {coil, pressed: false when neither end is}. one: from one side only
// It is made to stand or lie as that motion needs it.
export function joinedCoil(coil,m,plates,table,one=false){
  if(m.kind==='tilt'){
    const inst=plates.find(i=>i.uid===coil.uid),{rise,...rest}=coil,up=coil.stand?coil:{...rest,...standAt(inst,[coil.x,coil.y]),deg:0,len:round(table.coils.find(s=>s.key===coil.spec).free*0.85)},stand=standFor(m,up,plates,table);
    return{coil:{...up,motion:m.id,moving:'b',stand:stand||coil.stand||'up'},pressed:!!stand||!!motionModel(m,[],plates,table).problem};
  }
  if(coil.stand){const{stand,...flat}=coil;coil={...flat,...coilAt(plates.find(i=>i.uid===coil.uid),[coil.x,coil.y],table.coils.find(s=>s.key===coil.spec))};}
  const both=!one&&!!openingAt(plates.find(i=>i.uid===coil.uid),[coil.x,coil.y]),end=both?'both':pressedEnd(m,coil,plates,table);
  return{coil:{...coil,motion:m.id,moving:end||'a'},pressed:!!end||!!motionModel(m,[],plates,table).problem};
}
// The hole nearest to a point of the board, within reach of its centre or inside of it: {uid, x, y} or null.
export function nearHole(plates,[x,y],reach){
  let best=null;
  plates.forEach(i=>i.holes.forEach(h=>{const p=xform(i,h),d=Math.hypot(p[0]-x,p[1]-y);if(d<=Math.max(reach,h[2])&&(!best||d<best.d))best={d,uid:i.uid,x:h[0],y:h[1]};}));
  return best&&{uid:best.uid,x:best.x,y:best.y};
}

/* ---------- a file, and plates that went away ---------- */
// objIds: number in the file → id now. Entries that cannot be used are left out; lost gets their names.
export function cleanMotions(raw,plates,objIds,table,lost=[]){
  const num=(v,lo,hi,or)=>Number.isFinite(Number(v))&&v!==null?clamp(Number(v),lo,hi):or,has=uid=>plates.some(i=>i.uid===uid),used=new Set();
  return(Array.isArray(raw)?raw:[]).slice(0,MOTION_LIMITS.motions).map((r,i)=>{
    if(!r||typeof r!=='object'||!r.target)return null;
    const name=String(r.name??'').slice(0,40),drop=()=>{lost.push(name||String(i+1));return null;};
    const objId=r.target.objId!==undefined?objIds.get(Number(r.target.objId)):undefined,target=objId!==undefined?{objId}:{uid:Number(r.target.uid)};
    const moved=movedPlates({target},plates);if(!moved.length||moved.some(p=>used.has(p.uid)))return drop();
    moved.forEach(p=>used.add(p.uid));
    const kind=['slide','tilt'].includes(r.kind)?r.kind:'turn',far=MOTION_LIMITS[kind],spot=(p,keys)=>p&&typeof p==='object'&&has(Number(p.uid))?{uid:Number(p.uid),...Object.fromEntries(keys.map(k=>[k,num(p[k],-1000,1000,0)]))}:null;
    const pin=spot(r.pivot,['x','y']),rise=kind==='tilt'&&pin?num(r.pivot.rise,...MOTION_LIMITS.hinge,0):0;if(rise)pin.rise=rise;
    return{id:i+1,name,target,kind,pivot:pin,dir:spot(r.dir,['deg']),min:num(r.min,-far,0,0),max:num(r.max,0,far,0),
      grease:['none','soft','hard'].includes(r.grease)?r.grease:'none',extra:num(r.extra,...MOTION_LIMITS.extra,2)};
  }).filter(Boolean);
}
/* The springs of a file, for the motions cleanMotions() made of data.motions (motion i of the file has the id i + 1).
   Files from before springs were items have them in their motions. lost gets the numbers of those left out. */
export function cleanCoils(data,motions,plates,table,lost=[]){
  const num=(v,lo,hi,or)=>Number.isFinite(Number(v))&&v!==null?clamp(Number(v),lo,hi):or,all=Array.isArray(data.motions)?data.motions:[],own=Array.isArray(data.coils);
  const list=own?data.coils:all.flatMap((m,i)=>(Array.isArray(m?.coils)?m.coils:[]).map(q=>q&&{...q,id:null,motion:m.id??i+1})),out=[],room=new Map();
  list.slice(0,MOTION_LIMITS.all).forEach((q,k)=>{
    if(!q||!plates.some(i=>i.uid===Number(q.uid))||!table.coils.some(s=>s.key===q.spec)){lost.push(own&&Number(q?.id)||k+1);return;}
    const at=q.motion===null||q.motion===undefined?-1:all.findIndex(m=>m&&Number(m.id)===Number(q.motion)),m=at<0?null:motions.find(o=>o.id===at+1),used=m?room.get(m.id)||0:0,motion=m&&used<MOTION_LIMITS.coils?m.id:null;
    if(motion)room.set(motion,used+1);
    const id=own&&Number.isInteger(q.id)&&q.id>0&&!out.some(o=>o.id===q.id)?q.id:0;
    out.push({id,spec:q.spec,uid:Number(q.uid),x:num(q.x,-1000,1000,0),y:num(q.y,-1000,1000,0),deg:normDeg(num(q.deg,-3600,3600,0)),len:num(q.len,...MOTION_LIMITS.len,8),moving:['a','both'].includes(q.moving)?q.moving:'b',motion,...['up','down'].includes(q.stand)?{stand:q.stand}:num(q.rise,...MOTION_LIMITS.rise,0)?{rise:num(q.rise,...MOTION_LIMITS.rise,0)}:{}});const tongue=q.tongue&&cleanTongue(q.tongue,plates);if(tongue)out.at(-1).tongue=tongue;
  });
  let next=Math.max(0,...out.map(q=>q.id));out.forEach(q=>{if(!q.id)q.id=++next;});
  return out;
}
// The motions and springs without what went with a plate: {motions, coils, gone: names of the motions, lost: how many springs}.
// The springs of a motion that went wait for another. The same lists when nothing changed.
export function settledMotions(motions,coils,plates){
  const left=motions.filter(m=>movedPlates(m,plates).length),gone=motions.filter(m=>!left.includes(m)).map(m=>m.name);
  const kept=coils.filter(q=>plates.some(i=>i.uid===q.uid)),lost=coils.length-kept.length,free=kept.some(q=>q.motion!==null&&!left.some(m=>m.id===q.motion));
  return{motions:gone.length?left:motions,coils:free?kept.map(q=>left.some(m=>m.id===q.motion)?q:{...q,motion:null}):lost?kept:coils,gone,lost};
}
export function boardToPlate(inst,p){return invXform(inst,p).map(round);}

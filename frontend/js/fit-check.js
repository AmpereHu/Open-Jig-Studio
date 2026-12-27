// Open Jig Studio — what a roller runs into, at which heights it is free, and whether the car fits the inspection box.
// Neither the page nor S is touched. A roller stands upright, so everything round it comes down to spans of height
// [lo, hi] that are taken at its place: by what reaches into the circle of its wheel, or of its hub and bolt.
import { invXform, pointInPoly, xform } from './state.js';

export const ROLLER={high:4,gap:0.4,hub:1.5,bolt:1,cap:0.8,tip:1.4}; // mm: wheel height, room to the plate, radii of hub and bolt, hub and bolt over the wheel
export const BOX_HIGH=50,ROLLER_LIFT=30; // mm: the height of the inspection box; the most a spacer holds a roller off its plate
const TOUCH=0.02,ROOM=0.2,COAXIAL=0.3,LIFT_STEP=0.1; // mm: overlap that is none, room that a found height leaves, holes on one axis

/* ---------- a roller ---------- */
// Where it stands: spans of its wheel and of its hub and bolt; plate: {z, thick}.
export function rollerSpans(r,plate){
  const under=r.side==='bottom',face=under?plate.z:plate.z+plate.thick,off=(r.lift||0)+ROLLER.gap,at=(a,b)=>under?[face-b,face-a]:[face+a,face+b];
  return{wheel:at(off,off+ROLLER.high),hub:at(0,off+ROLLER.high+ROLLER.tip)};
}
export function rollerMiddle(r,plate){const[a,b]=rollerSpans(r,plate).wheel;return(a+b)/2;}
const meet=([a,b],[c,d],room=0)=>Math.min(b,d)-Math.max(a,c)>TOUCH-room;

/* ---------- what a circle meets ---------- */
function edgeDist(p,poly){
  let best=Infinity;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],dx=poly[i][0]-a[0],dy=poly[i][1]-a[1],k=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));best=Math.min(best,Math.hypot(a[0]+dx*k-p[0],a[1]+dy*k-p[1]));}
  return best;
}
// p in the coordinates of the plate, which are not scaled
function overPlate(inst,p,r){
  const inside=pointInPoly(p[0],p[1],inst.outline);if(!inside&&edgeDist(p,inst.outline)>=r)return false;
  if(inst.slots.some(s=>pointInPoly(p[0],p[1],s)&&edgeDist(p,s)>=r))return false;
  return!inst.holes.some(h=>Math.hypot(h[0]-p[0],h[1]-p[1])+r<=h[2]);
}
// A tyre lies along x of its own frame: p and its centre on the board, rot of the chassis in radians.
export function tireSpan(t,p,r){
  const dx=p[0]-t.x,dy=p[1]-t.y,c=Math.cos(t.rot),s=Math.sin(t.rot),along=Math.max(0,Math.abs(dx*c+dy*s)-t.w/2);if(along>=r)return null;
  const across=Math.max(0,Math.abs(dy*c-dx*s)-Math.sqrt(r*r-along*along));if(across>=t.d/2)return null;
  const half=Math.sqrt(t.d*t.d/4-across*across);return[t.z-half,t.z+half];
}
// The triangles of a model near some points: indices into tri.
function nearTriangles({xyz,tri},points,r){
  const x0=Math.min(...points.map(p=>p[0]))-r,x1=Math.max(...points.map(p=>p[0]))+r,y0=Math.min(...points.map(p=>p[1]))-r,y1=Math.max(...points.map(p=>p[1]))+r,out=[];
  for(let i=0;i<tri.length;i+=3){
    const a=tri[i]*3,b=tri[i+1]*3,c=tri[i+2]*3;
    if(xyz[a]<x0&&xyz[b]<x0&&xyz[c]<x0||xyz[a]>x1&&xyz[b]>x1&&xyz[c]>x1||xyz[a+1]<y0&&xyz[b+1]<y0&&xyz[c+1]<y0||xyz[a+1]>y1&&xyz[b+1]>y1&&xyz[c+1]>y1)continue;
    out.push(i);
  }
  return out;
}
/* The heights at which a closed model reaches into the circle: of each triangle the part over the circle, and between
   where upright lines at its middle and rim go in and come out. */
export function modelSpans(model,list,[px,py],r){
  const{xyz,tri}=model,spans=[],rays=[[0,0],...Array.from({length:8},(_,k)=>[0.93*r*Math.cos(k*Math.PI/4+0.1),0.93*r*Math.sin(k*Math.PI/4+0.1)])].map(([x,y])=>({x:x+1.7e-4,y:y+2.3e-4,z:[]}));
  for(const i of list){
    const v=[tri[i]*3,tri[i+1]*3,tri[i+2]*3].map(k=>[xyz[k]-px,xyz[k+1]-py,xyz[k+2]]);let lo=Infinity,hi=-Infinity;
    const take=z=>{if(z<lo)lo=z;if(z>hi)hi=z;};
    for(let e=0;e<3;e++){ // each side, as far as it is in the circle
      const a=v[e],b=v[(e+1)%3],dx=b[0]-a[0],dy=b[1]-a[1],A=dx*dx+dy*dy,B=a[0]*dx+a[1]*dy,C=a[0]*a[0]+a[1]*a[1]-r*r;
      if(A<1e-12){if(C<0){take(a[2]);take(b[2]);}continue;}
      const D=B*B-A*C;if(D<=0)continue;
      const s=Math.max(0,(-B-Math.sqrt(D))/A),e1=Math.min(1,(-B+Math.sqrt(D))/A);if(s>=e1)continue;
      take(a[2]+(b[2]-a[2])*s);take(a[2]+(b[2]-a[2])*e1);
    }
    const det=(v[1][0]-v[0][0])*(v[2][1]-v[0][1])-(v[2][0]-v[0][0])*(v[1][1]-v[0][1]);
    if(Math.abs(det)>1e-12){
      const on=(x,y)=>{const b=((x-v[0][0])*(v[2][1]-v[0][1])-(v[2][0]-v[0][0])*(y-v[0][1]))/det,c=((v[1][0]-v[0][0])*(y-v[0][1])-(x-v[0][0])*(v[1][1]-v[0][1]))/det;return b>=0&&c>=0&&b+c<=1?v[0][2]+b*(v[1][2]-v[0][2])+c*(v[2][2]-v[0][2]):null;};
      const gx=((v[1][2]-v[0][2])*(v[2][1]-v[0][1])-(v[2][2]-v[0][2])*(v[1][1]-v[0][1]))/det,gy=((v[1][0]-v[0][0])*(v[2][2]-v[0][2])-(v[2][0]-v[0][0])*(v[1][2]-v[0][2]))/det,g=Math.hypot(gx,gy)||1;
      for(const k of[-1,1]){const z=on(k*r*gx/g,k*r*gy/g);if(z!==null)take(z);}
      const z=on(0,0);if(z!==null)take(z);
      rays.forEach(q=>{const at=on(q.x,q.y);if(at!==null)q.z.push(at);});
    }
    if(hi>=lo)spans.push([lo,hi]);
  }
  rays.forEach(({z})=>{if(z.length%2)return;z.sort((a,b)=>a-b);for(let k=0;k<z.length;k+=2)spans.push([z[k],z[k+1]]);});
  spans.sort((a,b)=>a[0]-b[0]);
  return spans.reduce((all,s)=>{const last=all.at(-1);if(last&&s[0]<=last[1])last[1]=Math.max(last[1],s[1]);else all.push([...s]);return all;},[]);
}

/* ---------- what is round a roller ----------
   world: {plates: [{inst, z, thick, name}], screws: [{uids, uid, at, parts: [{r, lo, hi}], name}], coils: [{uid, a, b, z, r, name}], brakes: [{uid, poly, lo, hi, name}],
   rollers: [{r, name}], models: [{xyz, tri, name}], tires: [{x, y, z, d, w, rot, name}], poses: [{to(uid, p), back(uid, p)}]}.
   poses: other places that motions take the plates to: to() where a point of the board as it lies goes, back() the
   other way. Blocks: {part: 'wheel' | 'hub', span, name, moving}. */
const REST={to:(uid,p)=>p,back:(uid,p)=>p};
export function rollerBlocks(roller,world){
  const own=world.plates.find(p=>p.inst.uid===roller.uid),hole=own.inst.holes[roller.holeIdx],at=xform(own.inst,hole),blocks=[];
  const poses=[REST,...world.poses],centres=poses.map(q=>q.to(roller.uid,at)),near=world.models.map(m=>nearTriangles(m,centres,roller.dia/2)),seen=new Set();
  const through=new Set(world.plates.filter(p=>p.inst.holes.some(h=>{const c=xform(p.inst,h);return Math.hypot(c[0]-at[0],c[1]-at[1])<=COAXIAL;})).map(p=>p.inst.uid)); // its bolt goes through them
  poses.forEach((pose,k)=>{
    const moving=k>0,p=centres[k];
    for(const[part,r]of[['wheel',roller.dia/2],['hub',ROLLER.hub]]){
      const put=(span,name)=>{if(span)blocks.push({part,span,name,moving});};
      world.plates.forEach(o=>{
        if(o===own||part==='hub'&&through.has(o.inst.uid))return;
        if(overPlate(o.inst,invXform(o.inst,pose.back(o.inst.uid,p)),r))put([o.z,o.z+o.thick],o.name);
      });
      world.screws.forEach(s=>{
        if(Math.hypot(s.at[0]-at[0],s.at[1]-at[1])<=COAXIAL)return; // the same bolt
        const c=pose.back(s.uid,p),d=Math.hypot(c[0]-s.at[0],c[1]-s.at[1]);s.parts.forEach(q=>{if(d<r+q.r)put([q.lo,q.hi],s.name);});
      });
      world.coils.forEach(q=>{const c=pose.back(q.uid,p);if(edgeDist(c,[q.a,q.b])<r+q.r)put([q.z-q.r,q.z+q.r],q.name);});
      world.brakes.forEach(q=>{const c=pose.back(q.uid,p);if(pointInPoly(c[0],c[1],q.poly)||edgeDist(c,q.poly)<r)put([q.lo,q.hi],q.name);});
      world.rollers.forEach(o=>{
        if(o.r.id===roller.id)return;const base=world.plates.find(i=>i.inst.uid===o.r.uid);if(!base)return;
        const c=pose.back(o.r.uid,p),q=xform(base.inst,base.inst.holes[o.r.holeIdx]),d=Math.hypot(c[0]-q[0],c[1]-q[1]),spans=rollerSpans(o.r,base);
        if(d<r+o.r.dia/2-0.01)put(spans.wheel,o.name);if(d<r+ROLLER.hub)put(spans.hub,o.name);
      });
      const key=part+p.map(v=>v.toFixed(2)).join();if(seen.has(key))continue;seen.add(key); // the chassis stays: the same place once
      world.models.forEach((m,i)=>modelSpans(m,near[i],p,r).forEach(s=>put(s,m.name)));
      world.tires.forEach(q=>put(tireSpan(q,p,r),q.name));
    }
  });
  return blocks;
}
/* {hits: [{name, moving}] what it runs into (moving: only while a motion goes on), raise, lower: the nearest places
   {side, lift} above and below that are free and within the box, or null}. within(span): is that height in the box? */
export function fitRoller(roller,world,within){
  const plate=world.plates.find(p=>p.inst.uid===roller.uid),blocks=rollerBlocks(roller,world),now=rollerSpans(roller,plate),hits=[];
  const meets=(spans,b,room)=>meet(spans[b.part],b.span,room);
  blocks.forEach(b=>{if(!meets(now,b,0))return;const h=hits.find(o=>o.name===b.name);if(!h)hits.push({name:b.name,moving:b.moving});else if(!b.moving)h.moving=false;});
  let raise=null,lower=null;const mid=rollerMiddle(roller,plate);
  for(const side of['top','bottom'])for(let k=0;k<=ROLLER_LIFT/LIFT_STEP;k++){
    const to={side,lift:Math.round(k*LIFT_STEP*10)/10},z=rollerMiddle(to,plate),up=z>mid+1e-6;if(Math.abs(z-mid)<1e-6||(up?raise&&raise.z<=z:lower&&lower.z>=z))continue;
    const spans=rollerSpans(to,plate);if(!within([Math.min(spans.wheel[0],spans.hub[0]),Math.max(spans.wheel[1],spans.hub[1])])||blocks.some(b=>meets(spans,b,ROOM)))continue;
    if(up)raise={...to,z};else lower={...to,z};
  }
  const auto=raise&&(!lower||raise.z-mid<=mid-lower.z)?raise:lower;
  return{hits,raise,lower,auto};
}

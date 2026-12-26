// Open Jig Studio — a car through one corner of a track, seen from above: a flat body on four driven tyres, rollers that
// push against the walls, and rollers on plates that turn or slide against springs (linkage.js). Neither the page nor S
// is touched. Left out: everything out of the plane (roll, pitch, jumps) and the bending of the plates.
// Units: mm, g, s; a force is in g·mm/s², 1 N = 1e6 of them. Points of the car are in board coordinates as it lies.
import { coilLength, pushAt } from './motion.js';
import { linkedPoint, linkedTurn, wayOf } from './linkage.js';

const SIM_STEP=1e-4,FRAME_EVERY=10; // s; steps between the frames that are kept
const WALL_RATE=3e7;     // 30 N/mm: how firmly a roller and its wall press against each other, an estimate
const TIRE_SLIP=20,DRAG_SLIP=50; // mm/s: below it friction fades out instead of jumping
const GRAVITY=9810,MOTOR=1.5e6,WHEELS=20; // mm/s²; 1.5 N: pull of the motor at standstill; g: what turns, as felt at the tread. Both estimates
const LEAD=300,TAIL=600; // mm of straight before and after the corner
const STOP_KEEP=0.2;     // the part of the speed left after a stop of the travel, as in motion.js
const HIT=0.3;           // mm that a part has to be in a wall to count

/* ---------- the track ---------- */
/* One lane: straight, an arc, straight; at the start the car stands on x = 0 and goes towards +y, the arc begins at y = 0.
   place(x, y): {s: way along the centre line, n: distance from it, > 0 on the outside of the corner, out: [x, y] the way n
   grows, along: [x, y], turned: radians the lane has turned there}. */
export function cornerTrack({width,radius,angle,turn}){
  const R=radius,A=angle*Math.PI/180,dir=turn==='right'?-1:1,ca=Math.cos(A),sa=Math.sin(A);
  const place=(X,y)=>{
    const x=X*dir,phi=Math.atan2(y,x+R);let s,n,ox,oy,ax,ay,turned;
    if(phi>=0&&phi<=A){const d=Math.hypot(x+R,y)||1e-9;ox=(x+R)/d;oy=y/d;s=R*phi;n=d-R;ax=-oy;ay=ox;turned=phi;}
    else{
      const start=phi<0?-phi:2*Math.PI-phi,end=phi<0?2*Math.PI+phi-A:phi-A; // the nearer straight
      if(start<=end){s=y;n=x;ox=1;oy=0;ax=0;ay=1;turned=0;}
      else{const dx=x+R-R*ca,dy=y-R*sa;s=R*A+(-sa*dx+ca*dy);n=ca*dx+sa*dy;ox=ca;oy=sa;ax=-sa;ay=ca;turned=A;}
    }
    return{s,n,out:[ox*dir,oy],along:[ax*dir,ay],turned:turned*dir};
  };
  // the point s along and n out of the centre line
  const at=(s,n)=>{
    if(s<=0)return[n*dir,s];
    if(s<=R*A){const f=s/R;return[((R+n)*Math.cos(f)-R)*dir,(R+n)*Math.sin(f)];}
    const l=s-R*A;return[((R+n)*ca-R-sa*l)*dir,(R+n)*sa+ca*l];
  };
  return{half:width/2,length:R*A,dir,place,at,from:-LEAD,to:R*A+TAIL};
}
// Share of critical damping that gives a bounce, when what presses can push and not pull.
export function dampFor(bounce){
  if(bounce<=0)return 1;
  const left=z=>{const w=Math.sqrt(1-z*z);return Math.exp(-z/w*Math.atan2(2*z*w,2*z*z-1));}; // speed left
  let a=0,b=0.9999;for(let i=0;i<50;i++){const m=(a+b)/2;if(left(m)>bounce)a=m;else b=m;}
  return a;
}

/* ---------- small systems of equations ---------- */
// x of M x = b for the rows in free; the others are given in x already.
function solveFree(M,b,free,x){
  const n=free.length,A=free.map(i=>{let r=b[i];for(let k=0;k<x.length;k++)if(!free.includes(k))r-=M[i][k]*x[k];return[...free.map(k=>M[i][k]),r];});
  for(let c=0;c<n;c++){ // M is positive definite: no pivoting
    for(let r=c+1;r<n;r++){const f=A[r][c]/A[c][c];if(f)for(let k=c;k<=n;k++)A[r][k]-=f*A[c][k];}
  }
  for(let r=n-1;r>=0;r--){let v=A[r][n];for(let k=r+1;k<n;k++)v-=A[r][k]*x[free[k]];x[free[r]]=v/A[r][r];}
  return x;
}

/* ---------- the run ----------
   car: {o: board point between the axles, f: [x, y] the way it faces, body: {m, x, y, j} without what moves, sims: of
   startLink(), q at rest, tires: [{p, load, grip, d}], rollers: [{id, p, r, sim, i, bounce, drag}] (sim −1: fixed), speed: mm/s,
   parts: [{name, sim, i, pts}] that must not touch a wall}.
   Result: {frames: [{t, x, y, turn, q, push: N of each roller, > 0 outer wall, s, yaw}], yaw: degrees between car and lane, > 0
   towards the inside: {exit, most: the largest after the corner}, speed: {in, out} m/s, peak: N of each roller, travel: [{id, lo,
   hi, stop}], coils: Map id → shortest length, hits: names of parts in a wall, end: 'done' | 'stuck' | 'spun'}. */
export function runCorner(car,track,step=SIM_STEP){
  const sims=car.sims.map(s=>({...s,q:s.q.slice(),v:s.q.map(()=>0)})),from=[];let N=3;sims.forEach(s=>{from.push(N);N+=s.list.length;});
  const every=Math.round(FRAME_EVERY*SIM_STEP/step),zero=Math.PI/2-Math.atan2(car.f[1],car.f[0]),rollers=car.rollers.map(r=>({...r,damp:dampFor(r.bounce)}));
  const joints=sims.flatMap((sim,g)=>sim.list.map((b,k)=>({sim,k,model:b.model,id:b.id,at:from[g]+k})));
  let X=0,Y=-LEAD,psi=zero,V=new Array(N).fill(0),u=car.speed,pins=new Set(joints.filter(j=>j.model.lo===j.model.hi).map(j=>j.at));V[1]=car.speed;
  const middle=car.tires.reduce((n,q)=>n+q.d,0)/car.tires.length;
  const out={frames:[],peak:rollers.map(()=>0),travel:joints.map(j=>({id:j.id,lo:0,hi:0,stop:false})),coils:new Map(),hits:[],end:'done',yaw:{exit:null,most:0},speed:{in:car.speed/1000,out:null}};
  const rel=(sim,i,p)=>sim<0?p:linkedPoint(sims[sim],i,p);
  // {r: from o, J: its way for each speed [x, y]} of a point now at board point p, carried by joint i of a sim
  const lever=(sim,i,p,c,s)=>{
    const dx=p[0]-car.o[0],dy=p[1]-car.o[1],r=[c*dx-s*dy,s*dx+c*dy],J=new Array(N).fill(null);J[0]=[1,0];J[1]=[0,1];J[2]=[-r[1],r[0]];
    if(sim>=0)sims[sim].list.forEach((_,k)=>{const w=wayOf(sims[sim],i,k,p);if(w)J[from[sim]+k]=[c*w[0]-s*w[1],s*w[0]+c*w[1]];});
    return{r,J};
  };
  const speedOf=J=>{let x=0,y=0;for(let k=0;k<N;k++)if(J[k]){x+=J[k][0]*V[k];y+=J[k][1]*V[k];}return[x,y];};
  const longest=(track.to-track.from)/car.speed*4;let steps=0;
  for(let t=0;t<longest;t+=step,steps++){
    const c=Math.cos(psi),s=Math.sin(psi),w=V[2],M=Array.from({length:N},()=>new Array(N).fill(0)),Q=new Array(N).fill(0);
    const load=(J,x,y)=>{for(let k=0;k<N;k++)if(J[k])Q[k]+=J[k][0]*x+J[k][1]*y;};
    const heavy=(m,j,sim,i,p)=>{
      const{r,J}=lever(sim,i,p,c,s),spin=new Array(N).fill(0);spin[2]=1;if(sim>=0)for(let k=i;k>=0;k=sims[sim].list[k].up)if(sims[sim].list[k].model.turn)spin[from[sim]+k]=1;
      for(let a=0;a<N;a++)if(J[a])for(let b=0;b<N;b++)if(J[b])M[a][b]+=m*(J[a][0]*J[b][0]+J[a][1]*J[b][1])+j*spin[a]*spin[b];
      let vx=0,vy=0;for(let k=3;k<N;k++)if(J[k]){vx+=J[k][0]*V[k];vy+=J[k][1]*V[k];}
      load(J,m*(w*w*r[0]+2*w*vy),m*(w*w*r[1]-2*w*vx)); // it goes round with the car
    };
    heavy(car.body.m,car.body.j,-1,0,[car.body.x,car.body.y]);
    sims.forEach((sim,g)=>sim.list.forEach((b,i)=>heavy(b.m,b.j,g,i,linkedPoint(sim,i,[b.x,b.y]))));
    joints.forEach(j=>{j.own=0;const own=j.sim.list[j.k];j.floor=Math.max(0,own.model.inertia-M[j.at][j.at]);M[j.at][j.at]+=j.floor;});
    // tyres: friction against the slip between tread and track; all four turn together, there is no differential
    const ahead=[c*car.f[0]-s*car.f[1],s*car.f[0]+c*car.f[1]],side=[ahead[1],-ahead[0]];let held=0;
    car.tires.forEach(q=>{
      const{J}=lever(-1,0,q.p,c,s),v=speedOf(J),ratio=q.d/middle,l=v[0]*ahead[0]+v[1]*ahead[1]-u*ratio,a=v[0]*side[0]+v[1]*side[1],f=q.grip*q.load/Math.sqrt(l*l+a*a+TIRE_SLIP*TIRE_SLIP);
      load(J,-f*(l*ahead[0]+a*side[0]),-f*(l*ahead[1]+a*side[1]));held+=f*l*ratio;
    });
    u+=step*(MOTOR*(1-u/car.speed)+held)/WHEELS;
    // rollers against the walls
    const free=[...Array(N).keys()].filter(k=>!pins.has(k)),push=rollers.map((r,k)=>{
      const p=rel(r.sim,r.i,r.p),{r:arm,J}=lever(r.sim,r.i,p,c,s),at=track.place(X+arm[0],Y+arm[1]),wall=at.n>=0?1:-1,deep=wall*at.n+r.r-track.half;if(deep<=0)return 0;
      const nx=wall*at.out[0],ny=wall*at.out[1],v=speedOf(J),row=J.map(q=>q?q[0]*nx+q[1]*ny:0),x=solveFree(M,row,free,new Array(N).fill(0));
      const mass=1/row.reduce((n,q,i)=>n+q*x[i],0),force=Math.max(0,WALL_RATE*deep+2*r.damp*Math.sqrt(WALL_RATE*mass)*(v[0]*nx+v[1]*ny));
      const along=v[0]*at.along[0]+v[1]*at.along[1],drag=r.drag*force*Math.tanh(along/DRAG_SLIP);
      load(J,-force*nx-drag*at.along[0],-force*ny-drag*at.along[1]);out.peak[k]=Math.max(out.peak[k],force/1e6);
      return wall*force/1e6;
    });
    if(steps%every===0){
      const at=track.place(X,Y),yaw=(psi-zero-at.turned)*track.dir*180/Math.PI,go=Math.hypot(V[0],V[1]);
      out.frames.push({t,x:X,y:Y,turn:psi,q:sims.map(q=>q.q.slice()),push,s:at.s,yaw});
      car.parts.forEach(q=>{
        if(out.hits.includes(q.name))return;
        for(const a of q.pts){const p=rel(q.sim,q.i,a),dx=p[0]-car.o[0],dy=p[1]-car.o[1];if(Math.abs(track.place(X+c*dx-s*dy,Y+s*dx+c*dy).n)>track.half+HIT){out.hits.push(q.name);return;}}
      });
      joints.forEach((j,k)=>{const q=j.sim.q[j.k],m=out.travel[k];m.lo=Math.min(m.lo,q);m.hi=Math.max(m.hi,q);j.model.coils.forEach(o=>out.coils.set(o.id,Math.min(out.coils.get(o.id)??Infinity,coilLength(j.model,o,q))));});
      if(at.s>=track.length){if(out.yaw.exit===null){out.yaw.exit=yaw;out.speed.out=go/1000;}if(Math.abs(yaw)>Math.abs(out.yaw.most))out.yaw.most=yaw;}
      if(at.s>=track.to)return out;
      if(Math.abs(yaw)>80){out.end='spun';return out;}
      if(go<0.1*car.speed){out.end='stuck';return out;}
    }
    // speeds after the step: (M + step·C) V' = M V + step·Q, each joint within what its stops and its springs allow
    const rhs=Q.map((q,i)=>M[i].reduce((n,m,k)=>n+m*V[k],0)+step*q);
    joints.forEach(j=>{
      const{model}=j,q=j.sim.q[j.k],v=V[j.at],slow=model.turn?0.005:0.05;M[j.at][j.at]+=step*model.c;j.pin=null;
      if(model.lo===model.hi)j.pin={to:0,lo:-Infinity,hi:Infinity,fixed:true};
      else if(model.held&&q===0)j.pin={to:0,lo:model.hi?pushAt(model,0,1):-Infinity,hi:model.lo?pushAt(model,0,-1):Infinity,zero:true};
      else{
        rhs[j.at]+=step*pushAt(model,q);const back=v=>Math.abs(v)>slow?-STOP_KEEP*v:0;
        if(q<=model.lo)j.pin={to:v<0?back(v):0,lo:0,hi:Infinity};else if(q>=model.hi)j.pin={to:v>0?back(v):0,lo:-Infinity,hi:0};
      }
    });
    pins=new Set(joints.filter(j=>j.pin).map(j=>j.at));let next=V;
    for(let round=0;round<=joints.length;round++){
      next=new Array(N).fill(0);joints.forEach(j=>{if(pins.has(j.at))next[j.at]=j.pin.to;});
      solveFree(M,rhs,[...Array(N).keys()].filter(k=>!pins.has(k)),next);
      const loose=joints.filter(j=>{ // what holds it there would have to be stronger than it is, or pull
        if(!pins.has(j.at)||j.pin.fixed)return false;
        const need=(M[j.at].reduce((n,m,k)=>n+m*next[k],0)-rhs[j.at])/step,e=1e-6*(1+Math.abs(need));
        if(need>=j.pin.lo-e&&need<=j.pin.hi+e)return false;
        if(j.pin.zero)rhs[j.at]+=step*(need<j.pin.lo?j.pin.lo:j.pin.hi);
        return true;
      });
      if(!loose.length)break;
      loose.forEach(j=>pins.delete(j.at));
    }
    V=next;X+=step*V[0];Y+=step*V[1];psi+=step*V[2];
    joints.forEach(j=>{
      const{model,sim,k}=j,was=sim.q[k];let q=was+step*V[j.at];if(model.held&&was*q<0)q=0;
      if(q<=model.lo||q>=model.hi){q=q<=model.lo?model.lo:model.hi;if(q&&model.lo!==model.hi)out.travel[joints.indexOf(j)].stop=true;}
      sim.q[k]=q;
    });
  }
  out.end='stuck';return out;
}
// The car of a frame: turn of a carried plate (radians) and place of its points on the track.
export function cornerPose(car,frame){
  const sims=car.sims.map((s,g)=>({...s,q:frame.q[g]})),c=Math.cos(frame.turn),s=Math.sin(frame.turn);
  const at=(sim,i,p)=>{const b=sim<0?p:linkedPoint(sims[sim],i,p),dx=b[0]-car.o[0],dy=b[1]-car.o[1];return[frame.x+c*dx-s*dy,frame.y+s*dx+c*dy];};
  return{at,turned:(sim,i)=>frame.turn+(sim<0?0:linkedTurn(sims[sim],i))};
}

/* ---------- all the cases ----------
   Grip, bounce and drag are not known well, so each is tried as given, lower and higher: 27 runs, the one as given first. */
const LEVELS=[0,-1,1];
export const CORNER_CASES=LEVELS.flatMap(grip=>LEVELS.flatMap(bounce=>LEVELS.map(drag=>({grip,bounce,drag}))));
export function cornerCase(car,{grip,bounce,drag}){
  return{...car,tires:car.tires.map(q=>({...q,grip:q.grip*(1+grip*q.off)})),rollers:car.rollers.map(r=>({...r,bounce:Math.min(0.95,r.bounce*(1+bounce*r.off.bounce)),drag:r.drag*(1+drag*r.off.drag)}))};
}
/* What the runs (in the order of CORNER_CASES, or the first of them) say together: ranges [lo, hi], how many did not get
   through or had a part in the wall, and which of the three changes the angle most: {key, by: degrees}, null when all are close. */
export function cornerSummary(runs){
  const range=pick=>{const v=runs.map(pick).filter(Number.isFinite);return v.length?[Math.min(...v),Math.max(...v)]:null;},through=runs.filter(r=>r.end==='done');
  let main=null;
  if(runs.length===CORNER_CASES.length&&through.length===runs.length){
    const by=['grip','bounce','drag'].map(key=>{ // between the averages at its three levels
      const mean=LEVELS.map(l=>{const v=runs.filter((_,i)=>CORNER_CASES[i][key]===l).map(r=>r.yaw.most);return v.reduce((a,b)=>a+b,0)/v.length;});
      return{key,by:Math.max(...mean)-Math.min(...mean)};
    }).sort((a,b)=>b.by-a.by);
    if(by[0].by>=0.1)main=by[0];
  }
  return{n:runs.length,exit:range(r=>r.yaw.exit),most:range(r=>r.yaw.most),out:range(r=>r.speed.out),peak:runs[0].peak.map((_,k)=>range(r=>r.peak[k])),
    stuck:runs.filter(r=>r.end==='stuck').length,spun:runs.filter(r=>r.end==='spun').length,hit:runs.filter(r=>r.hits.length).length,hits:[...new Set(runs.flatMap(r=>r.hits))],
    travel:runs[0].travel.map((m,k)=>({id:m.id,lo:Math.min(...runs.map(r=>r.travel[k].lo)),hi:Math.max(...runs.map(r=>r.travel[k].hi)),stop:runs.filter(r=>r.travel[k].stop).length})),
    coils:new Map([...runs[0].coils.keys()].map(id=>[id,Math.min(...runs.map(r=>r.coils.get(id)??Infinity))])),main};
}

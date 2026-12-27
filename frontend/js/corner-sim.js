// Open Jig Studio — a car along a track in space (corner-track.js): a stiff body that moves and turns freely, four driven tyres
// on the floor, rollers that push against the walls, and rollers or brakes on plates that turn, slide or tip against
// springs (linkage.js), all on a chassis in one piece or on one whose front and rear sections slide up and down (chassis-flex.js). Neither the page nor S is touched. Left out: air, and the bending of plates, axles and walls.
// Units: mm, g, s; a force is in g·mm/s², 1 N = 1e6 of them. Points of the car are in board coordinates as it lies; for
// the calculation they count from the ground between the axles, and speeds and forces are taken along the car.
import { ROLLER } from './fit-check.js';
import { GRAVITY, coilLength, pushAt } from './motion.js';
import { linkedAxis, linkedInertia, linkedPoint, linkedTurn, linkedWay, wayOf } from './linkage.js';

const SIM_STEP=1e-4,FRAME_EVERY=10; // s; steps between the frames that are kept
const WALL_RATE=3e7,TIRE_RATE=1e7,FLOOR_RATE=1e7; // 30 N/mm: how firmly a roller and its wall press against each other, a tyre and the floor, any other part and the floor. All estimates
const TIRE_SLIP=20,DRAG_SLIP=50; // mm/s: below it friction fades out instead of jumping
const WHEELS=20,SPINNING=12; // g: what turns, as felt at the tread, and the part of it that turns about the axles. Estimates
const SCRAPE={bounce:0.3,grip:0.25,near:8}; // a part on the floor, estimates; mm: from there on it is watched
const FOAM_LOSS=2e-3;     // s/mm: how much harder a sponge pushes back while it is pressed than while it lets go, an estimate
const STOP_KEEP=0.2;     // the part of the speed left after a stop of the travel, as in motion.js
const HIT=0.3;           // mm that a part has to be in a wall to count
const FLYING=1;          // mm: with all four tyres that far off the floor it flies

// Share of critical damping that gives a bounce, when what presses can push and not pull.
export function dampFor(bounce){
  if(bounce<=0)return 1;
  const left=z=>{const w=Math.sqrt(1-z*z);return Math.exp(-z/w*Math.atan2(2*z*w,2*z*z-1));}; // speed left
  let a=0,b=0.9999;for(let i=0;i<50;i++){const m=(a+b)/2;if(left(m)>bounce)a=m;else b=m;}
  return a;
}

/* ---------- small systems of equations ---------- */
// For the unknowns in free of a positive definite M: solve(b, x) puts x of M x = b into x, whose others are given.
function factored(M,free){
  const n=free.length,all=M.length,L=Array.from({length:n},()=>new Float64Array(n)),y=new Float64Array(n),held=[];for(let k=0;k<all;k++)if(!free.includes(k))held.push(k);
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){let v=M[free[i]][free[j]];for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];L[i][j]=i===j?Math.sqrt(v):v/L[j][j];}
  return(b,x)=>{
    for(let i=0;i<n;i++){let v=b[free[i]];for(const k of held)v-=M[free[i]][k]*x[k];for(let k=0;k<i;k++)v-=L[i][k]*y[k];y[i]=v/L[i][i];}
    for(let i=n-1;i>=0;i--){let v=y[i];for(let k=i+1;k<n;k++)v-=L[k][i]*y[k];y[i]=v/L[i][i];x[free[i]]=y[i];}
    return x;
  };
}
const clampTo=(v,most)=>Math.max(-most,Math.min(most,v)),along3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],across3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const blend3=(a,k,b,l)=>[a[0]*k+b[0]*l,a[1]*k+b[1]*l,a[2]*k+b[2]*l],straight3=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l];};
// The turned axes of the car, as rows of a matrix from the car to the track. q: w, x, y, z
function turnOf([w,x,y,z]){return[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)];}

/* ---------- the run ----------
   car: {o: board point between the axles, ground: z of the floor on the board, f: [x, y] the way it faces, body: {m, x, y, z,
   I: 3 × 3 about its middle} without what moves, sims: of startLink(), q at rest, each of list with z, tires: [{p, z, d, w, grip,
   bounce}], rollers: [{id, p, z, r, sim, i, bounce, drag, slide, thrust}] (sim −1: fixed), speed: mm/s, pull: force of the motor
   at standstill, flex: [{id, model, q at rest, m, x, y, z, I}] the sections that slide; what is on one has its number as sec. feet: [{name, sim, i, p, z}] that may touch the floor, brakes: [{id, name, sim, i, p: middle, z: of its lowest point,
   right, front: ways on the board, w, l, cells, step: of brakeCells(), grip}], parts: [{name, sim, i, z, pts}] that must not touch a wall}.
   Result: {frames: [{t, x, y, z, turn: quaternion, q, flex: mm that each section has gone up, push: N of each roller, > 0 right wall, load: N of each tyre, brake: N on each brake, s, n, yaw, pitch,
   roll: degrees between car and lane, > 0 to the left, nose up, right side down, air: mm from the lowest tyre to the floor}],
   turns: for each turn of the track {exit, most: degrees at its end and the largest until the next, > 0 towards its inside,
   speed: m/s at its end, peak: N of each roller from its start until the next}, peak: N of each roller, travel: [{id, lo, hi,
   stop}], coils: Map id → shortest length, hits, scrapes: names of parts in a wall, on the floor, fly: {high: mm, part, long: mm of
   way of the longest jump, speed: m/s, nose: degrees over the level: of the highest one as it leaves the floor}, brakes: [{parts: Map part of the track →
   {way: mm on the floor, lost: m/s taken away, peak: N}, felt: N·s of each cell}], pace: Map part → m/s at its end, time: s, last: m/s, end: 'done' | 'stuck' | 'spun' | 'out' | 'over', part: the one of the track where it ended}. */
export function runCorner(car,track,step=SIM_STEP){const run=cornerSteps(car,track,step);for(;;){const{done,value}=run.next();if(done)return value;}}
// The same in pieces: each next() goes on for a while, so that the page can too. keep: false leaves the frames out.
export function startCar(car,track,keep=true){return cornerSteps(car,track,SIM_STEP,keep);}
function*cornerSteps(car,track,step,keep=true){
  const flex=(car.flex||[]).map(f=>({...f,list:[{model:f.model}],q:[f.q],tilts:false})),sims=car.sims.map(s=>({...s,q:s.q.slice(),v:s.q.map(()=>0)})),from=[];let N=6+flex.length;sims.forEach(s=>{from.push(N);N+=s.list.length;});
  const every=Math.round(FRAME_EVERY*SIM_STEP/step),[ox,oy]=car.o,ahead=[car.f[0],car.f[1],0],right=[car.f[1],-car.f[0],0];
  const joints=[...flex.map((sim,g)=>({sim,k:0,model:sim.model,id:sim.id,at:6+g})),...sims.flatMap((sim,g)=>sim.list.map((b,k)=>({sim,k,model:b.model,id:b.id,at:from[g]+k})))],indices=[...Array(N).keys()];
  const half=Math.atan2(car.f[0],car.f[1])/2,pos=[0,track.from,0];let turned=[Math.cos(half),0,0,Math.sin(half)];
  let V=new Array(N).fill(0),u=car.speed,turn=-1,pins=new Set(joints.filter(j=>j.model.lo===j.model.hi).map(j=>j.at));V[0]=car.f[0]*car.speed;V[1]=car.f[1]*car.speed;
  const[front,rear]=[1,-1].map(k=>car.tires.find(q=>((q.p[0]-ox)*ahead[0]+(q.p[1]-oy)*ahead[1])*k>0)),up=q=>q.sec>=0?flex[q.sec].q[0]:0;
  if(flex.length){ // it stands on its springs: lower, and leaning to the end that gave more
    const long=Math.hypot(front.p[0]-ox,front.p[1]-oy)+Math.hypot(rear.p[0]-ox,rear.p[1]-oy),a=Math.asin(clampTo((up(rear)-up(front))/long,0.3))/2,c=Math.cos(a),s=Math.sin(a),[w,,,z]=turned;pos[2]=-(up(front)+up(rear))/2;turned=[w*c,s*(w*right[0]-z*right[1]),s*(w*right[1]+z*right[0]),z*c];
  }
  let A=turnOf(turned);if(flex.length)for(let k=0;k<3;k++)V[k]=A[3+k]*car.speed; // level, however it leans
  // the place of a contact on the track is found again from where it was a step before
  const spot=()=>({leg:0,s:track.from,go:0}),middle=car.tires.reduce((n,q)=>n+q.d,0)/car.tires.length;
  const wayAt=(sim,i,p)=>sim<0?null:sims[sim].list.map((_,k)=>{const w=wayOf(sims[sim],i,k,p);return w&&[from[sim]+k,w[0],w[1],w[2]||0];}).filter(Boolean);
  const raised=(q,p)=>[p[0]-ox,p[1]-oy,p[2]-car.ground+up(q)],waysOf=(q,p)=>{const w=wayAt(q.sim,q.i,p);return q.sec>=0?[[6+q.sec,0,0,1],...(w||[])]:w;},moves=q=>q.sim>=0||q.sec>=0; // p: on the board, before its section went up
  const place=q=>{const p=q.sim<0?[q.p[0],q.p[1],q.z]:linkedPoint(sims[q.sim],q.i,[q.p[0],q.p[1],q.z]);q.r=raised(q,p);q.ways=waysOf(q,p);return q.r;}; // r: along the car, from its origin
  const tipped=q=>q.sim>=0&&sims[q.sim].tilts;
  const laid=q=>{place(q);if(tipped(q)){[q.X,q.Y]=[q.right,q.front].map(([x,y])=>linkedWay(sims[q.sim],q.i,[x,y,0]));return;}const a=q.sim<0?0:linkedTurn(sims[q.sim],q.i),c=Math.cos(a),s=Math.sin(a);[q.X,q.Y]=[q.right,q.front].map(([x,y])=>[c*x-s*y,s*x+c*y,0]);}; // a brake: X and Y along the car
  const tires=car.tires.map((q,k)=>[-1,1].map(e=>({k,ways:q.sec>=0?[[6+q.sec,0,0,1]]:null,r:[q.p[0]-ox+right[0]*e*q.w*0.45,q.p[1]-oy+right[1]*e*q.w*0.45,q.z-car.ground+up(q)],high:q.z-car.ground,sec:q.sec??-1,R:q.d/2,ratio:q.d/middle,grip:q.grip,damp:dampFor(q.bounce),f:spot()}))).flat();
  const roll=q=>{place(q);if(tipped(q))q.axis=linkedWay(sims[q.sim],q.i,q.upright);};
  const rollers=car.rollers.map(q=>{const a=(q.thrust||0)*Math.PI/180,o={...q,sec:q.sec??-1,radius:q.r,damp:dampFor(q.bounce),f:spot(),axis:blend3([0,0,1],Math.cos(a),ahead,Math.sin(a)),over:false};o.upright=o.axis;roll(o);return o;});
  const feet=car.feet.map(q=>{const o={...q,sec:q.sec??-1,f:spot(),near:false};place(o);return o;}),walls=car.parts.map(q=>({...q,sec:q.sec??-1,hit:false})),brakes=(car.brakes||[]).map(q=>{const o={...q,sec:q.sec??-1,f:[spot(),spot(),spot()],near:false};laid(o);return o;}),scrapeDamp=dampFor(SCRAPE.bounce);
  const out={frames:[],peak:rollers.map(()=>0),travel:joints.map(j=>({id:j.id,lo:0,hi:0,stop:false})),coils:new Map(),hits:[],scrapes:[],fly:{high:0,part:-1,long:0,speed:0,nose:0},brakes:brakes.map(q=>({parts:new Map(),felt:new Float64Array(q.cells.length)})),pace:new Map(),time:0,last:0,end:'done',part:-1,turns:track.turns.map(()=>({exit:null,most:null,speed:null,peak:rollers.map(()=>0)}))};
  /* what a point does: its speed along the car, and a force on it */
  const Q=new Float64Array(N),row=new Float64Array(N),gives=new Float64Array(N);
  const speedAt=(r,ways)=>{const v=[V[0]+V[4]*r[2]-V[5]*r[1],V[1]+V[5]*r[0]-V[3]*r[2],V[2]+V[3]*r[1]-V[4]*r[0]];if(ways)for(const[k,x,y,z]of ways){v[0]+=x*V[k];v[1]+=y*V[k];v[2]+=z*V[k];}return v;};
  const loadTo=(to,r,ways,F)=>{to[0]+=F[0];to[1]+=F[1];to[2]+=F[2];to[3]+=r[1]*F[2]-r[2]*F[1];to[4]+=r[2]*F[0]-r[0]*F[2];to[5]+=r[0]*F[1]-r[1]*F[0];if(ways)for(const[k,x,y,z]of ways)to[k]+=x*F[0]+y*F[1]+z*F[2];};
  const inCar=(x,y,z)=>[A[0]*x+A[3]*y+A[6]*z,A[1]*x+A[4]*y+A[7]*z,A[2]*x+A[5]*y+A[8]*z];
  const onTrack=(r,f)=>track.find(pos[0]+A[0]*r[0]+A[1]*r[1]+A[2]*r[2],pos[1]+A[3]*r[0]+A[4]*r[1]+A[5]*r[2],pos[2]+A[6]*r[0]+A[7]*r[1]+A[8]*r[2],f.s+f.go*step,f,0);
  const turning=(q,w)=>tipped(q)?bodies.find(b=>b.sim===q.sim&&b.i===q.i).spin.reduce((n,k)=>blend3(n,1,linkedAxis(sims[q.sim],k-from[q.sim]),V[k]),w):w; // how a brake on what tips turns
  const alongLane=(f,v)=>{const T=inCar(f.Tx,f.Ty,f.Tz);f.go=along3(v,T)/f.G;return T;};
  const rises=f=>{const k=-f.n*f.ru/f.G;return inCar(f.Ux+k*f.Tx,f.Uy+k*f.Ty,f.Uz+k*f.Tz);}; // the way in which the height above the floor grows
  /* the masses: {m, r, I: about its middle, spin: the joints it turns with, axes: about which, tips: carried by what tips}, and M, which is the same as long as no joint moves */
  let M,solve,fixedM=null,pinned='';const bodies=[{m:car.body.m,r:[car.body.x-ox,car.body.y-oy,car.body.z-car.ground],I:car.body.I,ways:null,spin:[],axes:[]},...flex.map((f,sec)=>({m:f.m,I:f.I,spin:[],axes:[],sim:-1,sec,p:[f.x,f.y,f.z]}))];
  sims.forEach((sim,g)=>sim.list.forEach((b,i)=>{const spin=[];for(let k=i;k>=0;k=sim.list[k].up)if(sim.list[k].model.angle)spin.push(from[g]+k);bodies.push({m:b.m,I:[[b.j/2,0,0],[0,b.j/2,0],[0,0,b.j]],spin,axes:spin.map(()=>[0,0,1]),tips:sim.tilts,sim:g,i,sec:sim.sec??-1,p:[b.x,b.y,b.z]});}));
  const weigh=()=>{
    M=Array.from({length:N},(_,i)=>fixedM?fixedM[i].slice():new Float64Array(N));
    bodies.forEach(b=>{if(!b.p&&fixedM)return;
      if(b.p){const p=b.sim<0?b.p:linkedPoint(sims[b.sim],b.i,b.p);b.r=raised(b,p);b.ways=waysOf(b,p);if(b.tips){b.I=linkedInertia(sims[b.sim],b.i);b.axes=b.spin.map(k=>linkedAxis(sims[b.sim],k-from[b.sim]));}}
      const J=[[1,0,0],[0,1,0],[0,0,1],[0,-b.r[2],b.r[1]],[b.r[2],0,-b.r[0]],[-b.r[1],b.r[0],0]],at=[0,1,2,3,4,5];(b.ways||[]).forEach(([k,x,y,z])=>{J.push([x,y,z]);at.push(k);});
      at.forEach((i,a)=>at.forEach((j,c)=>{M[i][j]+=b.m*along3(J[a],J[c]);}));
      for(let i=0;i<3;i++)for(let j=0;j<3;j++)M[3+i][3+j]+=b.I[i][j];
      b.spin.forEach((k,n)=>{const h=b.I.map(r=>along3(r,b.axes[n]));for(let i=0;i<3;i++){M[3+i][k]+=h[i];M[k][3+i]+=h[i];}b.spin.forEach((l,o)=>{M[k][l]+=along3(h,b.axes[o]);});});
      if(!b.p)fixedM=M.map(r=>r.slice());
    });
    joints.forEach(j=>{M[j.at][j.at]+=Math.max(0,j.sim.list[j.k].model.inertia-M[j.at][j.at]);});
    unpin();
  };
  const unpin=()=>{pinned=[...pins].join();solve=factored(M,indices.filter(k=>!pins.has(k)));};
  // how heavy the car is at a point in one direction, and at least in any
  const heavyAt=(r,ways,d)=>{row.fill(0);loadTo(row,r,ways,d);gives.fill(0);solve(row,gives);let v=0;for(let k=0;k<N;k++)v+=row[k]*gives[k];return 1/v;};
  const lightest=(r,ways)=>Math.min(heavyAt(r,ways,[1,0,0]),heavyAt(r,ways,[0,1,0]),heavyAt(r,ways,[0,0,1]));
  weigh();tires.forEach(q=>{q.m=heavyAt(q.r,q.ways,[0,0,1]);q.least=Math.min(WHEELS/4,lightest([q.r[0],q.r[1],0],q.ways));});
  [...rollers,...feet,...brakes].forEach(q=>{q.least=lightest(q.r,q.ways);q.m=heavyAt(q.r,q.ways,[0,0,1]);});
  const origin=spot(),probe=spot(),air=new Float64Array(tires.length),load=new Array(car.tires.length).fill(0),held2=new Array(brakes.length).fill(0),push=new Array(rollers.length).fill(0);
  const radius=middle/2,longest=(track.to-track.from)/car.speed*4;let steps=0,left=null,off=null,was=-1,moved=false;const mass=bodies.reduce((n,b)=>n+b.m,0);
  for(let t=0;t<longest;t+=step,steps++){
    const w=[V[3],V[4],V[5]],v=[V[0],V[1],V[2]],down=inCar(0,0,-GRAVITY);Q.fill(0);
    if(moved){weigh();if(flex.length)tires.forEach(q=>{q.r[2]=q.high+up(q);});rollers.forEach(q=>{if(moves(q))roll(q);});feet.forEach(q=>{if(moves(q))place(q);});brakes.forEach(q=>{if(moves(q))laid(q);});moved=false;}else if(joints.length&&pinned!==[...pins].join())unpin();
    const base=blend3(down,1,across3(w,v),-1);
    bodies.forEach(b=>{ // its weight, and what keeps going straight on while the car turns
      const go=[0,0,0],spin=[0,0,0];(b.ways||[]).forEach(([k,x,y,z])=>{go[0]+=x*V[k];go[1]+=y*V[k];go[2]+=z*V[k];});b.spin.forEach((k,n)=>{for(let i=0;i<3;i++)spin[i]+=b.axes[n][i]*V[k];});
      let swing=across3(w,blend3(across3(w,b.r),1,go,2));
      if(b.tips)b.spin.forEach((k,n)=>b.ways.forEach(([l,x,y,z])=>{if(l>=k)swing=blend3(swing,1,across3(b.axes[n],[x,y,z]),V[k]*V[l]*(l>k?2:1));}));loadTo(Q,b.r,b.ways,[b.m*(base[0]-swing[0]),b.m*(base[1]-swing[1]),b.m*(base[2]-swing[2])]);
      const all=[w[0]+spin[0],w[1]+spin[1],w[2]+spin[2]],L=[along3(b.I[0],all),along3(b.I[1],all),along3(b.I[2],all)];let gyro=across3(all,L);if(b.tips){const c=across3(w,spin);gyro=gyro.map((v,i)=>v+along3(b.I[i],c));}
      Q[3]-=gyro[0];Q[4]-=gyro[1];Q[5]-=gyro[2];b.spin.forEach((k,n)=>{Q[k]-=along3(gyro,b.axes[n]);});
    });
    // tyres, each at both edges: friction against the slip between tread and floor; all four turn together, there is no differential
    let held=0;load.fill(0);
    tires.forEach((q,k)=>{
      const f=onTrack(q.r,q.f),U=rises(f),lean=along3(U,right),flat=Math.sqrt(1-lean*lean),deep=q.R*flat-f.h;air[k]=-deep;
      const to=blend3(U,-q.R/flat,right,q.R*lean/flat),r=[q.r[0]+to[0],q.r[1]+to[1],q.r[2]+to[2]],v=speedAt(r,q.ways);alongLane(f,v);if(deep<=0)return;
      const force=TIRE_RATE/2*deep-q.damp*Math.sqrt(TIRE_RATE*q.m)*along3(v,U);if(force<=0)return;
      const e=straight3(across3(U,right)),side=across3(e,U),l=along3(v,e)-u*q.ratio,a=along3(v,side),soft=Math.max(TIRE_SLIP,q.grip*force*step/q.least),k2=q.grip*force/Math.sqrt(l*l+a*a+soft*soft);
      loadTo(Q,r,q.ways,[U[0]*force-k2*(l*e[0]+a*side[0]),U[1]*force-k2*(l*e[1]+a*side[1]),U[2]*force-k2*(l*e[2]+a*side[2])]);held+=k2*l*q.ratio;load[q.k]+=force/1e6;
    });
    const faster=(car.pull*(1-u/car.speed)+held)/WHEELS,spin=SPINNING*radius; // the wheels turn about −right: what speeds them up tips the car the other way
    u+=step*faster;{const g=across3(w,right);for(let k=0;k<3;k++)Q[3+k]+=spin*(faster*right[k]+u*g[k]);}
    // rollers against the walls; one that has climbed over its wall rests on it
    rollers.forEach((q,k)=>{
      push[k]=0;
      const f=onTrack(q.r,q.f),wall=f.n>=0?1:-1,near=wall*f.n+q.radius+ROLLER.high/2>=track.half;if(!near){q.over=false;f.go=along3(speedAt(q.r,q.ways),inCar(f.Tx,f.Ty,f.Tz))/f.G;return;}
      const m=wall*f.h*f.ru/f.G,W=inCar(wall*f.Rx+m*f.Tx,wall*f.Ry+m*f.Ty,wall*f.Rz+m*f.Tz),tip=along3(W,q.axis),flat=Math.sqrt(Math.max(1e-6,1-tip*tip)),edge=ROLLER.high/2*tip/(Math.abs(tip)+0.03);
      const deep=wall*f.n+q.radius*flat+edge*tip-track.half,to=blend3(W,q.radius/flat,q.axis,edge-q.radius*tip/flat),r=[q.r[0]+to[0],q.r[1]+to[1],q.r[2]+to[2]],v=speedAt(r,q.ways),T=alongLane(f,v);
      if(deep<=0){q.over=false;return;}
      const U=rises(f),low=f.h+along3(to,U)-ROLLER.high/2;if(low>=track.wall)q.over=true;
      if(q.over){
        const force=low<track.wall?FLOOR_RATE*(track.wall-low)-2*scrapeDamp*Math.sqrt(FLOOR_RATE*q.m)*along3(v,U):0;if(force<=0)return;
        const slip=blend3(v,1,U,-along3(v,U)),soft=Math.max(DRAG_SLIP,SCRAPE.grip*force*step/q.least),k2=SCRAPE.grip*force/Math.hypot(...slip,soft);loadTo(Q,r,q.ways,blend3(U,force,slip,-k2));return;
      }
      const force=WALL_RATE*deep+2*q.damp*Math.sqrt(WALL_RATE*heavyAt(r,q.ways,W))*along3(v,W);if(force<=0)return;
      // it rolls along the wall at right angles to its axle; across that it slides
      let e=straight3(across3(W,q.axis));if(along3(e,T)<0)e=blend3(e,-1,e,0);const across=across3(W,e),l=along3(v,e),a=along3(v,across);
      const drag=q.drag*force*Math.tanh(l/Math.max(DRAG_SLIP,q.drag*force*step/q.least)),soft=Math.max(DRAG_SLIP,q.slide*force*step/q.least),slide=q.slide*force*a/Math.sqrt(a*a+soft*soft);
      loadTo(Q,r,q.ways,[-force*W[0]-drag*e[0]-slide*across[0],-force*W[1]-drag*e[1]-slide*across[1],-force*W[2]-drag*e[2]-slide*across[2]]);
      const N=force/1e6;push[k]=wall*N;out.peak[k]=Math.max(out.peak[k],N);if(turn>=0)out.turns[turn].peak[k]=Math.max(out.turns[turn].peak[k],N);
    });
    // other parts that come down on the floor
    if(steps%every===0)feet.forEach(q=>{const f=onTrack(q.r,q.f);f.go=0;q.near=f.h<SCRAPE.near&&f.h>-SCRAPE.near*2;});
    feet.forEach(q=>{
      if(!q.near)return;const f=onTrack(q.r,q.f),v=speedAt(q.r,q.ways);alongLane(f,v);if(f.h>=0)return;
      const U=rises(f),force=-FLOOR_RATE*f.h-2*scrapeDamp*Math.sqrt(FLOOR_RATE*q.m)*along3(v,U);if(force<=0)return;if(f.h<-0.02&&!out.scrapes.includes(q.name))out.scrapes.push(q.name);
      const slip=blend3(v,1,U,-along3(v,U)),soft=Math.max(DRAG_SLIP,SCRAPE.grip*force*step/q.least);loadTo(Q,q.r,q.ways,blend3(U,force,slip,-SCRAPE.grip*force/Math.hypot(...slip,soft)));
    });
    // brakes: soft all over, so each cell pushes for itself; the floor is taken from three places along the sponge
    brakes.forEach((q,k)=>{
      held2[k]=0;const half=q.l/2;
      if(steps%every===0){const f=onTrack(q.r,q.f[1]);f.go=0;q.near=f.h<half+q.w/4+4&&f.h>-20;if(!q.near)q.f.forEach(o=>{o.s=f.s;o.leg=f.leg;o.go=0;});}
      if(!q.near)return;
      const h=q.f.map((f,i)=>{const r=blend3(q.r,1,q.Y,(i-1)*half);onTrack(r,f);alongLane(f,speedAt(r,q.ways));return f.h;}),U=rises(q.f[1]),tilt=along3(q.X,U);
      if(Math.min(...h)-Math.abs(tilt)*q.w/2>=0)return;
      const b=(h[2]-h[0])/q.l,c=(h[2]+h[0]-2*h[1])/2/half/half,sink=along3(speedAt(q.r,q.ways),U),wq=turning(q,w),sx=along3(across3(wq,q.X),U),sy=along3(across3(wq,q.Y),U),cells=q.cells,felt=out.brakes[k].felt;let N=0,nx=0,ny=0;
      for(let i=0;i<cells.length;i++){
        const o=cells[i],deep=-(h[1]+b*o.y+c*o.y*o.y+tilt*o.x)/q.step;if(deep<=0)continue;
        const j=Math.min(o.F.length-2,Math.floor(deep)),n=(o.F[j]+(o.F[j+1]-o.F[j])*(deep-j))*Math.min(3,Math.max(0,1-FOAM_LOSS*(sink+sx*o.x+sy*o.y)));N+=n;nx+=n*o.x;ny+=n*o.y;felt[i]+=n*step/1e6;
      }
      if(N<=0)return;
      const r=blend3(blend3(q.r,1,q.X,nx/N),1,q.Y,ny/N),ways=moves(q)?waysOf(q,[r[0]+ox,r[1]+oy,r[2]+car.ground-up(q)]):null,v=speedAt(r,ways),slip=blend3(v,1,U,-along3(v,U)),soft=Math.max(DRAG_SLIP,q.grip*N*step/q.least),k2=q.grip*N/Math.hypot(...slip,soft);
      loadTo(Q,r,ways,blend3(U,N,slip,-k2));held2[k]=N/1e6;
      const f=q.f[1],part=track.legs[f.leg].part,got=out.brakes[k].parts;let sum=got.get(part);if(!sum)got.set(part,sum={way:0,lost:0,peak:0});
      sum.way+=Math.hypot(...slip)*step;sum.lost+=k2*along3(slip,inCar(f.Tx,f.Ty,f.Tz))*step/(mass+WHEELS)/1000;sum.peak=Math.max(sum.peak,N/1e6);
    });
    if(steps%every===0){
      const f=onTrack([0,0,0],origin),T=inCar(f.Tx,f.Ty,f.Tz),R=inCar(f.Rx,f.Ry,f.Rz),U=inCar(f.Ux,f.Uy,f.Uz),deg=180/Math.PI,go=Math.hypot(...v),part=track.legs[f.leg].part;f.go=along3(v,T)/f.G;
      const yaw=-Math.atan2(along3(ahead,R),along3(ahead,T))*deg,pitch=Math.asin(along3(ahead,U))*deg,roll=-Math.asin(along3(right,U))*deg,high=Math.min(...air);
      while(turn+1<track.turns.length&&f.s>=track.turns[turn+1].from)turn++;
      if(keep)out.frames.push({t,x:pos[0],y:pos[1],z:pos[2],turn:turned.slice(),q:sims.map(q=>q.q.slice()),flex:flex.map(q=>q.q[0]),push:push.slice(),load:load.slice(),brake:held2.slice(),s:f.s,n:f.n,yaw,pitch,roll,air:Math.max(0,high)});
      if(part!==was){if(was>=0)out.pace.set(was,go/1000);was=part;}out.time=t;out.last=go/1000;
      if(high>FLYING){if(left===null){left=f.s;off={speed:go/1000,nose:Math.asin(A[6]*ahead[0]+A[7]*ahead[1])*deg};}if(high>out.fly.high)Object.assign(out.fly,{high,part},off);out.fly.long=Math.max(out.fly.long,f.s-left);}else left=null;
      walls.forEach(q=>{
        if(q.hit)return;
        for(const a of q.pts){place(Object.assign(q,{p:a}));probe.s=f.s;probe.leg=f.leg;probe.go=0;track.find(pos[0]+A[0]*q.r[0]+A[1]*q.r[1]+A[2]*q.r[2],pos[1]+A[3]*q.r[0]+A[4]*q.r[1]+A[5]*q.r[2],pos[2]+A[6]*q.r[0]+A[7]*q.r[1]+A[8]*q.r[2],f.s,probe,3);if(Math.abs(probe.n)>track.half+HIT&&probe.h<track.wall){q.hit=true;out.hits.push(q.name);return;}}
      });
      joints.forEach((j,k)=>{const q=j.sim.q[j.k],m=out.travel[k];m.lo=Math.min(m.lo,q);m.hi=Math.max(m.hi,q);j.model.coils.forEach(o=>o.id===null||out.coils.set(o.id,Math.min(out.coils.get(o.id)??Infinity,coilLength(j.model,o,q))));});
      track.turns.forEach((q,k)=>{ // also the one just left when the next begins at once
        const r=out.turns[k],inward=yaw*q.dir;if(f.s<q.to||k<turn&&r.exit!==null)return;
        if(r.exit===null){r.exit=r.most=inward;r.speed=go/1000;}else if(Math.abs(inward)>Math.abs(r.most))r.most=inward;
      });
      if(f.s>=track.to)return out;
      const end=Math.abs(f.n)>track.half||f.h<-20||f.h>400?'out':along3([0,0,1],U)<0.2?'over':Math.abs(yaw)>80?'spun':go<0.1*car.speed?'stuck':null;
      if(end){out.end=end;out.part=part;return out;}
      if(steps%(every*20)===0)yield;
    }
    // speeds after the step: (M + step·C) V' = M V + step·Q, each joint within what its stops and its springs allow
    let next;
    if(!joints.length){next=new Float64Array(N);solve(Q,next);for(let k=0;k<N;k++)next[k]=V[k]+step*next[k];}
    else{
      const oiled=M;M=M.map(r=>r.slice());const rhs=Array.from(Q,(q,i)=>{const r=M[i];let v=step*q;for(let k=0;k<N;k++)v+=r[k]*V[k];return v;});
      joints.forEach(j=>{
        const{model}=j,q=j.sim.q[j.k],v=V[j.at],slow=model.angle?0.005:0.05;M[j.at][j.at]+=step*model.c;j.pin=null;
        if(model.lo===model.hi)j.pin={to:0,lo:-Infinity,hi:Infinity,fixed:true};
        else if(model.held&&q===0)j.pin={to:0,lo:model.hi?pushAt(model,0,1):-Infinity,hi:model.lo?pushAt(model,0,-1):Infinity,zero:true};
        else{
          rhs[j.at]+=step*pushAt(model,q);const back=v=>Math.abs(v)>slow?-STOP_KEEP*v:0;
          if(q<=model.lo)j.pin={to:v<0?back(v):0,lo:0,hi:Infinity};else if(q>=model.hi)j.pin={to:v>0?back(v):0,lo:-Infinity,hi:0};
        }
      });
      pins=new Set(joints.filter(j=>j.pin).map(j=>j.at));
      for(let round=0;round<=joints.length;round++){
        next=new Float64Array(N);joints.forEach(j=>{if(pins.has(j.at))next[j.at]=j.pin.to;});
        factored(M,indices.filter(k=>!pins.has(k)))(rhs,next);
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
      M=oiled;
    }
    V=next;for(let k=0;k<3;k++)pos[k]+=step*(A[k*3]*V[0]+A[k*3+1]*V[1]+A[k*3+2]*V[2]);
    const a=V[3]*step/2,b=V[4]*step/2,c=V[5]*step/2,[q0,q1,q2,q3]=turned,to=[q0-q1*a-q2*b-q3*c,q1+q0*a+q2*c-q3*b,q2+q0*b+q3*a-q1*c,q3+q0*c+q1*b-q2*a],l=Math.hypot(...to);turned=to.map(x=>x/l);A=turnOf(turned);
    joints.forEach((j,n)=>{
      const{model,sim,k}=j,was=sim.q[k];let q=was+step*V[j.at];if(model.held&&was*q<0)q=0;
      if(q<=model.lo||q>=model.hi){q=q<=model.lo?model.lo:model.hi;if(q&&model.lo!==model.hi)out.travel[n].stop=true;}
      if(q!==was)moved=true;sim.q[k]=q;
    });
  }
  out.end='stuck';out.part=track.legs[origin.leg].part;return out;
}
/* The car of a frame. at(sim, i, [x, y], z, sec): where a point of the board is on the track; turn: rows of the matrix from the board to
   the track, for what is fixed to the car; turned(sim, i): radians that a carried plate has turned on the board. */
export function cornerPose(car,frame){
  const sims=car.sims.map((s,g)=>({...s,q:frame.q[g]})),A=turnOf(frame.turn);
  const at=(sim,i,p,z=car.ground,sec=-1)=>{const b=sim<0?[p[0],p[1],z]:linkedPoint(sims[sim],i,[p[0],p[1],z]),x=b[0]-car.o[0],y=b[1]-car.o[1],h=b[2]-car.ground+(sec>=0?frame.flex[sec]:0);return[frame.x+A[0]*x+A[1]*y+A[2]*h,frame.y+A[3]*x+A[4]*y+A[5]*h,frame.z+A[6]*x+A[7]*y+A[8]*h];};
  return{at,turn:A,turned:(sim,i)=>sim<0?0:linkedTurn(sims[sim],i)};
}

/* ---------- all the cases ----------
   Grip, bounce and drag are not known well, so each is tried as given, lower and higher: 27 runs, the one as given first.
   The friction of the brakes goes with the drag. */
const LEVELS=[0,-1,1];
export const CORNER_CASES=LEVELS.flatMap(grip=>LEVELS.flatMap(bounce=>LEVELS.map(drag=>({grip,bounce,drag}))));
export function cornerCase(car,{grip,bounce,drag}){
  return{...car,tires:car.tires.map(q=>({...q,grip:q.grip*(1+grip*q.off.grip),bounce:Math.min(0.95,q.bounce*(1+bounce*q.off.bounce))})),rollers:car.rollers.map(r=>({...r,bounce:Math.min(0.95,r.bounce*(1+bounce*r.off.bounce)),drag:r.drag*(1+drag*r.off.drag),slide:r.slide*(1+drag*r.off.slide)})),brakes:(car.brakes||[]).map(q=>({...q,grip:q.grip*(1+drag*q.off)}))};
}
/* What the runs (in the order of CORNER_CASES, or the first of them) say together: ranges [lo, hi], how many did not get
   through (ends: {end, n, parts of the track}), flew or had a part in the wall or on the floor, and which of the three changes the angle most: {key, by: degrees}, null when all are close. */
export function cornerSummary(runs){
  const range=pick=>{const v=runs.map(pick).filter(Number.isFinite);return v.length?[Math.min(...v),Math.max(...v)]:null;},through=runs.filter(r=>r.end==='done');
  let main=null;
  if(runs[0].turns.length&&runs.length===CORNER_CASES.length&&through.length===runs.length){
    const by=['grip','bounce','drag'].map(key=>{ // between the averages at its three levels
      const mean=LEVELS.map(l=>{const v=runs.filter((_,i)=>CORNER_CASES[i][key]===l);return v[0].turns.map((_,k)=>v.reduce((n,r)=>n+r.turns[k].most,0)/v.length);});
      return{key,by:Math.max(...mean[0].map((_,k)=>{const at=mean.map(m=>m[k]);return Math.max(...at)-Math.min(...at);}))};
    }).sort((a,b)=>b.by-a.by);
    if(by[0].by>=0.1)main=by[0];
  }
  return{n:runs.length,turns:runs[0].turns.map((_,k)=>{const get=pick=>range(r=>pick(r.turns[k])??NaN),peaks=runs[0].peak.map((_,i)=>get(q=>q.peak[i])),top=peaks.reduce((b,v,i)=>v[1]>peaks[b][1]?i:b,0);return{exit:get(q=>q.exit),most:get(q=>q.most),speed:get(q=>q.speed),push:peaks[top],by:top};}),
    peak:runs[0].peak.map((_,k)=>range(r=>r.peak[k])),
    ends:['out','over','stuck','spun'].map(end=>{const bad=runs.filter(r=>r.end===end);return{end,n:bad.length,parts:[...new Set(bad.map(r=>r.part))].sort((a,b)=>a-b)};}).filter(q=>q.n),
    fly:runs.map(r=>r.fly).reduce((b,q)=>q.high>b.high?q:b),high:range(r=>r.fly.high),long:range(r=>r.fly.long),brakes:runs[0].brakes.map((_,k)=>[...new Set(runs.flatMap(r=>[...r.brakes[k].parts.keys()]))].sort((a,b)=>a-b).map(part=>{const get=key=>range(r=>r.brakes[k].parts.get(part)?.[key]??0);return{part,way:get('way'),lost:get('lost'),peak:get('peak')};})),
    scrapes:[...new Set(runs.flatMap(r=>r.scrapes))],hit:runs.filter(r=>r.hits.length).length,hits:[...new Set(runs.flatMap(r=>r.hits))],
    travel:runs[0].travel.map((m,k)=>({id:m.id,lo:Math.min(...runs.map(r=>r.travel[k].lo)),hi:Math.max(...runs.map(r=>r.travel[k].hi)),stop:runs.filter(r=>r.travel[k].stop).length})),
    coils:new Map([...runs[0].coils.keys()].map(id=>[id,Math.min(...runs.map(r=>r.coils.get(id)??Infinity))])),main};
}

// Open Jig Studio — plates that screws hold together, moving as one linkage: which plates a motion takes along, and
// the movement of motions that carry each other. Neither the page nor S is touched. Each motion keeps its own value q
// and its model of motion.js: whoever carries it moves both ends of its springs, so their force depends on q alone.
// The motions act on each other through their masses and through the hand that pulls (centrifugal force is left out).
// One that tips (model.tilt) carries what is on it through space: sim.tilts says that heights count. It is never carried itself.
import { GRAVITY, STEP, coilsOf, movedPlates, movedPoint, movedWay, moveOn, plateMass, pushAt } from './motion.js';
import { SCREW, alignedHoles, screwAt } from './screws.js';
import { D2R, xform } from './state.js';

const HAND=2,STOP_BOUNCE=0.2; // N/mm: how firmly the hand pulls; the part of the speed left after a stop

/* ---------- who goes with whom ---------- */
/* Map of motion id → {body: uids that move as one with its target, parent: id of the motion that carries it or null,
   problem: null or 'locked', screw: id of the screw that locks it, loose: a screw at its pivot would carry it along}. */
export function linkages(motions,coils,plates,screws){
  const at=new Map(screws.map(s=>[s,screwAt(s,plates)])),live=screws.filter(s=>at.get(s)),up=new Map(plates.map(i=>[i.uid,i.uid]));
  const root=uid=>{while(up.get(uid)!==uid)uid=up.get(uid);return uid;},tie=uids=>{uids.forEach(u=>up.set(root(u),root(uids[0])));};
  const of=new Map(motions.map(m=>[m,movedPlates(m,plates).map(i=>i.uid)])),pivot=m=>{const i=m.kind==='turn'&&m.pivot&&plates.find(p=>p.uid===m.pivot.uid);return i?xform(i,[m.pivot.x,m.pivot.y]):null;};
  const targets=new Map(motions.map(m=>[m,new Set(of.get(m))]));
  if(live.length)motions.forEach(m=>{if(of.get(m).length)tie(of.get(m));});
  live.filter(s=>s.kind==='fixed').forEach(s=>tie(s.holes.map(h=>h.uid)));
  // about an axle turn the plates of the motions that have their pivot there; the others hold together
  const axles=live.filter(s=>s.kind==='axle').map(s=>{
    const p=at.get(s),uids=s.holes.map(h=>h.uid),turning=motions.filter(m=>{const c=pivot(m);return c&&Math.hypot(c[0]-p[0],c[1]-p[1])<=SCREW.reach&&uids.some(u=>root(u)===root(of.get(m)[0]));});
    return{s,turning,rest:uids.filter(u=>!turning.some(m=>root(of.get(m)[0])===root(u)))};
  });
  axles.forEach(a=>{if(a.rest.length)tie(a.rest);});
  const links=new Map();
  motions.forEach(m=>{
    const own=of.get(m),r=own.length?root(own[0]):null,body=live.length?plates.filter(i=>root(i.uid)===r).map(i=>i.uid):own;
    const axle=axles.find(a=>a.turning.includes(m)),held=uid=>uid!==undefined&&!targets.get(m).has(uid)&&body.includes(uid);
    // held fast: by its pivot, its direction or a spring on a plate that should stay, by its carrier, or with another motion
    const outside=[...m.kind==='slide'?[]:[m.pivot?.uid],...m.kind==='turn'?[]:[m.dir?.uid],...coilsOf(m,coils).map(q=>q.uid)].find(held);
    const twin=live.length?motions.find(o=>o!==m&&of.get(o).length&&root(of.get(o)[0])===r):null,base=axle?.rest.length?root(axle.rest[0]):null;
    const locked=outside!==undefined||!!twin||base===r&&base!==null;
    links.set(m.id,{body,parent:null,problem:locked?'locked':null,screw:null,loose:false,base});
    if(locked){
      const other=outside??(twin?of.get(twin)[0]:axle.rest[0]);
      const by=live.filter(s=>s!==axle?.s&&s.holes.some(h=>body.includes(h.uid)));
      links.get(m.id).screw=(by.find(s=>s.holes.some(h=>targets.get(m).has(h.uid))&&s.holes.some(h=>h.uid===other))||by.find(s=>s.holes.some(h=>targets.get(m).has(h.uid))&&s.holes.some(h=>!targets.get(m).has(h.uid)))||by[0]||axle?.s)?.id??null;
    }
  });
  motions.forEach(m=>{const l=links.get(m.id);if(l.base===null||l.problem)return;const p=motions.find(o=>o!==m&&links.get(o.id).body.includes(l.base));l.parent=p?p.id:null;});
  // a ring of motions that carry each other cannot move
  motions.forEach(m=>{
    const seen=[];let id=m.id;while(id!==null&&!seen.includes(id)){seen.push(id);id=links.get(id).parent;}
    if(id===m.id)links.get(m.id).ring=axles.find(a=>a.turning.includes(m))?.s.id??null;
  });
  links.forEach(l=>{if(l.ring!==undefined){l.problem='locked';l.screw=l.ring;l.parent=null;delete l.ring;}delete l.base;});
  motions.forEach(m=>{ // a pivot without its screw, on something that moves
    const c=pivot(m),l=links.get(m.id);if(!c||l.problem||axles.some(a=>a.turning.includes(m)))return;
    l.loose=alignedHoles(plates,c).some(h=>!l.body.includes(h.uid)&&motions.some(o=>o!==m&&links.get(o.id).body.includes(h.uid)));
  });
  return links;
}
// The motions that move together with one of them, each after the one that carries it.
export function linkIds(links,id){
  let top=id;while(links.get(top).parent!==null)top=links.get(top).parent;
  return below(links,top);
}
function below(links,id){return[id,...[...links].filter(([,l])=>l.parent===id).flatMap(([k])=>below(links,k))];}
// The plates that go along when a motion moves.
export function rides(links,id){return[...new Set(below(links,id).flatMap(k=>links.get(k).body))];}

/* ---------- where everything is ---------- */
// A motion that cannot move (its model has a problem) goes along with the one that carries it.
const stillModel=()=>({still:true,turn:false,tilt:false,angle:false,weight:null,pivot:null,dir:[1,0],inertia:1,c:0,coils:[],lo:0,hi:0,held:false});
/* models: id → model of motion.js or {problem}. at: index of the motion in hand. q, v: of each motion. */
export function startLink(id,links,models,plates,motions){
  const ids=linkIds(links,id),tilts=ids.some(k=>models.get(k).tilt),list=ids.map(k=>{
    const l=links.get(k),m=motions.find(o=>o.id===k),known=models.get(k).problem?stillModel():models.get(k),model=known.weight&&ids.length>1?{...known,weight:null}:known; // linkWeight() has the weight of all
    const parts=l.body.map(uid=>{const i=plates.find(q=>q.uid===uid);return{...plateMass(i),z:i.z+i.thick/2};}),sum=parts.reduce((n,p)=>n+p.m,0)||1,x=parts.reduce((n,p)=>n+p.m*p.x,0)/sum,y=parts.reduce((n,p)=>n+p.m*p.y,0)/sum;
    const z=parts.reduce((n,p)=>n+p.m*p.z,0)/sum,about=(u,v,k)=>parts.reduce((n,p)=>n+(p[k]||0)+p.m*(p[u]-{x,y,z}[u])*(p[v]-{x,y,z}[v]),0);
    const spread=tilts&&{xx:about('x','x','xx'),yy:about('y','y','yy'),zz:about('z','z'),xy:about('x','y','xy'),xz:about('x','z'),yz:about('y','z')};
    return{...tilts?{z,I:[[spread.yy+spread.zz,-spread.xy,-spread.xz],[-spread.xy,spread.xx+spread.zz,-spread.yz],[-spread.xz,-spread.yz,spread.xx+spread.yy]]}:{},id:k,model,up:l.parent===null?-1:ids.indexOf(l.parent),uids:l.body,m:sum+m.extra,x,y,j:parts.reduce((n,p)=>n+p.j+p.m*((p.x-x)**2+(p.y-y)**2),0)};
  });
  return{list,tilts,at:ids.indexOf(id),q:list.map(()=>0),v:list.map(()=>0),left:0};
}
// Where a point (as the plates lie) of the i-th motion is now; i −1: it stays.
export function linkedPoint(sim,i,p){for(;i>=0;i=sim.list[i].up)p=movedPoint(sim.list[i].model,p,sim.q[i]);return p;}
export function linkedTurn(sim,i){let a=0;for(;i>=0;i=sim.list[i].up)if(sim.list[i].model.turn)a+=sim.q[i];return a;}
// The same for a direction [x, y, z], and the axis that the k-th motion turns or tips about now.
export function linkedWay(sim,i,d){for(;i>=0;i=sim.list[i].up)d=movedWay(sim.list[i].model,d,sim.q[i]);return d;}
export function linkedAxis(sim,k){const{model,up}=sim.list[k];return linkedWay(sim,up,model.tilt?[model.dir[0],model.dir[1],0]:[0,0,1]);}
// The inertia (3 × 3) of the i-th motion about its middle as it is turned now. Only when sim.tilts
export function linkedInertia(sim,i){
  const R=[[1,0,0],[0,1,0],[0,0,1]].map(d=>linkedWay(sim,i,d)),{I}=sim.list[i]; // R[k]: where the k-th direction of the board points
  return[0,1,2].map(a=>[0,1,2].map(b=>{let n=0;for(let k=0;k<3;k++)for(let l=0;l<3;l++)n+=R[k][a]*I[k][l]*R[l][b];return n;}));
}
// The other way round: which point of the i-th motion, as the plates lie, is now at p.
export function restPoint(sim,i,p){
  if(sim.tilts){const chain=[];for(;i>=0;i=sim.list[i].up)chain.unshift(i);chain.forEach(k=>{p=movedPoint(sim.list[k].model,p,-sim.q[k]);});return p;}
  const at=linkedPoint(sim,i,[0,0]),a=linkedTurn(sim,i),c=Math.cos(a),s=Math.sin(a),x=p[0]-at[0],y=p[1]-at[1];return[x*c+y*s,y*c-x*s];
}
// How a point of the i-th motion, now at p, goes when the k-th value grows: [x, y], with a height when sim.tilts, or null when it does not carry it.
export function wayOf(sim,i,k,p){
  while(i>=0&&i!==k)i=sim.list[i].up;if(i<0)return null;
  const{model,up}=sim.list[k];
  if(sim.tilts){
    if(!model.angle)return linkedWay(sim,up,[model.dir[0],model.dir[1],0]);
    const c=linkedPoint(sim,up,model.pivot),[u,v,w]=linkedAxis(sim,k),x=p[0]-c[0],y=p[1]-c[1],z=(p[2]??c[2])-(c[2]??p[2]??0);return[v*z-w*y,w*x-u*z,u*y-v*x];
  }
  if(model.turn){const c=linkedPoint(sim,up,model.pivot);return[c[1]-p[1],p[0]-c[0]];}
  const a=linkedTurn(sim,up),c=Math.cos(a),s=Math.sin(a);return[model.dir[0]*c-model.dir[1]*s,model.dir[0]*s+model.dir[1]*c];
}
export function linkMass(sim){
  const n=sim.list.length,M=Array.from({length:n},()=>new Array(n).fill(0));
  sim.list.forEach((b,i)=>{
    const p=linkedPoint(sim,i,sim.tilts?[b.x,b.y,b.z]:[b.x,b.y]),w=sim.list.map((_,k)=>wayOf(sim,i,k,p));
    if(sim.tilts){
      const I=linkedInertia(sim,i),axes=sim.list.map((_,k)=>linkedAxis(sim,k));
      for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(w[r]&&w[c])M[r][c]+=b.m*(w[r][0]*w[c][0]+w[r][1]*w[c][1]+w[r][2]*w[c][2])+(sim.list[r].model.angle&&sim.list[c].model.angle?axes[r].reduce((s,v,k)=>s+v*(I[k][0]*axes[c][0]+I[k][1]*axes[c][1]+I[k][2]*axes[c][2]),0):0);
      return;
    }
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(w[r]&&w[c])M[r][c]+=b.m*(w[r][0]*w[c][0]+w[r][1]*w[c][1])+(sim.list[r].model.turn&&sim.list[c].model.turn?b.j:0);
  });
  sim.list.forEach((b,i)=>{M[i][i]+=Math.max(0,b.model.inertia-M[i][i]);}); // what motion.js takes for the lightest
  return M;
}

// What the weight of all that it carries does along the k-th value, when several move together.
function linkWeight(sim,k){
  if(!sim.tilts)return 0;
  return sim.list.reduce((n,b,i)=>{const w=wayOf(sim,i,k,linkedPoint(sim,i,[b.x,b.y,b.z]));return w?n-b.m*GRAVITY*w[2]:n;},0);
}

/* ---------- held by the hand ---------- */
// The point p (as the plates lie) of the i-th motion is pulled towards a place of the board: every motion goes where the
// springs and the hand balance, or to its stop. A spring put in under pressure therefore gives way later.
export function holdLink(sim,i,p,to){
  const slope=(k,side)=>{ // of the energy along the k-th value
    const now=linkedPoint(sim,i,p),w=wayOf(sim,i,k,now),hand=w?HAND*1e6*((now[0]-to[0])*w[0]+(now[1]-to[1])*w[1]):0;
    return hand-pushAt(sim.list[k].model,sim.q[k],side);
  };
  for(let round=0;round<60;round++){
    let most=0;
    sim.list.forEach((b,k)=>{
      const{model}=b,was=sim.q[k],set=q=>{sim.q[k]=q;};if(model.lo===model.hi||model.tilt)return; // the hand pulls along the board
      const way=was<model.hi&&slope(k,1)<0?1:was>model.lo&&slope(k,-1)>0?-1:0;if(!way)return;
      const end=way>0?model.hi:model.lo,on=q=>{set(q);return slope(k,-way)*way<0;}; // still on the way down
      let a=was,step=(model.hi-model.lo)/64;
      for(;;){const next=way>0?Math.min(end,a+step):Math.max(end,a-step);if(was*next<0&&a*next<0&&!on(0)){a=0;set(0);step=0;break;}if(on(next)){a=next;if(next===end)break;continue;}step=Math.abs(next-a);break;}
      if(a!==end&&step){let lo=a,hi=a+way*step;for(let n=0;n<40;n++){const mid=(lo+hi)/2;if(on(mid))lo=mid;else hi=mid;}a=Math.abs(hi)<1e-9?0:hi;}
      set(a);most=Math.max(most,Math.abs(a-was)*(model.angle?20:1));
    });
    if(most<1e-5)break;
  }
  sim.v.fill(0);sim.left=0;
}

/* ---------- let go ---------- */
const slowOf=m=>m.angle?0.005:0.05,weakOf=m=>(m.angle?0.01:0.002)*1e6;
// Goes on by dt seconds; false once everything has come to rest. One motion alone moves as in motion.js.
export function runLink(sim,dt){
  if(sim.list.length===1){
    const one={q:sim.q[0],v:sim.v[0],left:sim.left},on=!sim.list[0].model.still&&moveOn(sim.list[0].model,one,dt);
    sim.q[0]=one.q;sim.v[0]=one.v;sim.left=one.left;return on;
  }
  sim.left+=dt;
  while(sim.left>=STEP){sim.left-=STEP;if(!linkStep(sim))return false;}
  return true;
}
/* The speeds after a step solve (M + step·C) v' = M v + step·push, each within what its motion allows: none into a
   stop, and none out of 0 while springs that press both ways hold it there. Found one after the other, over and over. */
function linkStep(sim){
  const{list,q,v}=sim,n=list.length,M=linkMass(sim),h=STEP,down=list.map((_,i)=>linkWeight(sim,i));
  const rows=list.map(({model},i)=>{
    const end=q[i]<=model.lo?-1:q[i]>=model.hi?1:0,zero=model.held&&q[i]===0;
    // a spring that presses it to its stop gives it some speed in every step, which is no impact
    const back=end&&v[i]*end>Math.max(slowOf(model),2*h*Math.abs(pushAt(model,q[i])+down[i])/M[i][i])?-STOP_BOUNCE*v[i]:0;
    return{lo:model.lo===model.hi?0:end<0?back:-Infinity,hi:model.lo===model.hi?0:end>0?back:Infinity,
      push:(zero?[pushAt(model,0,1),pushAt(model,0,-1)]:[pushAt(model,q[i]),pushAt(model,q[i])]).map(v=>v+down[i]),free:M[i].reduce((s,m,k)=>s+m*v[k],0),d:M[i][i]+h*model.c};
  });
  const next=v.slice();
  for(let round=0;round<80;round++){
    let most=0;
    rows.forEach((r,i)=>{
      let rest=r.free;for(let k=0;k<n;k++)if(k!==i)rest-=M[i][k]*next[k];
      const more=rest+h*r.push[0],less=rest+h*r.push[1],to=Math.max(r.lo,Math.min(r.hi,more>0?more/r.d:less<0?less/r.d:0));
      most=Math.max(most,Math.abs(to-next[i])/(slowOf(list[i].model)));next[i]=to;
    });
    if(most<1e-6)break;
  }
  let on=false;
  list.forEach(({model},i)=>{
    const was=q[i],end=was<=model.lo?-1:was>=model.hi?1:0,force=pushAt(model,was,next[i]<0?-1:1)+down[i];let now=was+h*next[i];
    if(model.held&&was*now<0)now=0; // it goes through 0 with a step there
    if(now<=model.lo)now=model.lo;else if(now>=model.hi)now=model.hi;
    v[i]=next[i];q[i]=now;
    const kept=model.lo===model.hi||end&&force*end>=0||model.held&&now===0&&was===0;
    if(Math.abs(v[i])>slowOf(model)||!kept&&Math.abs(force)>=weakOf(model))on=true;
  });
  if(!on)v.fill(0);
  return on;
}

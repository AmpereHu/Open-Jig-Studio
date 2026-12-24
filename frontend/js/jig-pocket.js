// Open Jig Studio — the pocket jig: a printed jig whose face at the chassis follows it in steps. The CAD backend
// works out the steps (backend/container/pocket.py); here they get the holes and openings of the plate and become
// one closed mesh. Touches no page, so node can load it.
import { circlePoly, cleanPoly, cutHoles, drilledHoles, pointSegDist, polyEdgeDist, regionLoops, simplifyCollinear } from './geometry.js';
import { JIG_HOLD, holdLoops, isM2, stackTriangles } from './jig-hold.js';
import { templatePrint } from './jig-template.js';
import { pointInPoly } from './state.js';

/* mm. A groove round a drill guide in the back tells it from the other holes: groove deep, ring wide from the edge
   of the hole. hold: a guide with less than this of whole material round it does not lead a drill. */
export const JIG_POCKET={ring:1.2,groove:0.4,hold:1.5};

/* The jig as layers from the bed up, in plate coordinates (x and y not flipped), z from 0.
   inst: {outline, holes, slots, drilled, pocket}; pocket: {layers: [{z0, z1, loops}] from the bed (0) up, loops with
   the region on their left; face: 1 when the plate's own upper face is the one at the chassis, else -1}.
   Holes are as wide as in a template (templateLayers()). loose: guides with too little material round them. */
export function pocketLayers(inst){
  const loop=simplifyCollinear(cleanPoly(inst.outline)),steps=inst.pocket.layers;
  const openings=(inst.slots||[]).map(s=>simplifyCollinear(cleanPoly(s))).filter(s=>s.length>=3);
  const drilled=drilledHoles(inst.holes,inst.slots,inst.drilled);
  const list=cutHoles(inst.holes,inst.slots).filter(h=>pointInPoly(h[0],h[1],loop)).map(h=>{
    const d=drilled.find(q=>Math.abs(q[0]-h[0])<=1e-6&&Math.abs(q[1]-h[1])<=1e-6&&Math.abs(q[2]-h[2])<=1e-6),chassis=!!d&&d[3]>0,r=chassis?d[3]:h[2];
    return{hole:h,chassis,drill:!!d,r,want:d||isM2(h)?r+JIG_HOLD.guide/2:r};
  });
  const room=(q,r)=>loop.every((a,i)=>pointSegDist(q.hole[0],q.hole[1],a,loop[(i+1)%loop.length])>r+0.05)
    &&openings.every(s=>polyEdgeDist(q.hole[0],q.hole[1],s)>r+0.05)
    &&list.every(o=>o===q||Math.hypot(o.hole[0]-q.hole[0],o.hole[1]-q.hole[1])>r+Math.max(o.want,o.r)+0.05);
  list.forEach(q=>{q.r=room(q,q.want)?q.want:q.r;});
  const inside=flags=>flags.filter(Boolean).length%2===1;
  // whole material round the hole in this step: the ring crosses no edge, opening or other hole
  const whole=(q,{loops})=>{const[x,y]=q.hole,r=q.r+JIG_POCKET.ring;return inside(loops.map(l=>pointInPoly(x,y,l)))&&loops.every(l=>polyEdgeDist(x,y,l)>r+0.05)&&room(q,r);};
  const guides=list.filter(q=>q.chassis);
  guides.forEach(q=>{let h=0;for(const s of steps){if(!whole(q,s))break;h=s.z1;}q.held=h;});
  const marked=guides.filter(q=>q.held>JIG_POCKET.groove+0.05),cuts=[...openings,...list.map(q=>circlePoly(q.hole[0],q.hole[1],q.r))];
  const rings=marked.map(q=>circlePoly(q.hole[0],q.hole[1],q.r+JIG_POCKET.ring)),layers=[];
  const add=(z0,z1,loops,more)=>{
    const n=loops.length,all=[...cuts,...more],out=all.length?regionLoops([...loops,...all],f=>inside(f.slice(0,n))&&!f.slice(n).some(Boolean)):loops,done=holdLoops(out);
    if(done.length)layers.push({z0,z1,loops:done});
  };
  steps.forEach(({z0,z1,loops})=>{
    const at=rings.length?Math.min(Math.max(JIG_POCKET.groove,z0),z1):z0;
    if(at>z0+1e-6)add(z0,at,loops,rings);
    if(z1>at+1e-6)add(at,z1,loops,[]);
  });
  if(!layers.length||layers[0].z0>1e-6)throw new Error('nothing is left of the pocket jig');
  return{layers,guides:guides.map(q=>q.hole),loose:guides.filter(q=>q.held<JIG_POCKET.hold).map(q=>q.hole),
    locate:list.filter(q=>!q.chassis&&(q.drill||isM2(q.hole))).map(q=>q.hole)};
}
export const pocketThick=inst=>inst.pocket.layers[inst.pocket.layers.length-1].z1;
// pocketLayers() with its closed mesh (tris, null without mesh; needs Three.js). Kept like holdPlan().
const pocketCache=new Map();
export function pocketPlan(inst,mesh=false){
  const key=JSON.stringify([inst.outline,inst.holes,inst.slots,inst.drilled||[],inst.pocket.layers]);
  let plan=pocketCache.get(key);
  if(!plan){
    try{plan={...pocketLayers(inst),tris:null};}catch(err){plan={error:err};}
    pocketCache.set(key,plan);
    if(pocketCache.size>12)pocketCache.delete(pocketCache.keys().next().value);
  }
  if(mesh&&!plan.error&&!plan.tris)try{plan.tris=stackTriangles(plan.layers);}catch(err){plan.error=err;}
  if(plan.error)throw plan.error;
  return plan;
}
// The mesh for printing, back on the bed: a pocket in the plate's lower face is rolled over.
export function pocketPrint(tris,face){return templatePrint(tris,-face);}
// The mesh where the carbon plate (thick mm) lies, for the 3D view: flush with it at the chassis. top: thickness of the jig.
export function pocketPlaced(tris,up,thick,top){
  return up?tris.map(tri=>tri.map(p=>[p[0],p[1],p[2]+thick-top])):tris.map(([a,b,c])=>[a,c,b].map(p=>[p[0],p[1],top-p[2]]));
}

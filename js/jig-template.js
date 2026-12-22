// Open Jig Studio — the template jig: a flat plate with the outline of the cut carbon plate. It fits into the
// same recess of the chassis, where it guides the drill for new screw holes, and is then screwed onto the
// carbon plate as the shape to cut along. Touches no page, so node can load it.
import { circlePoly, cleanPoly, cutHoles, drilledHoles, pointSegDist, polyEdgeDist, regionLoops, simplifyCollinear } from './geometry.js';
import { JIG_HOLD, holdLoops, isM2, stackTriangles } from './jig-hold.js';
import { pointInPoly, polyArea } from './state.js';

// mm. wall and height of the collar round a drill guide for the chassis: it tells these holes from the others.
export const JIG_TEMPLATE={wall:1.2,height:0.6};

/* The template as layers from the bed up, in plate coordinates (x and y not flipped): the flat face, which
   lies against the chassis and against the carbon plate, at 0 and the collars on top.
   inst: {outline, holes, slots, drilled}; a drilled hole made for the chassis has the radius of the chassis
   hole as its fourth number. Guides (chassis holes) and the M2 and drilled holes (locate) are JIG_HOLD.guide
   wider where there is room, all other holes stay as they are. */
export function templateLayers(inst,base){
  let loop=simplifyCollinear(cleanPoly(inst.outline));
  if(polyArea(loop)<0)loop=loop.slice().reverse();
  const openings=(inst.slots||[]).map(s=>simplifyCollinear(cleanPoly(s))).filter(s=>s.length>=3);
  const holes=cutHoles(inst.holes,inst.slots).filter(h=>pointInPoly(h[0],h[1],loop));
  const drilled=drilledHoles(inst.holes,inst.slots,inst.drilled);
  const list=holes.map(h=>{
    const d=drilled.find(q=>Math.abs(q[0]-h[0])<=1e-6&&Math.abs(q[1]-h[1])<=1e-6&&Math.abs(q[2]-h[2])<=1e-6),chassis=d&&d[3]>0;
    const r=chassis?d[3]:h[2];
    return{hole:h,chassis,r,want:chassis||d||isM2(h)?r+JIG_HOLD.guide/2:r,drill:!!d};
  });
  const room=(q,r)=>loop.every((a,i)=>pointSegDist(q.hole[0],q.hole[1],a,loop[(i+1)%loop.length])>r+0.05)
    &&openings.every(s=>polyEdgeDist(q.hole[0],q.hole[1],s)>r+0.05)
    &&list.every(o=>o===q||Math.hypot(o.hole[0]-q.hole[0],o.hole[1]-q.hole[1])>r+Math.max(o.want,o.r)+0.05);
  list.forEach(q=>{q.r=room(q,q.want)?q.want:q.r;});
  const cut=[...openings,...list.map(q=>circlePoly(q.hole[0],q.hole[1],q.r))],guides=list.filter(q=>q.chassis);
  const collars=guides.map(q=>circlePoly(q.hole[0],q.hole[1],q.r+JIG_TEMPLATE.wall)),n=1+cut.length;
  const body=f=>f[0]&&!f.slice(1,n).some(Boolean);
  const layers=[{z0:0,z1:base,loops:holdLoops(regionLoops([loop,...cut],body))}];
  const top=collars.length?holdLoops(regionLoops([loop,...cut,...collars],f=>body(f)&&f.slice(n).some(Boolean))):[];
  if(top.length)layers.push({z0:base,z1:base+JIG_TEMPLATE.height,loops:top});
  return{layers,guides:guides.map(q=>q.hole),locate:list.filter(q=>!q.chassis&&(q.drill||isM2(q.hole))).map(q=>q.hole)};
}
/* templateLayers() with its closed mesh (tris, null without mesh; needs Three.js). Kept like holdPlan(). */
const templateCache=new Map();
export function templatePlan(inst,base,mesh=false){
  const key=JSON.stringify([inst.outline,inst.holes,inst.slots,inst.drilled||[],base]);
  let plan=templateCache.get(key);
  if(!plan){
    try{plan={...templateLayers(inst,base),tris:null};}catch(err){plan={error:err};}
    templateCache.set(key,plan);
    if(templateCache.size>48)templateCache.delete(templateCache.keys().next().value);
  }
  if(mesh&&!plan.error&&!plan.tris)try{plan.tris=stackTriangles(plan.layers);}catch(err){plan.error=err;}
  if(plan.error)throw plan.error;
  return plan;
}
/* inst.template tells which face of the plate, as it is before it is turned over, lies against the chassis:
   1 the upper, -1 the lower one. These tell the same of the plate as it lies on the board. */
export const templateFace=(up,flip)=>up===!flip?1:-1;
export const templateUp=inst=>(inst.template===1)===!inst.flip;
// The mesh for printing, flat face down: a plate that lies against the chassis with its upper face is rolled over.
export function templatePrint(tris,face){return face===1?tris.map(tri=>tri.map(p=>[-p[0],p[1],p[2]])):tris;}
// The mesh where the carbon plate (thick mm) lies, for the 3D view: flush with it at the chassis.
export function templatePlaced(tris,up,thick){return up?tris.map(([a,b,c])=>[a,c,b].map(p=>[p[0],p[1],thick-p[2]])):tris;}

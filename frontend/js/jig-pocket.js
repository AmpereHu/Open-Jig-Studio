// Open Jig Studio — the pocket jig: a printed jig whose face at the chassis follows it in steps. The CAD backend
// works out the steps (backend/container/pocket.py); here they get the holes and openings of the plate and become
// one closed mesh. Touches no page, so node can load it.
import { circlePoly, cleanPoly, cutHoles, drilledHoles, pointSegDist, polyEdgeDist, regionLoops, simplifyCollinear } from './geometry.js';
import { JIG_HOLD, holdLoops, isM2, stackTriangles } from './jig-hold.js';
import { templatePrint } from './jig-template.js';
import { pointInPoly, polyArea } from './state.js';

/* mm. A groove round a drill guide in the back tells it from the other holes: groove deep, ring wide from the edge
   of the hole. hold: a guide with less than this of whole material round it does not lead a drill. */
export const JIG_POCKET={ring:1.2,groove:0.4,hold:1.5};

/* mm. gap: [default, min, max]; thick: [min, max]; floor: left under the deepest pocket at first; layers: heights
   to choose from; little: a jig that keeps less than this share of the plate may be too weak. */
export const POCKET={gap:[0.3,0.1,2],thick:[2,15],floor:1.5,layers:[0.2,0.5],little:0.4};
// Its outline belongs to its pocket: holes can change, the outline cannot.
export const isPocket=inst=>!!(inst&&inst.isJig&&inst.pocket);
/* Layers in chassis coordinates (cadPocket(): from the bed to the chassis) as inst.pocket.layers. toPlate: a point
   of the chassis in plate coordinates; under: the jig comes from below; flip: the plate is turned over. */
export function pocketHere(layers,toPlate,under,flip){
  const bed=under?layers[0].z0:layers[0].z1,mm=v=>Math.round(v*1000)/1000+0,z=v=>mm(under?v-bed:bed-v);
  return layers.map(l=>({z0:z(under?l.z0:l.z1),z1:z(under?l.z1:l.z0),loops:l.loops.map(o=>{const pts=o.map(p=>toPlate(p).map(mm));return flip?pts.reverse():pts;})}));
}
// Does an edge go right through another one? Edges are compared by rows of 1 mm.
function loopsCross(loops){
  const rows=new Map(),off=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]),apart=([a,b],[c,d])=>{const u=off(a,b,c),v=off(a,b,d);return u>1e-9&&v<-1e-9||u<-1e-9&&v>1e-9;};
  for(const l of loops)for(let i=0;i<l.length;i++){
    const e=[l[i],l[(i+1)%l.length]],hi=Math.floor(Math.max(e[0][1],e[1][1]));
    for(let r=Math.floor(Math.min(e[0][1],e[1][1]));r<=hi;r++){
      if(!rows.has(r))rows.set(r,[]);
      const row=rows.get(r);if(row.some(f=>apart(e,f)&&apart(f,e)))return true;
      row.push(e);
    }
  }
  return false;
}
/* inst.pocket out of a file. Throws when anything is wrong: a jig printed from half a pocket would not fit, so
   the plate is then left out, not made flat. */
export function cleanPocket(raw){
  const bad=why=>{throw new Error('bad pocket: '+why);},num=(v,lo,hi)=>typeof v==='number'&&v>=lo&&v<=hi?v:bad('number'),p=raw.params;
  if(!Array.isArray(raw.layers)||!raw.layers.length||raw.layers.length>150)bad('layers');
  let z=0,points=0,last=Infinity;
  const layers=raw.layers.map(l=>{
    const z1=num(l.z1,0,POCKET.thick[1]+0.001);if(Math.abs(num(l.z0,0,20)-z)>1e-6||z1<=z)bad('heights');
    if(!Array.isArray(l.loops)||!l.loops.length)bad('loops');
    const loops=l.loops.map(o=>{if(!Array.isArray(o)||o.length<3||(points+=o.length)>40000)bad('points');return o.map(q=>[num(q[0],-1000,1000),num(q[1],-1000,1000)]);});
    const size=loops.reduce((s,o)=>s+polyArea(o),0);
    if(size<=0||size>last+0.05||loopsCross(loops))bad('outline');
    const out={z0:z,z1,loops};z=z1;last=size;return out;
  });
  if(raw.face!==1&&raw.face!==-1)bad('face');
  if(!p||typeof p!=='object'||!Array.isArray(p.skip))bad('settings');
  const b=p.box&&['x0','y0','x1','y1'].map(k=>num(p.box[k],-1000,1000));
  return{layers,face:raw.face,params:{chassis:String(p.chassis??'').slice(0,60),name:String(p.name??'').slice(0,80),over:!!p.over,side:p.side==='over'?'over':'under',
    box:b?{x0:b[0],y0:b[1],x1:b[2],y1:b[3]}:null,gap:num(p.gap,POCKET.gap[1],POCKET.gap[2]),min:num(p.min,0,5),skip:p.skip.slice(0,40).map(v=>String(v).slice(0,40)),
    layer:[0.1,0.2,0.5].includes(p.layer)?p.layer:bad('layer'),thick:num(p.thick,...POCKET.thick)},place:String(raw.place??'').slice(0,2000)};
}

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

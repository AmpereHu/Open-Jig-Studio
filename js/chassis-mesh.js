// Open Jig Studio — the 3D model of a chassis imported from STEP.
// Cuts the faces read by chassis-step.js into triangles for the 3D view and packs them for storage.
// Coordinates are whole steps of MESH_UNIT, with x to the right, y to the front and z up.
import { STEP_SECTORS, angleBands, unrollBall, unrollFace } from './chassis-step.js';
import { polyArea } from './state.js';

export const MESH_UNIT=0.01; // mm
const MESH_SAME=1e-7;        // two cuts closer than this are one

/* ---------- triangles ----------
   A face is filled in a flat map by the even-odd rule: it is cut at every corner into upright
   trapezoids between two edges. This needs no nesting of holes, and the loops of a cylinder that
   run all the way round need no seam. Points are [across, up, …]; everything after the first
   number is interpolated along an edge. period: the map repeats across; band: widest trapezoid;
   segments: more edges, in no order; same: distance at which two cuts are one. */
export function fillMap(loops,{period=0,band=0,segments=[],same=MESH_SAME}={}){
  const at=(p,q,a)=>{const k=(a-p[0])/(q[0]-p[0]);return k<=0?p:k>=1?q:p.map((v,i)=>i?v+(q[i]-v)*k:a);};
  const edges=[],cuts=[],all=[...loops.flatMap(loop=>loop.map((b,i)=>[loop.at(i-1),b])),...segments];
  for(const[a,b]of all){
    const[p,q]=a[0]<b[0]?[a,b]:[b,a];
    if(q[0]-p[0]<=same)continue;
    if(!period){edges.push({p,q});continue;}
    for(let k=Math.floor(p[0]/period);k*period<q[0];k++){
      const lo=Math.max(p[0],k*period),hi=Math.min(q[0],(k+1)*period),move=([x,...rest])=>[x-k*period,...rest];
      if(hi-lo>same)edges.push({p:move(at(p,q,lo)),q:move(at(p,q,hi))});
    }
  }
  if(!edges.length)return[];
  for(const{p,q}of edges)cuts.push([p[0],false],[q[0],false]);
  if(band){
    const ends=cuts.map(c=>c[0]),last=ends.reduce((m,v)=>Math.max(m,v));
    for(let k=Math.ceil(ends.reduce((m,v)=>Math.min(m,v))/band);k*band<last;k++)cuts.push([k*band,true]);
  }
  cuts.sort((a,b)=>a[0]-b[0]);
  const xs=[],stop=[],index=new Map();
  for(const[x,hard]of cuts){
    if(!xs.length||x-xs.at(-1)>same){xs.push(x);stop.push(false);}
    index.set(x,xs.length-1);if(hard)stop[xs.length-1]=true;
  }
  const starts=xs.map(()=>[]);
  edges.forEach((e,i)=>{e.id=i;e.end=index.get(e.q[0]);starts[index.get(e.p[0])].push(e);});
  const out=[],close=({lo,hi,from},to)=>out.push([at(lo.p,lo.q,xs[from]),at(lo.p,lo.q,xs[to]),at(hi.p,hi.q,xs[to]),at(hi.p,hi.q,xs[from])]);
  let active=[],open=new Map();
  for(let s=0;s+1<xs.length;s++){
    const mid=(xs[s]+xs[s+1])/2,next=new Map();
    active=active.filter(e=>e.end>s).concat(starts[s].filter(e=>e.end>s));
    const order=active.map(e=>({e,h:at(e.p,e.q,mid)[1]})).sort((a,b)=>a.h-b.h);
    for(let i=0;i+1<order.length;i+=2){
      const lo=order[i].e,hi=order[i+1].e,key=lo.id+' '+hi.id,old=stop[s]?null:open.get(key);
      if(old)open.delete(key);
      next.set(key,old||{lo,hi,from:s});
    }
    for(const trap of open.values())close(trap,s);
    open=next;
  }
  for(const trap of open.values())close(trap,xs.length-1);
  return out;
}
// Loops of a swept face as [distance along the profile, distance along the sweep, x, y, z]. Like on a
// cylinder, a loop may run round a closed profile; it is closed below the face.
function unrollSweep({loops,swept:{dir,profile}}){
  const along=p=>p[0]*dir[0]+p[1]*dir[1]+p[2]*dir[2],flat=p=>{const h=along(p);return p.map((v,i)=>v-h*dir[i]);};
  const line=profile.map(flat),starts=[0],gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  for(let i=1;i<line.length;i++)starts.push(starts[i-1]+gap(line[i-1],line[i]));
  const total=starts.at(-1),period=gap(line[0],line.at(-1))<1e-4?total:0;
  const place=p=>{
    const q=flat(p);let best=Infinity,s=0;
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],L=starts[i]-starts[i-1];if(L<1e-9)continue;
      const k=Math.max(0,Math.min(1,((q[0]-a[0])*(b[0]-a[0])+(q[1]-a[1])*(b[1]-a[1])+(q[2]-a[2])*(b[2]-a[2]))/(L*L)));
      const d=gap(q,a.map((v,j)=>v+(b[j]-v)*k));
      if(d<best-1e-9){best=d;s=starts[i-1]+k*L;}
    }
    return s;
  };
  const floor=loops.flat().reduce((m,p)=>Math.min(m,along(p)),Infinity)-1;
  return{period,loops:loops.map(loop=>{
    const out=[];let prev=null;
    for(const p of [...loop,loop[0]]){
      let s=place(p);if(period&&prev!==null)s+=Math.round((prev-s)/period)*period;
      out.push([s,along(p),...p]);prev=s;
    }
    const a=out[0][0],b=out.at(-1)[0];
    return Math.abs(b-a)>period/2&&period?[...out,[b,floor,0,0,0],[a,floor,0,0,0]]:out;
  })};
}
// Convex polygons in space that cover one face, seen from outside in counter-clockwise order.
function facePieces(face){
  const band=Math.PI*2/STEP_SECTORS,turned=face.round||face.ball;
  if(turned){
    const{f}=turned,point=(a,q,h)=>{
      const x=q*Math.cos(a),y=q*Math.sin(a);
      return[0,1,2].map(i=>f.o[i]+f.x[i]*x+f.y[i]*y+f.z[i]*h);
    };
    let pieces;
    if(face.round){
      const{r,slope}=face.round;
      pieces=fillMap(unrollFace(face).map(l=>l.pts),{period:Math.PI*2,band}).map(t=>t.map(([a,h])=>point(a,r+h*slope,h)));
    }else{
      const{r,ring}=face.ball;
      pieces=fillMap(unrollBall(face),{period:Math.PI*2,band}).flatMap(t=>angleBands(t,1))
        .map(([,t])=>t.map(([a,b])=>point(a,ring+r*Math.cos(b),r*Math.sin(b))));
    }
    return face.hollow?pieces.map(p=>p.reverse()):pieces;
  }
  if(face.swept){
    // the loops run counter-clockwise seen from outside, which tells whether the profile runs backwards
    const{loops,period}=unrollSweep(face),pieces=fillMap(loops,{period}).map(t=>t.map(p=>p.slice(2)));
    return loops.reduce((sum,l)=>sum+polyArea(l),0)<0?pieces.map(p=>p.reverse()):pieces;
  }
  // Flat. A free-form face is stretched between its edges, so the cuts have to cross its curved
  // edges: these have the most segments, whose common direction becomes the first axis.
  const n=[0,0,0];
  for(const l of face.loops)l.forEach((b,i)=>{
    const a=l.at(i-1);
    n[0]+=(a[1]-b[1])*(a[2]+b[2]);n[1]+=(a[2]-b[2])*(a[0]+b[0]);n[2]+=(a[0]-b[0])*(a[1]+b[1]);
  });
  const L=Math.hypot(...n);if(L<1e-9)return[];
  const along=(p,v)=>p[0]*v[0]+p[1]*v[1]+p[2]*v[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const z=n.map(v=>v/L),side=cross(z,Math.abs(z[0])<0.9?[1,0,0]:[0,1,0]),S1=Math.hypot(...side);
  const e1=side.map(v=>v/S1),e2=cross(z,e1);let xx=0,xy=0;
  for(const l of face.loops)l.forEach((b,i)=>{
    const a=l.at(i-1),d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],p=along(d,e1),q=along(d,e2),D=p*p+q*q;
    if(D>1e-12){xx+=(p*p-q*q)/D;xy+=2*p*q/D;}
  });
  const turn=Math.atan2(xy,xx)/2,x=e1.map((v,i)=>v*Math.cos(turn)+e2[i]*Math.sin(turn)),y=cross(z,x);
  return fillMap(face.loops.map(l=>l.map(p=>[along(p,x),along(p,y),...p]))).map(t=>t.map(p=>p.slice(2)));
}
// place: from the model to the chassis, in mm. Corners are shared inside a face only, so that
// shading is smooth along a curved face and breaks at its edges. parts: where each solid starts in tri.
export function meshFaces(faces,place){
  const xyz=[],tri=[],parts=[];let part=null;
  for(const face of faces){
    if(face.part!==part){part=face.part;parts.push(tri.length);}
    const known=new Map(),corner=p=>{
      const q=place(p).map(v=>Math.round(v/MESH_UNIT)),key=q.join();
      if(q.some(v=>!(Math.abs(v)<=32767)))throw new Error('model out of range');
      if(!known.has(key)){known.set(key,xyz.length/3);xyz.push(...q);}
      return known.get(key);
    };
    for(const piece of facePieces(face)){
      const ids=piece.map(corner);
      for(let i=1;i+1<ids.length;i++)if(ids[0]!==ids[i]&&ids[i]!==ids[i+1]&&ids[i+1]!==ids[0])tri.push(ids[0],ids[i],ids[i+1]);
    }
  }
  return{xyz:Int16Array.from(xyz),tri:xyz.length/3>65535?Uint32Array.from(tri):Uint16Array.from(tri),parts};
}

/* ---------- parts ----------
   A chassis model is {parts, depth, holeZ, slotZ}. parts: [{id, name, color, explode, plan, mesh}], each mesh
   {xyz, tri, parts} in chassis coordinates (the parts of a mesh: where each of its solids starts in tri).
   name and color are null for an imported file; explode: the way the part moves in an exploded view, in
   steps of the slider; plan: whether the part counts for the plan view a cut leaves. depth: height of the
   underside of the screw holes, z 0 being their upper side; holeZ, slotZ: lower and upper end of each hole
   and slot, in the order of the plan view. */
export function modelOf(mesh){
  if(!mesh)return{parts:[],depth:null,holeZ:undefined,slotZ:undefined};
  const{xyz,tri,parts,depth,holeZ,slotZ}=mesh;
  return{parts:[{id:'model',name:null,color:null,explode:[0,0,0],plan:true,mesh:{xyz,tri,parts:parts||[0]}}],depth,holeZ,slotZ};
}

/* ---------- turning ----------
   Turned over, the two sides of the screw holes change places, and the plan view comes out mirrored. */
export function turnModelOver(model){
  const{depth}=model,over=list=>list&&list.map(([lo,hi])=>[depth-hi,depth-lo]);
  const parts=model.parts.map(p=>({...p,explode:[-p.explode[0],p.explode[1],-p.explode[2]],
    mesh:{...p.mesh,xyz:p.mesh.xyz.map((v,i)=>i%3===0?-v:i%3===1?v:depth-v)}}));
  return{...model,parts,holeZ:over(model.holeZ),slotZ:over(model.slotZ),stored:undefined};
}

/* ---------- storage ----------
   The model of an imported file is kept in localStorage as base64 text, in the format of the versions
   before parts, so only a model of one part can be stored. A built-in chassis is never stored. */
export function modelToStore(model){
  if(model.parts.length!==1)throw new Error('modelToStore takes one part');
  if(model.stored)return model.stored;
  const{mesh}=model.parts[0],text=a=>{
    const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);let s='';
    for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  };
  return model.stored={xyz:text(mesh.xyz),tri:text(mesh.tri),wide:mesh.tri.BYTES_PER_ELEMENT===4,
    depth:model.depth,parts:mesh.parts,holeZ:model.holeZ,slotZ:model.slotZ};
}
// Null when the stored text is damaged.
export function modelFromStore(saved){
  try{
    const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
    const xyz=new Int16Array(bytes(saved.xyz)),tri=new(saved.wide?Uint32Array:Uint16Array)(bytes(saved.tri)),n=xyz.length/3;
    if(!tri.length||xyz.length%3||tri.length%3||!Number.isFinite(saved.depth)||tri.some(i=>i>=n))return null;
    const starts=Array.isArray(saved.parts)&&saved.parts[0]===0&&saved.parts.every((v,i,a)=>v%3===0&&v<tri.length&&(!i||v>a[i-1]));
    const ranges=list=>Array.isArray(list)&&list.every(r=>Array.isArray(r)&&r.length===2&&r.every(Number.isFinite))?list:undefined;
    return modelOf({xyz,tri,depth:saved.depth,parts:starts?saved.parts:[0],holeZ:ranges(saved.holeZ),slotZ:ranges(saved.slotZ)});
  }catch(e){return null;}
}

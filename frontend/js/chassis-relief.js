// Open Jig Studio — the chassis seen from above in the 2D view: how high its top surface is (bands) and
// where that height jumps (lines), worked out from the triangles of the 3D model (chassis-mesh.js), in
// chassis coordinates (mm). It does not touch the page, so node checks load it too.
import { MESH_UNIT } from './chassis-mesh.js';
import { gridRings, thinOutline } from './chassis-step.js';

/* cell: mm between the samples, larger when the model would need more than maxCells of them
   bands: number of height bands; tint: opacity of each band in the 2D view
   step: mm the height jumps between two cells for a line; minLine: mm, shorter lines are left out
   minArea: mm², smaller rings of a band are left out */
export const RELIEF={cell:0.1,maxCells:2e6,bands:5,tint:[0.12,0.17,0.22,0.27,0.32],step:0.3,minLine:0.5,minArea:0.5};

// The highest z (mm) of the triangles over each cell, -Infinity where there is none. Cell (i,j) has its
// centre at (ox+(i+0.5)·cell, oy+(j+0.5)·cell); grid corner (x,y) lies at (ox+x·cell, oy+y·cell).
function reliefHeights(meshes){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const{xyz}of meshes)for(let i=0;i<xyz.length;i+=3){
    const x=xyz[i]*MESH_UNIT,y=xyz[i+1]*MESH_UNIT;
    if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
  }
  if(!(x1>x0&&y1>y0))return null;
  const cell=Math.max(RELIEF.cell,Math.sqrt((x1-x0)*(y1-y0)/RELIEF.maxCells));
  const ox=x0-cell,oy=y0-cell,W=Math.ceil((x1-x0)/cell)+3,H=Math.ceil((y1-y0)/cell)+3,h=new Float32Array(W*H).fill(-Infinity);
  for(const{xyz,tri}of meshes)for(let f=0;f<tri.length;f+=3){
    // corners in cells, so that cell (i,j) has its centre at (i,j)
    const at=i=>[(xyz[3*i]*MESH_UNIT-ox)/cell-0.5,(xyz[3*i+1]*MESH_UNIT-oy)/cell-0.5,xyz[3*i+2]*MESH_UNIT];
    const a=at(tri[f]),b=at(tri[f+1]),c=at(tri[f+2]),den=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    if(Math.abs(den)<1e-9)continue; // upright: nothing to see from above
    const i0=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),i1=Math.min(W-1,Math.floor(Math.max(a[0],b[0],c[0])));
    const j0=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),j1=Math.min(H-1,Math.floor(Math.max(a[1],b[1],c[1])));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const wb=((i-a[0])*(c[1]-a[1])-(j-a[1])*(c[0]-a[0]))/den,wc=((b[0]-a[0])*(j-a[1])-(b[1]-a[1])*(i-a[0]))/den;
      if(wb<-1e-9||wc<-1e-9||wb+wc>1+1e-9)continue;
      const z=a[2]+wb*(b[2]-a[2])+wc*(c[2]-a[2]),k=j*W+i;
      if(z>h[k])h[k]=z;
    }
  }
  return{cell,ox,oy,W,H,h};
}
// Douglas–Peucker on an open line.
function thinPath(pts,tol){
  const keep=new Uint8Array(pts.length),stack=[[0,pts.length-1]];keep[0]=keep[pts.length-1]=1;
  while(stack.length){
    const[a,b]=stack.pop(),A=pts[a],B=pts[b],dx=B[0]-A[0],dy=B[1]-A[1],L=Math.hypot(dx,dy)||1;
    let at=-1,max=tol;
    for(let i=a+1;i<b;i++){const d=Math.abs((pts[i][0]-A[0])*dy-(pts[i][1]-A[1])*dx)/L;if(d>max){max=d;at=i;}}
    if(at>0){keep[at]=1;stack.push([a,at],[at,b]);}
  }
  return pts.filter((p,i)=>keep[i]);
}
// The cell sides across which the height jumps (or the model starts), joined at the grid corners into
// lines that end where they branch or stop; a line that closes on itself ends on its first corner.
function stepLines({W,H,h}){
  const C=W+1,N=C*(H+1),link=new Map();
  const add=(p,q)=>{
    if(link.has(p))link.get(p).push(q);else link.set(p,[q]);
    if(link.has(q))link.get(q).push(p);else link.set(q,[p]);
  };
  const jump=(k,m)=>{const a=h[k],b=h[m];return a===-Infinity?b!==-Infinity:b===-Infinity||Math.abs(a-b)>RELIEF.step;};
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const k=j*W+i;
    if(i+1<W&&jump(k,k+1))add(j*C+i+1,(j+1)*C+i+1);
    if(j+1<H&&jump(k,k+W))add((j+1)*C+i,(j+1)*C+i+1);
  }
  const used=new Set(),side=(p,q)=>p<q?p*N+q:q*N+p,lines=[];
  const walk=(start,next)=>{
    const path=[start];let p=start,q=next;
    for(;;){
      used.add(side(p,q));path.push(q);
      const ends=link.get(q);if(ends.length!==2)break;
      const r=ends[0]===p?ends[1]:ends[0];if(used.has(side(q,r)))break;
      p=q;q=r;
    }
    return path;
  };
  for(const[p,ends]of link)if(ends.length!==2)for(const q of ends)if(!used.has(side(p,q)))lines.push(walk(p,q));
  for(const[p,ends]of link)for(const q of ends)if(!used.has(side(p,q)))lines.push(walk(p,q)); // closed ones
  return lines.map(path=>path.map(v=>[v%C,Math.floor(v/C)]));
}
// {cell, levels, bands, lines} of the parts that count for the plan view, or null without triangles.
// levels: lowest height (mm) of each band; bands: per band the rings (mm) around where the top surface is at
// least that high, openings included, for an even-odd fill; lines: lines (mm), a closed one back on its start.
export function chassisRelief(part){
  const meshes=part.parts.filter(p=>p.plan&&p.mesh.tri.length).map(p=>p.mesh);
  const grid=meshes.length?reliefHeights(meshes):null;if(!grid)return null;
  const{cell,ox,oy,W,H,h}=grid,world=pts=>pts.map(([x,y])=>[ox+x*cell,oy+y*cell]);
  let lo=Infinity,hi=-Infinity;
  for(const z of h)if(z!==-Infinity){if(z<lo)lo=z;if(z>hi)hi=z;}
  if(lo===Infinity)return null;
  // a flat model gives one band, not five on top of each other
  const levels=Array.from({length:RELIEF.bands},(_,k)=>lo+k*(hi-lo)/RELIEF.bands).filter((v,k,all)=>!k||v>all[k-1]),fill=new Uint8Array(W*H);
  const bands=levels.map(level=>{
    for(let k=0;k<h.length;k++)fill[k]=h[k]>=level?1:0;
    return gridRings(fill,W,H).filter(r=>Math.abs(r.area2)*cell*cell/2>=RELIEF.minArea)
      .map(r=>world(thinOutline(r.pts,1))).filter(r=>r.length>=3);
  });
  const lines=stepLines(grid).filter(p=>(p.length-1)*cell>=RELIEF.minLine).map(p=>{
    const closed=p[0][0]===p.at(-1)[0]&&p[0][1]===p.at(-1)[1],thin=closed?thinOutline(p.slice(0,-1),1):thinPath(p,1);
    return world(closed?[...thin,thin[0]]:thin);
  });
  return{cell,levels,bands,lines};
}

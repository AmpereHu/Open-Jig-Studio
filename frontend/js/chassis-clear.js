// Open Jig Studio — the shape a plate can have inside a recess of the chassis: the plate less every part of
// the chassis at the same height. Works on a grid, in chassis coordinates (mm). It does not touch the page,
// so node checks load it too.
import { cutMesh } from './chassis-cut.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { gridRings, thinOutline } from './chassis-step.js';

/* cell: mm between the samples, larger when the box would need more than maxCells; skin: mm taken off both
   ends of the height range, so a face the plate rests on is no obstacle; rim: mm the cut line reaches past
   the plate's own edge; simplify: mm; slack: mm the shape may come closer than the gap; least: mm², smaller
   pieces are left out; gap, width: [default, min, max] mm; voids, points: what one cut line may hold. */
export const CLEAR={cell:0.1,maxCells:2e6,skin:0.02,rim:3,simplify:0.05,slack:0.1,least:5,gap:[0.3,0,2],width:[2,0,5],voids:20,points:3000};
// New screw holes in the chassis: d [default, min, max] mm; max: how many; edge, rim: mm of material wanted around one in the chassis and in the plate.
export const CHASSIS_DRILL={d:[2,1.5,4],max:40,edge:1,rim:1.5};

/* ---------- grid ---------- */
// Cell (i,j) has its centre at (x0+(i+0.5)·cell, y0+(j+0.5)·cell); the box starts pad cells in.
function clearGrid(box,cellWanted=CLEAR.cell){
  const w=box.x1-box.x0,h=box.y1-box.y0,r=CLEAR.rim+0.5;
  const cell=Math.max(cellWanted,Math.sqrt((w+2*r)*(h+2*r)/CLEAR.maxCells)),pad=Math.ceil(r/cell);
  return{cell,pad,x0:box.x0-pad*cell,y0:box.y0-pad*cell,W:Math.ceil(w/cell-1e-6)+2*pad,H:Math.ceil(h/cell-1e-6)+2*pad};
}
// Calls hit(k, z, thin) for every cell whose centre a triangle covers from above. Triangles without area seen
// from above are left out; thin: a level one narrower than SLIVER cells (see obstacles()).
const SLIVER=0.3;
function coverCells(meshes,{cell,x0,y0,W,H},hit){
  for(const{xyz,tri}of meshes)for(let f=0;f<tri.length;f+=3){
    const at=i=>[(xyz[3*i]*MESH_UNIT-x0)/cell-0.5,(xyz[3*i+1]*MESH_UNIT-y0)/cell-0.5,xyz[3*i+2]*MESH_UNIT];
    const a=at(tri[f]),b=at(tri[f+1]),c=at(tri[f+2]),den=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    if(Math.abs(den)<1e-4)continue;
    const thin=a[2]===b[2]&&b[2]===c[2]&&Math.abs(den)<SLIVER*Math.max(Math.hypot(b[0]-a[0],b[1]-a[1]),Math.hypot(c[0]-b[0],c[1]-b[1]),Math.hypot(a[0]-c[0],a[1]-c[1]));
    const i0=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),i1=Math.min(W-1,Math.floor(Math.max(a[0],b[0],c[0])));
    const j0=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),j1=Math.min(H-1,Math.floor(Math.max(a[1],b[1],c[1])));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const u=((i-a[0])*(c[1]-a[1])-(j-a[1])*(c[0]-a[0]))/den,v=((b[0]-a[0])*(j-a[1])-(b[1]-a[1])*(i-a[0]))/den;
      if(u>=-1e-9&&v>=-1e-9&&u+v<=1+1e-9)hit(j*W+i,a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]),thin);
    }
  }
}
// 1 for the cells whose centre lies inside the polygon.
function polyCells(pts,{cell,x0,y0,W,H}){
  const out=new Uint8Array(W*H);
  for(let j=0;j<H;j++){
    const y=y0+(j+0.5)*cell,xs=[];
    pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length];if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));});
    xs.sort((p,q)=>p-q);
    for(let k=0;k+1<xs.length;k+=2){
      const i0=Math.max(0,Math.ceil((xs[k]-x0)/cell-0.5)),i1=Math.min(W,Math.ceil((xs[k+1]-x0)/cell-0.5));
      if(i1>i0)out.fill(1,j*W+i0,j*W+i1);
    }
  }
  return out;
}
/* Distance (in cells) from each centre to the nearest centre that is set, exact: the lower envelope of
   parabolas, along the columns and then the rows. */
function cellDistance(mask,W,H){
  const FAR=1e12,d=new Float64Array(W*H),n=Math.max(W,H),f=new Float64Array(n),at=new Int32Array(n),from=new Float64Array(n+1);
  for(let k=0;k<d.length;k++)d[k]=mask[k]?0:FAR;
  const pass=(start,step,len)=>{
    for(let q=0;q<len;q++)f[q]=d[start+q*step];
    let k=0;at[0]=0;from[0]=-Infinity;from[1]=Infinity;
    for(let q=1;q<len;q++){
      let s;
      do{const p=at[k];s=(f[q]+q*q-f[p]-p*p)/(2*(q-p));}while(s<=from[k]&&--k>=0);
      k++;at[k]=q;from[k]=s;from[k+1]=Infinity;
    }
    k=0;
    for(let q=0;q<len;q++){while(from[k+1]<q)k++;const p=at[k];d[start+q*step]=(q-p)*(q-p)+f[p];}
  };
  for(let i=0;i<W;i++)pass(i,W,H);
  for(let j=0;j<H;j++)pass(j*W,1,W);
  return Float32Array.from(d,v=>v>=FAR?Infinity:Math.sqrt(v));
}
// Cells joined by their sides: {label: per cell, 0 for none, count: cells of each label}.
function cellGroups(mask,W,H){
  const label=new Int32Array(W*H),count=[0],todo=[];
  for(let k=0;k<mask.length;k++){
    if(!mask[k]||label[k])continue;
    const n=count.length;let c=0;label[k]=n;todo.push(k);
    while(todo.length){
      const p=todo.pop(),x=p%W;c++;
      if(x>0&&mask[p-1]&&!label[p-1]){label[p-1]=n;todo.push(p-1);}
      if(x<W-1&&mask[p+1]&&!label[p+1]){label[p+1]=n;todo.push(p+1);}
      if(p>=W&&mask[p-W]&&!label[p-W]){label[p-W]=n;todo.push(p-W);}
      if(p+W<mask.length&&mask[p+W]&&!label[p+W]){label[p+W]=n;todo.push(p+W);}
    }
    count.push(c);
  }
  return{label,count};
}
/* The cells without the strips narrower than width (in cells): shrunk and grown again. That rounds every
   corner off, so a bit left over that is small and touches what stays in one place only comes back; a neck
   between two parts touches both and stays out. */
function dropNarrow(mask,W,H,width){
  if(!(width>0))return mask;
  const r=width/2,core=new Uint8Array(W*H),wide=new Uint8Array(W*H),empty=mask.map(v=>v?0:1);
  const deep=cellDistance(empty,W,H);
  for(let k=0;k<core.length;k++)core[k]=deep[k]>r?1:0;
  const off=cellDistance(core,W,H);
  for(let k=0;k<wide.length;k++)wide[k]=mask[k]&&off[k]<=r?1:0;
  const left=mask.map((v,k)=>v&&!wide[k]?1:0),{label,count}=cellGroups(left,W,H),far=cellDistance(wide,W,H);
  const cells=count.map(()=>[]);
  for(let k=0;k<label.length;k++)if(label[k])cells[label[k]].push(k);
  const out=wide.slice(),around=[-1,1,-W,W,-W-1,-W+1,W-1,W+1];
  for(const list of cells){
    if(!list.length||list.some(k=>far[k]>r))continue;
    const touch=new Set();
    for(const k of list)for(const s of around)if(wide[k+s])touch.add(k+s);
    if(!touch.size)continue;
    const first=touch.values().next().value,seen=new Set([first]),todo=[first];
    while(todo.length){const k=todo.pop();for(const s of around)if(touch.has(k+s)&&!seen.has(k+s)){seen.add(k+s);todo.push(k+s);}}
    if(seen.size===touch.size)for(const k of list)out[k]=1;
  }
  return out;
}

/* ---------- the shape ---------- */
/* The slice of the chassis between two heights, its cuts applied first: the meshes that are left. path: where
   the plate comes from, 'below' or 'above'; the slice then goes on to that side, with all the plate passes. */
export function clearSlab(parts,cuts,z0,z1,path=null){
  const slice=[...cuts,path!=='below'&&{dir:'z',tilt:0,at:z0+CLEAR.skin,keep:1},path!=='above'&&{dir:'z',tilt:0,at:z1-CLEAR.skin,keep:-1}].filter(Boolean);
  return parts.map(p=>cutMesh(p.mesh,slice)).filter(m=>m.tri.length);
}
/* What is in the way of a plate between the heights z0 and z1, within box {x0,y0,x1,y1}: a grid whose block
   is 1 under every part of the chassis. slab: clearSlab() of the same heights, when it is there already. */
export function obstacles(base,cuts,box,z0,z1,slab=clearSlab(base.parts,cuts,z0,z1)){
  const grid=clearGrid(box),block=new Uint8Array(grid.W*grid.H),thinAt=new Map();
  // Closing a cut can leave a thin level triangle across a gap. Material has another face above or below it,
  // or lies beside more of it.
  coverCells(slab,grid,(k,z,thin)=>{
    if(!thin||thinAt.has(k)&&thinAt.get(k)!==z)block[k]=1;else thinAt.set(k,z);
  });
  const W=grid.W,beside=[-1,1,-W,W,-W-1,-W+1,W-1,W+1],more=[...thinAt.keys()].filter(k=>!block[k]&&beside.some(s=>block[k+s]));
  more.forEach(k=>{block[k]=1;});
  return{...grid,box,block};
}
// The free cells of the box, plate: its cells or null for the box alone.
function freeCells(blocks,plate,gap,minWidth){
  const{cell,pad,W,H,box,block}=blocks,off=cellDistance(block,W,H),free=new Uint8Array(W*H);
  const i1=pad+Math.round((box.x1-box.x0)/cell),j1=pad+Math.round((box.y1-box.y0)/cell),need=gap/cell+1; // both edges lie half a cell from the centres
  for(let j=pad;j<j1;j++)for(let i=pad;i<i1;i++){const k=j*W+i;free[k]=off[k]>=need-1e-6&&(!plate||plate[k])?1:0;}
  return{off,cells:dropNarrow(free,W,H,minWidth/cell)};
}
/* What is left of the plate (its outline in chassis mm) inside the box once it keeps gap from every
   obstacle, without strips narrower than minWidth. {pieces, missing, target, blocks, label}: pieces, the
   largest first, are {id, area, pts, voids}: pts the cut line (counter-clockwise; it runs outside the plate
   where the plate's own edge bounds the piece) and voids the openings inside it. target is the area (mm²)
   the box would give with a plate that covers all of it, counting the parts that meet a piece; missing is
   1 for the cells of it the plate does not reach. label: id of the piece per cell; offer: mm² of plate inside the box. A piece that cannot keep
   its distance is left out and counted in failed. */
export function freeShape(plate,blocks,gap=CLEAR.gap[0],minWidth=CLEAR.width[0]){
  const{cell,W,H}=blocks,inPlate=polyCells(plate,blocks),{off,cells}=freeCells(blocks,inPlate,gap,minWidth);
  const{label,count}=cellGroups(cells,W,H),mm2=cell*cell,pieces=[];let failed=0;
  count.forEach((n,id)=>{
    if(n*mm2<CLEAR.least)return;
    const line=pieceLine(blocks,off,inPlate,label,id,gap);
    if(line)pieces.push({id,area:n*mm2,...line});else failed++;
  });
  pieces.sort((a,b)=>b.area-a.area);
  // the same without the plate: what the plate falls short of
  const all=cellGroups(freeCells(blocks,null,gap,minWidth).cells,W,H),met=new Set(),missing=new Uint8Array(W*H),ids=new Set(pieces.map(p=>p.id));
  for(let k=0;k<label.length;k++)if(ids.has(label[k]))met.add(all.label[k]);
  met.delete(0);let target=0,short=0;
  for(let k=0;k<label.length;k++)if(met.has(all.label[k])){target++;if(!inPlate[k]){missing[k]=1;short++;}}
  let offer=0; // cells of the plate inside the box
  for(let j=blocks.pad;j<H-blocks.pad;j++)for(let i=blocks.pad;i<W-blocks.pad;i++)offer+=inPlate[j*W+i];
  return{blocks,label,pieces,failed,missing,offer:offer*mm2,target:target*mm2,short:short*mm2};
}
// 1 for the cells of the pieces that cannot be brought in, as the chassis is in their way there. way: obstacles()
// of the slice with a path.
export function blockedCells({label,pieces},way){
  const ids=new Set(pieces.map(p=>p.id));
  return Uint8Array.from(label,(id,k)=>way.block[k]&&ids.has(id)?1:0);
}
// The cut line round one piece, or null when it cannot keep its distance.
function pieceLine(blocks,off,inPlate,label,id,gap){
  const{cell,x0,y0,W,H}=blocks,own=new Uint8Array(W*H),other=new Uint8Array(W*H);
  for(let k=0;k<label.length;k++)if(label[k]===id)own[k]=1;else if(inPlate[k])other[k]=1;
  // cells outside the plate join the piece they lie nearest to: the line then crosses the plate's edge squarely
  const toOwn=cellDistance(own,W,H),toOther=cellDistance(other,W,H),grown=own.slice(),rim=CLEAR.rim/cell;
  for(let k=0;k<grown.length;k++)if(!inPlate[k]&&toOwn[k]<=rim&&toOwn[k]<toOther[k])grown[k]=1;
  const{label:parts}=cellGroups(grown,W,H),main=parts[own.indexOf(1)];
  const rings=gridRings(grown.map((v,k)=>v&&parts[k]===main?1:0),W,H).sort((a,b)=>b.area2-a.area2);
  const inside=(x,y)=>{const i=Math.floor(x),j=Math.floor(y);return i>=0&&j>=0&&i<W&&j<H&&!!inPlate[j*W+i];};
  // the distance of a point from the obstacles, in cells, between the four centres around it
  const clear=(x,y)=>{
    const i=Math.max(0,Math.min(W-2,Math.floor(x-0.5))),j=Math.max(0,Math.min(H-2,Math.floor(y-0.5))),u=Math.min(1,Math.max(0,x-0.5-i)),v=Math.min(1,Math.max(0,y-0.5-j)),k=j*W+i;
    return off[k]*(1-u)*(1-v)+off[k+1]*u*(1-v)+off[k+W]*(1-u)*v+off[k+W+1]*u*v;
  };
  const keeps=pts=>pts.every((a,i)=>{
    const b=pts[(i+1)%pts.length],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])));
    for(let s=0;s<n;s++){
      const x=a[0]+(b[0]-a[0])*s/n,y=a[1]+(b[1]-a[1])*s/n;
      if(inside(x,y)&&off[0]!==Infinity&&(clear(x,y)-0.5)*cell<gap-CLEAR.slack)return false;
    }
    return true;
  });
  const holes=rings.filter(r=>r.area2<0&&r.pts.some(([x,y])=>inside(x,y)));
  if(holes.length>CLEAR.voids)return null;
  for(const tol of[CLEAR.simplify,CLEAR.simplify/2,0.001]){
    const thin=pts=>thinOutline(pts,tol/cell),outer=thin(rings[0].pts),voids=holes.map(r=>thin(r.pts).reverse());
    if(![outer,...voids].every(keeps))continue;
    if(outer.length>CLEAR.points||voids.reduce((s,p)=>s+p.length,0)>CLEAR.points)return null;
    const mm=pts=>pts.map(([x,y])=>[x0+x*cell,y0+y*cell]);
    return{pts:mm(outer),voids:voids.filter(p=>p.length>=3).map(mm)};
  }
  return null;
}
// The id of the piece at (x,y), 0 for none.
export function pieceAtPoint({blocks:{cell,x0,y0,W,H},label},x,y){
  const i=Math.floor((x-x0)/cell),j=Math.floor((y-y0)/cell);
  return i>=0&&j>=0&&i<W&&j<H?label[j*W+i]:0;
}
// Is everything within r of (x,y) part of the piece?
export function insidePiece(shape,id,x,y,r){
  const at=(px,py)=>pieceAtPoint(shape,px,py),{cell}=shape.blocks;
  for(let q=0;q<=r+1e-9;q+=Math.max(cell,r/8))for(let k=0;k<32;k++)if(at(x+Math.cos(k*Math.PI/16)*q,y+Math.sin(k*Math.PI/16)*q)!==id)return false;
  return true;
}
/* The height of the floor of a recess inside the box: of the surfaces first met from below (up) or from
   above, the height most of them share. null without any. */
export function recessFloor(parts,cuts,box,up){
  const grid=clearGrid(box,0.25),{W,H,pad}=grid,first=new Float32Array(W*H).fill(up?Infinity:-Infinity);
  coverCells(parts.map(p=>cutMesh(p.mesh,cuts)),grid,(k,z)=>{if(up?z<first[k]:z>first[k])first[k]=z;});
  const bins=new Map();
  for(let j=pad;j<H-pad;j++)for(let i=pad;i<W-pad;i++){
    const z=first[j*W+i];if(!Number.isFinite(z))continue;
    const b=Math.round(z/0.05);bins.set(b,(bins.get(b)||0)+1);
  }
  let best=null;
  for(const b of bins.keys()){const n=(bins.get(b-1)||0)+bins.get(b)+(bins.get(b+1)||0);if(!best||n>best.n||n===best.n&&(up?b<best.b:b>best.b))best={b,n};}
  if(!best)return null;
  // the outermost of these heights, so that the plate does not reach into the floor
  let z=up?Infinity:-Infinity;
  for(const v of first)if(Number.isFinite(v)&&Math.abs(v/0.05-best.b)<=1.5)z=up?Math.min(z,v):Math.max(z,v);
  return Math.round(z*100)/100;
}
// How far (mm) the chassis reaches past the height level into a plate under it (up) or over it, inside its outline.
export function pocketDepth(parts,cuts,outline,level,up){
  const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]),grid=clearGrid({x0:Math.min(...xs),y0:Math.min(...ys),x1:Math.max(...xs),y1:Math.max(...ys)},0.25),inside=polyCells(outline,grid);
  let deep=0;
  coverCells(parts.map(p=>cutMesh(p.mesh,cuts)),grid,(k,z)=>{if(inside[k])deep=Math.max(deep,up?level-z:z-level);});
  return deep;
}

/* ---------- a new screw hole ---------- */
/* The material an upright drill of radius r meets at (x,y): {spans: [[lo,hi]] mm, from the bottom up, edge:
   the material of the span nearest to height z does not go on for reach mm around the hole}. */
export function drillPath(meshes,x,y,r,z,reach=1){
  const R=r+reach,near=[];
  for(const{xyz,tri}of meshes)for(let f=0;f<tri.length;f+=3){
    const p=[0,1,2].map(k=>[xyz[3*tri[f+k]]*MESH_UNIT-x,xyz[3*tri[f+k]+1]*MESH_UNIT-y,xyz[3*tri[f+k]+2]*MESH_UNIT]);
    if([0,1].some(c=>Math.min(p[0][c],p[1][c],p[2][c])>R||Math.max(p[0][c],p[1][c],p[2][c])<-R))continue;
    const den=(p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]);
    if(Math.abs(den)>1e-9)near.push([p,den]);
  }
  // the winding number tells the inside, also where the solids of the parts overlap
  const spansAt=(px,py)=>{
    const hits=[];
    for(const[[a,b,c],den]of near){
      const u=((px-a[0])*(c[1]-a[1])-(py-a[1])*(c[0]-a[0]))/den,v=((b[0]-a[0])*(py-a[1])-(b[1]-a[1])*(px-a[0]))/den;
      if(u>=0&&v>=0&&u+v<1)hits.push([a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]),den<0?1:-1]);
    }
    hits.sort((p,q)=>p[0]-q[0]||q[1]-p[1]);
    const out=[];let n=0,lo=0;
    for(const[h,d]of hits){if(!n&&d>0)lo=h;n=Math.max(0,n+d);if(!n&&d<0&&h-lo>0.01)out.push([lo,h]);}
    return out.reduce((list,s)=>{const last=list.at(-1);if(last&&s[0]-last[1]<0.02)last[1]=Math.max(last[1],s[1]);else list.push(s.slice());return list;},[]);
  };
  const spans=spansAt(0.00137,0.00071); // off the corners and sides of the mesh
  if(!spans.length)return{spans,edge:true};
  const away=s=>Math.max(s[0]-z,z-s[1],0),first=spans.reduce((m,s)=>away(s)<away(m)?s:m),mid=(first[0]+first[1])/2;
  let edge=false;
  for(let k=0;k<16&&!edge;k++){const a=(k+0.31)*Math.PI/8;edge=!spansAt(Math.cos(a)*R,Math.sin(a)*R).some(s=>s[0]<=mid&&s[1]>=mid);}
  return{spans,edge};
}

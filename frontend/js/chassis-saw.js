// Open Jig Studio — a chassis sawn apart to be put together again as one with suspension: the pieces that the cuts of
// S.chassisCuts with keep 0 make (they leave both sides), the section each piece goes to, and how far a section can slide
// up before it meets the middle. Neither the page nor S is touched; lengths are mm in chassis coordinates.
import { cutMesh } from './chassis-cut.js';
import { MESH_UNIT } from './chassis-mesh.js';

export const LEAN_MAX=45; // degrees a saw cut can lean from upright
export const SAW_SEATS=['front','mid','rear','off']; // off: thrown away
const CELL=0.5,LEAST_CELLS=4; // mm; so many of them have to meet before it counts (1 mm²)
export const splitsOf=cuts=>cuts.filter(c=>c.keep===0),trimsOf=cuts=>cuts.filter(c=>c.keep!==0);

/* ---------- the pieces ---------- */
// [{part, sides, whole, mesh, box: [x0, x1, y0, y1, z0, z1]}]. sides has one letter for each cut: + the side its axis points
// to, - the other one, 0 a cut that does not go through. A cut with a part goes through that one only.
export function sawParts(parts,splits){
  return parts.flatMap(part=>{
    let list=[{sides:'',mesh:part.mesh}];
    splits.forEach(cut=>{list=list.flatMap(q=>{
      const halves=cut.part&&cut.part!==part.id?[]:[1,-1].map(keep=>({sides:q.sides+(keep>0?'+':'-'),mesh:cutMesh(q.mesh,[{...cut,keep}])})).filter(h=>h.mesh.tri.length);
      return halves.length===2?halves:[{...q,sides:q.sides+(halves[0]?.sides.at(-1)||'0')}];
    });});
    return list.filter(q=>q.mesh.tri.length).map(q=>({part,...q,whole:list.length===1,box:boxOf(q.mesh)}));
  });
}
function boxOf({xyz,tri,rings,z}){
  if(rings){const[x,y]=[0,1].map(k=>rings[0].map(p=>p[k]));return[Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y),...z];}
  const b=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity];
  for(const i of tri)for(let k=0;k<3;k++){const v=xyz[3*i+k]*MESH_UNIT;if(v<b[2*k])b[2*k]=v;if(v>b[2*k+1])b[2*k+1]=v;}
  return b;
}
/* What the user chose: [{part, sides, seat}], the later one first; 0 in sides stands for either side, so both pieces of a
   further cut keep the choice of the one they were. seat null: back to where the piece lies. */
export function seatOf(seats,{part,sides}){return seats.findLast(q=>q.part===part.id&&[...sides].every((c,i)=>(q.sides[i]||'0')==='0'||c===q.sides[i]))?.seat||null;}
export function chooseSeat(seats,piece,seat){const left=seats.filter(q=>q.part!==piece.part.id||q.sides!==piece.sides);return seat||seatOf(left,piece)?[...left,{part:piece.part.id,sides:piece.sides,seat}]:left;}
// The choices after a cut was added, taken away or put another way; before, after: of splitsOf(). What was chosen for one side of
// a cut that is gone is dropped: it says nothing of the two together.
export function moveSeats(seats,before,after){return seats.filter(q=>before.every((c,i)=>after.includes(c)||(q.sides[i]||'0')==='0')).map(q=>({...q,sides:after.map(c=>q.sides[before.indexOf(c)]||'0').join('')}));}
// Of the chassis turned over: the axes across and upright point the other way (turnCutOver()).
export function turnSeatsOver(seats,splits){return seats.map(q=>({...q,sides:[...q.sides].map((c,i)=>splits[i]?.dir==='y'?c:c==='+'?'-':c==='-'?'+':c).join('')}));}
export function cleanSeats(raw,parts,splits){
  return(Array.isArray(raw)?raw:[]).filter(q=>q&&parts.some(p=>p.id===q.part)&&typeof q.sides==='string'&&/^[-+0]*$/.test(q.sides)&&q.sides.length===splits.length&&(q.seat===null||SAW_SEATS.includes(q.seat))).slice(-200).map(({part,sides,seat})=>({part,sides,seat}));
}

/* ---------- what is above what ---------- */
// The material over each cell of a box [x0, x1, y0, y1]: Map cell → [[from, to] in z]. Every shell of a mesh counts for itself.
// In place of a mesh, a plate: {rings: its outline first, then its openings, z: [from, to]}.
function columnsOf(meshes,[x0,x1,y0,y1]){
  const nx=Math.max(1,Math.round((x1-x0)/CELL)),ny=Math.max(1,Math.round((y1-y0)/CELL)),out=new Map(),at=(o,i)=>o+(i+0.5)*CELL+0.0137;
  const put=(key,span)=>{if(!out.has(key))out.set(key,[]);out.get(key).push(span);};
  meshes.filter(m=>m.rings).forEach(({rings,z})=>{for(let j=0;j<ny;j++){
    const y=at(y0,j),cross=[];rings.forEach(r=>r.forEach((a,k)=>{const b=r[(k+1)%r.length];if((a[1]>y)!==(b[1]>y))cross.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));}));
    cross.sort((a,b)=>a-b);for(let k=0;k+1<cross.length;k+=2)for(let i=Math.max(0,Math.ceil((cross[k]-x0-0.0137)/CELL-0.5));i<nx&&at(x0,i)<=cross[k+1];i++)put(j*nx+i,z);
  }});
  for(const{xyz,tri,parts=[0]}of meshes.filter(m=>!m.rings))parts.forEach((from,s)=>{
    const hits=new Map(),to=parts[s+1]??tri.length;
    for(let f=from;f<to;f+=3){
      const p=[0,1,2].map(k=>{const i=3*tri[f+k];return[xyz[i]*MESH_UNIT,xyz[i+1]*MESH_UNIT,xyz[i+2]*MESH_UNIT];}),n=(p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]);if(!n)continue;
      const span=(k,o,m)=>{const v=p.map(q=>q[k]);return[Math.max(0,Math.floor((Math.min(...v)-o)/CELL-0.6)),Math.min(m-1,Math.ceil((Math.max(...v)-o)/CELL))];},[i0,i1]=span(0,x0,nx),[j0,j1]=span(1,y0,ny);
      for(let j=j0;j<=j1;j++){
        const y=at(y0,j),cross=[]; // where the line across at y goes into and out of the triangle; each edge is taken the same way round by both its faces
        for(let k=0;k<3;k++){let a=p[k],b=p[(k+1)%3];if(a[1]>b[1])[a,b]=[b,a];if(a[1]<=y&&b[1]>y)cross.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));}
        if(cross.length<2)continue;const lo=Math.min(...cross),hi=Math.max(...cross);
        for(let i=i0;i<=i1;i++){
          const x=at(x0,i);if(x<=lo||x>hi)continue;
          const u=((x-p[0][0])*(p[2][1]-p[0][1])-(y-p[0][1])*(p[2][0]-p[0][0]))/n,v=((p[1][0]-p[0][0])*(y-p[0][1])-(p[1][1]-p[0][1])*(x-p[0][0]))/n,key=j*nx+i;
          if(!hits.has(key))hits.set(key,[]);hits.get(key).push(p[0][2]+u*(p[1][2]-p[0][2])+v*(p[2][2]-p[0][2]));
        }
      }
    }
    hits.forEach((z,key)=>{z.sort((a,b)=>a-b);for(let i=0;i+1<z.length;i+=2)put(key,[z[i],z[i+1]]);});
  });
  return{nx,ny,at:key=>[at(x0,key%nx),at(y0,Math.floor(key/nx))],cells:out};
}
// Posts of the fixed part in holes of the moving one, [[x, y]] with x > 0 of those that have a twin on the other side: cells
// where only the fixed part is, as deep as the moving part around them on all four sides.
const POST_NEAR=12,POST_DEEP=2,POST_CELLS=[4,160]; // cells to the wall of the hole; mm that the two share in height; size of a post
function postsIn(m,f,middle){
  const shares=(key,own)=>{const o=m.cells.get(key);return!!o&&own.some(([a,b])=>o.some(([lo,hi])=>Math.min(b,hi)-Math.max(a,lo)>=POST_DEEP));},found=new Set();
  f.cells.forEach((own,key)=>{
    if(m.cells.has(key))return;const i=key%m.nx,j=Math.floor(key/m.nx);
    if([[1,0],[-1,0],[0,1],[0,-1]].every(([u,v])=>{for(let k=1;k<=POST_NEAR;k++){const x=i+u*k,y=j+v*k;if(x<0||x>=m.nx||y<0||y>=m.ny)return false;if(shares(y*m.nx+x,own))return true;}return false;}))found.add(key);
  });
  const spots=[];
  found.forEach(key=>{
    if(!found.has(key))return;const group=[key];found.delete(key);
    for(let n=0;n<group.length;n++){const i=group[n]%m.nx,j=Math.floor(group[n]/m.nx);for(let u=-2;u<=2;u++)for(let v=-2;v<=2;v++){const x=i+u,y=j+v,k=y*m.nx+x;if(x>=0&&x<m.nx&&found.has(k)){found.delete(k);group.push(k);}}}
    if(group.length>=POST_CELLS[0]&&group.length<=POST_CELLS[1])spots.push([0,1].map(k=>group.reduce((s,q)=>s+m.at(q)[k],0)/group.length));
  });
  return spots.filter(([x,y])=>x>=3&&spots.some(q=>Math.hypot(q[0]+x,q[1]-y)<1)).map(q=>q.map(v=>Math.round(v*2)/2)).sort((p,q)=>Math.abs(p[1]-middle)-Math.abs(q[1]-middle));
}
// The material over a point, [[from, to]], lowest first.
export function materialAt(meshes,x,y){return[...columnsOf(meshes,[x-CELL/2,x+CELL/2,y-CELL/2,y+CELL/2]).cells.values()].flat().sort((a,b)=>a[0]-b[0]);}
/* A section that goes up beside the middle: {room: mm until it meets it, null when it never does, gaps: [[mm, x, y, z]]
   where that is, the first one first, rod: [x, y] where a shaft on either side goes through both, or null, rods: every such
   place, the one nearest the middle first}. A post of the middle that stands in a hole of the section is such a place; without
   any, one where the two lie over each other. */
export function slideRoom(moving,fixed){
  const box=list=>list.map(boxOf).reduce((b,q)=>q.map((v,k)=>k%2?Math.max(v,b[k]):Math.min(v,b[k]))),none={room:null,gaps:[],rod:null,rods:[]};if(!moving.length||!fixed.length)return none;
  const a=box(moving),b=box(fixed),wide=Math.ceil(Math.min(Math.max(-a[0],a[1]),Math.max(-b[0],b[1])))+CELL,y0=Math.max(a[2],b[2]),y1=Math.min(a[3],b[3]);if(y1-y0<CELL)return none;
  const field=[-wide,wide,y0,y1],m=columnsOf(moving,field),f=columnsOf(fixed,field),gaps=[],both=new Set();
  m.cells.forEach((own,key)=>{
    const over=f.cells.get(key);if(!over)return;both.add(key);let gap=Infinity,z=0;
    own.forEach(([lo,hi])=>over.forEach(([from,to])=>{if(from+to>lo+hi&&from-hi<gap){gap=from-hi;z=hi;}}));
    if(gap<Infinity)gaps.push([Math.max(0,gap),...m.at(key),z]);
  });
  gaps.sort((p,q)=>p[0]-q[0]);
  let rod=null,best=Infinity;const free=(i,j)=>[[0,0],[2,0],[-2,0],[0,2],[0,-2]].every(([u,v])=>both.has((j+v)*m.nx+i+u));
  both.forEach(key=>{const i=key%m.nx,j=Math.floor(key/m.nx),[x,y]=m.at(key);if(x<3||x>20||!free(i,j)||!free(m.nx-1-i,j))return;const far=Math.abs(x-10);if(far<best){best=far;rod=[Math.round(x*2)/2,Math.round(y*2)/2];}});
  const rods=postsIn(m,f,(b[2]+b[3])/2);
  return{room:gaps.length>=LEAST_CELLS?gaps[LEAST_CELLS-1][0]:null,gaps,rod:rods[0]||rod,rods:rods.length?rods:rod?[rod]:[]};
}

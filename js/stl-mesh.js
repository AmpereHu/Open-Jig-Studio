// Open Jig Studio — triangle lists of STL solids: from Three.js geometry, cleaned, checked, written.
// Touches no page, so node can load it.

export function geometryTriangles(geo){
  const pos=geo.attributes.position;
  const idx=geo.index?geo.index.array:null;
  const tris=[];
  const vertex=i=>[pos.getX(i),pos.getY(i),pos.getZ(i)];
  if(idx){
    for(let i=0;i<idx.length;i+=3)tris.push([vertex(idx[i]),vertex(idx[i+1]),vertex(idx[i+2])]);
  }else{
    for(let i=0;i<pos.count;i+=3)tris.push([vertex(i),vertex(i+1),vertex(i+2)]);
  }
  return tris;
}
const vKey=v=>Math.round(v[0]*10000)+','+Math.round(v[1]*10000)+','+Math.round(v[2]*10000);
function isFlatTriangle([a,b,c]){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  return Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)<1e-10;
}
/* The triangles of geo, or a list of triangles, without the zero-area ones, still closed. A
   triangle with a doubled vertex can simply go. One with three different vertices on a line (earcut
   makes them when points of openings line up) joins a long edge to its two halves, and dropping it
   leaves a gap; instead the triangle on the other side of the long edge is split at the middle vertex. */
export function solidTriangles(geo){return cleanTriangles(geometryTriangles(geo));}
export function cleanTriangles(input){
  const tris=input.filter(tri=>new Set(tri.map(vKey)).size===3);
  for(let left=tris.length;left>0;left--){
    const at=tris.findIndex(isFlatTriangle);if(at<0)break;
    const[a,b,c]=tris[at],len=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
    // p-q is the long edge, m the vertex between its ends
    const[p,q,m]=[[a,b,c],[b,c,a],[c,a,b]].sort((e,f)=>len(f[0],f[1])-len(e[0],e[1]))[0];
    tris.splice(at,1);
    const kp=vKey(p),kq=vKey(q),km=vKey(m);
    const turns=tri=>[tri,[tri[1],tri[2],tri[0]],[tri[2],tri[0],tri[1]]];
    const across=tri=>turns(tri).find(e=>vKey(e[0])===kq&&vKey(e[1])===kp);
    const next=tris.findIndex(across);if(next<0)continue; // an open edge: the validation reports it
    const d=across(tris[next])[2];
    tris.splice(next,1,...(vKey(d)===km?[]:[[q,m,d],[m,p,d]]));
  }
  return tris;
}
// Closed: every edge is used exactly twice, once in each direction (so all faces point outwards).
export function validateSTLGeometry(tris){
  const edges=new Map();
  let volume=0;
  tris.forEach(([a,b,c])=>{
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
    [[a,b],[b,c],[c,a]].forEach(([p,q])=>{
      const kp=vKey(p),kq=vKey(q),fwd=kp<kq,key=fwd?kp+'|'+kq:kq+'|'+kp;
      const n=edges.get(key)||[0,0];n[fwd?0:1]++;edges.set(key,n);
    });
  });
  let boundaryEdges=0;
  edges.forEach(([fwd,back])=>{if(fwd!==1||back!==1)boundaryEdges++;});
  return{triangles:tris.length,boundaryEdges,volume,closed:tris.length>0&&boundaryEdges===0&&Math.abs(volume)>1e-6};
}
export function binarySTLBlob(tris,flipWinding){
  const buffer=new ArrayBuffer(84+tris.length*50);
  const view=new DataView(buffer);
  const header='Open Jig Studio STL; mm; unofficial, not affiliated with TAMIYA; own risk';
  for(let i=0;i<header.length;i++)view.setUint8(i,header.charCodeAt(i));
  view.setUint32(80,tris.length,true);
  let offset=84;
  tris.forEach(([a,b,c])=>{
    const p=flipWinding?[a,c,b]:[a,b,c];
    const ux=p[1][0]-p[0][0],uy=p[1][1]-p[0][1],uz=p[1][2]-p[0][2];
    const vx=p[2][0]-p[0][0],vy=p[2][1]-p[0][1],vz=p[2][2]-p[0][2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;
    [nx,ny,nz,...p[0],...p[1],...p[2]].forEach(v=>{view.setFloat32(offset,v,true);offset+=4;});
    view.setUint16(offset,0,true);offset+=2;
  });
  return new Blob([buffer],{type:'model/stl'});
}

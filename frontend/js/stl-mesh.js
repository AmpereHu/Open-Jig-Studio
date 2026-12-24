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
/* Triangles made one closed solid where their corners miss each other by up to tol. Only the
   corners of open edges (an edge without its reverse) move: each becomes the nearest such corner
   kept within tol, or is kept; triangles left with a doubled corner go. Then, where a corner of an
   open edge lies on another open edge, the triangle along that edge is split there (a T-junction).
   Closed parts stay as they are: welding corners that are tol apart there can join faces that only
   come close. Zero-area triangles are left for cleanTriangles(). */
export function stitchTriangles(input,tol){
  const pts=[],ids=new Map();
  let tris=input.map(tri=>tri.map(v=>{
    const key=v[0]+','+v[1]+','+v[2];let n=ids.get(key);
    if(n===undefined){n=pts.length;ids.set(key,n);pts.push(v);}
    return n;
  }));
  const N=pts.length,ek=(a,b)=>a*N+b;
  const openEdges=()=>{
    const count=new Map(),open=[];
    for(const tri of tris)for(let e=0;e<3;e++){const k=ek(tri[e],tri[(e+1)%3]);count.set(k,(count.get(k)||0)+1);}
    count.forEach((n,k)=>{const a=Math.floor(k/N),b=k-a*N;if(n>(count.get(ek(b,a))||0))open.push([a,b]);});
    return open;
  };
  const rep=pts.map((_,n)=>n),cells=new Map(),size=Math.max(tol,1e-9);
  [...new Set(openEdges().flat())].sort((a,b)=>a-b).forEach(n=>{
    const v=pts[n],i=Math.floor(v[0]/size),j=Math.floor(v[1]/size),k=Math.floor(v[2]/size);let bd=tol,best=-1;
    for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++)for(let c=k-1;c<=k+1;c++)for(const m of cells.get(a+','+b+','+c)||[]){
      const p=pts[m],d=Math.hypot(p[0]-v[0],p[1]-v[1],p[2]-v[2]);if(d<=bd){bd=d;best=m;}
    }
    if(best>=0){rep[n]=best;return;}
    const ck=i+','+j+','+k;if(!cells.has(ck))cells.set(ck,[]);cells.get(ck).push(n);
  });
  tris=tris.map(tri=>tri.map(n=>rep[n])).filter(([a,b,c])=>a!==b&&b!==c&&c!==a);
  for(let round=0;round<20;round++){
    const open=openEdges(),ends=[...new Set(open.flat())],split=new Map();
    open.forEach(([a,b])=>{
      const p=pts[a],q=pts[b],d=[0,1,2].map(k=>q[k]-p[k]),L2=d[0]*d[0]+d[1]*d[1]+d[2]*d[2],on=[];
      ends.forEach(v=>{
        if(v===a||v===b)return;
        const r=pts[v],f=((r[0]-p[0])*d[0]+(r[1]-p[1])*d[1]+(r[2]-p[2])*d[2])/L2;
        if(f>0&&f<1&&Math.hypot(...[0,1,2].map(k=>p[k]+d[k]*f-r[k]))<=tol)on.push([f,v]);
      });
      if(on.length)split.set(ek(a,b),on.sort((u,w)=>u[0]-w[0]).map(x=>x[1]));
    });
    if(!split.size)break;
    tris=tris.flatMap(tri=>{
      for(let e=0;e<3;e++){
        const a=tri[e],b=tri[(e+1)%3],c=tri[(e+2)%3],on=split.get(ek(a,b));
        if(!on)continue;
        split.delete(ek(a,b));
        const row=[a,...on,b];
        return row.slice(1).map((v,i)=>[row[i],v,c]);
      }
      return[tri];
    });
  }
  return tris.map(tri=>tri.map(n=>pts[n]));
}
// Closed: every edge is used exactly twice, once in each direction (so all faces point outwards).
// open: edges used more often one way than the other, so real gaps; two parts that only touch along an edge leave none.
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
  let boundaryEdges=0,open=0;
  edges.forEach(([fwd,back])=>{if(fwd!==1||back!==1)boundaryEdges++;if(fwd!==back)open++;});
  return{triangles:tris.length,boundaryEdges,open,volume,closed:tris.length>0&&boundaryEdges===0&&Math.abs(volume)>1e-6};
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

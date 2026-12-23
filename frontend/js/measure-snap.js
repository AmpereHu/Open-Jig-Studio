// Open Jig Studio — what a point picked in the 3D view snaps to, and the distance of two of them.
// No DOM and no Three.js. Lengths in mm.
const HOLE_REACH=1; // radius taken for a hole whose own is not known

// The corner within reach of p, else the nearest point of an edge. pos: x,y,z of both ends of each edge.
export function edgeSpot(pos,p,reach){
  let corner=null,edge=null,dc=reach,de=reach;
  for(let i=0;i<pos.length;i+=6){
    const a=[pos[i],pos[i+1],pos[i+2]],v=[pos[i+3]-a[0],pos[i+4]-a[1],pos[i+5]-a[2]],w=[p[0]-a[0],p[1]-a[1],p[2]-a[2]];
    const n=v[0]*v[0]+v[1]*v[1]+v[2]*v[2],k=n?Math.min(1,Math.max(0,(v[0]*w[0]+v[1]*w[1]+v[2]*w[2])/n)):0;
    const d=Math.hypot(w[0]-k*v[0],w[1]-k*v[1],w[2]-k*v[2]);
    if(d>reach)continue;
    if(d<=de){de=d;edge=[a[0]+k*v[0],a[1]+k*v[1],a[2]+k*v[2]];}
    for(const e of[0,1]){
      const q=[a[0]+e*v[0],a[1]+e*v[1],a[2]+e*v[2]],dq=Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
      if(dq<=dc){dc=dq;corner=q;}
    }
  }
  return corner?{p:corner,kind:'corner'}:edge&&{p:edge,kind:'edge'};
}
// The hole the ray enters, by the end that faces the viewer. The ray goes on through it, so the mesh behind
// (far away) says nothing about it; a mesh in front hides it.
export function holeSpot({o,d},holes,far,reach){
  if(Math.abs(d[2])<0.05)return null; // from the side no hole is seen
  let best=null;
  for(const h of holes){
    const z=d[2]<0?h.z1:h.z0,k=(z-o[2])/d[2],off=Math.hypot(o[0]+k*d[0]-h.x,o[1]+k*d[1]-h.y);
    if(k>0&&k<=far+0.05&&off<=(h.r??HOLE_REACH)+reach&&(!best||k<best.k))best={k,p:[h.x,h.y,z],h};
  }
  return best&&{p:best.p,kind:'hole',d:best.h.r===null?null:best.h.r*2};
}
// Two holes: the distance of their centres seen from above, whatever the heights of their ends.
export function gapOf(a,b){
  const[dx,dy,dz]=b.p.map((v,k)=>v-a.p[k]),centres=a.kind==='hole'&&b.kind==='hole';
  return{dist:centres?Math.hypot(dx,dy):Math.hypot(dx,dy,dz),dx,dy,dz,centres};
}

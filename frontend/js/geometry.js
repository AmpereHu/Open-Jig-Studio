// Open Jig Studio — polygon intersection / overlap geometry helpers.
import { bboxOf, clamp, pointInPoly, polyArea } from './state.js';

/* ---------- polygon intersection (cutout / slot overlap checks) ---------- */
/* polygon-intersection:start */
export function cleanPoly(pts){
  const out=[];
  (pts||[]).forEach(p=>{
    const q=[Number(p[0]),Number(p[1])];
    if(!out.length||Math.hypot(q[0]-out[out.length-1][0],q[1]-out[out.length-1][1])>1e-9)out.push(q);
  });
  if(out.length>1&&Math.hypot(out[0][0]-out[out.length-1][0],out[0][1]-out[out.length-1][1])<=1e-9)out.pop();
  return out;
}
export function pointSegDist(px,py,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy;
  const t=L2?clamp(((px-a[0])*dx+(py-a[1])*dy)/L2,0,1):0;
  return Math.hypot(px-(a[0]+dx*t),py-(a[1]+dy*t));
}
export function pointInPolyInclusive(x,y,pts,tol=1e-7){
  for(let i=0;i<pts.length;i++){
    if(pointSegDist(x,y,pts[i],pts[(i+1)%pts.length])<=tol)return true;
  }
  return pointInPoly(x,y,pts);
}
export function segmentSplitParams(a,b,c,d){
  const r=[b[0]-a[0],b[1]-a[1]],s=[d[0]-c[0],d[1]-c[1]];
  const denom=r[0]*s[1]-r[1]*s[0],qp=[c[0]-a[0],c[1]-a[1]];
  const out=[];
  const add=t=>{if(t>=-1e-9&&t<=1+1e-9)out.push(clamp(t,0,1));};
  if(Math.abs(denom)>1e-12){
    const t=(qp[0]*s[1]-qp[1]*s[0])/denom;
    const u=(qp[0]*r[1]-qp[1]*r[0])/denom;
    if(u>=-1e-9&&u<=1+1e-9)add(t);
  }else if(Math.abs(qp[0]*r[1]-qp[1]*r[0])<=1e-9){
    const L2=r[0]*r[0]+r[1]*r[1];
    if(L2>0){
      add(((c[0]-a[0])*r[0]+(c[1]-a[1])*r[1])/L2);
      add(((d[0]-a[0])*r[0]+(d[1]-a[1])*r[1])/L2);
    }
  }
  return out;
}
export function simplifyCollinear(pts){
  let out=cleanPoly(pts),changed=true;
  while(changed&&out.length>3){
    changed=false;
    const next=[];
    for(let i=0;i<out.length;i++){
      const prev=out[(i-1+out.length)%out.length],cur=out[i],nxt=out[(i+1)%out.length];
      const cross=(cur[0]-prev[0])*(nxt[1]-cur[1])-(cur[1]-prev[1])*(nxt[0]-cur[0]);
      const dot=(cur[0]-prev[0])*(nxt[0]-cur[0])+(cur[1]-prev[1])*(nxt[1]-cur[1]);
      if(Math.abs(cross)<=1e-9&&dot>=0){changed=true;continue;}
      next.push(cur);
    }
    out=next;
  }
  return out;
}
/* The edges of a polygon by height, in rows of 1 mm, so that a point is held against those level with it only.
   at(y0, y1): every edge [a, b] that comes within 1e-6 of these heights (some twice, others too). The two tests
   answer just as pointInPoly() and polyEdgeDist()<=1e-7 do for the whole polygon. */
function edgeRows(P){
  const all=P.map((a,i)=>[a,P[(i+1)%P.length]]),row=v=>Math.floor(v),b=bboxOf(P),rows=new Map();
  if(P.length>=24&&b.h<1000)all.forEach(e=>{
    const lo=row(Math.min(e[0][1],e[1][1])-1e-6),hi=row(Math.max(e[0][1],e[1][1])+1e-6);
    for(let k=lo;k<=hi;k++){if(!rows.has(k))rows.set(k,[]);rows.get(k).push(e);}
  });
  const level=y=>rows.size?rows.get(row(y))||[]:all;
  const at=(y0,y1)=>{
    const lo=row(y0),hi=row(y1);if(!rows.size||hi-lo>8)return all;
    if(lo===hi)return level(y0);
    const out=[];for(let k=lo;k<=hi;k++)if(rows.has(k))out.push(...rows.get(k));
    return out;
  };
  const inside=(x,y)=>{
    let odd=false;
    for(const[[xj,yj],[xi,yi]]of level(y))if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)odd=!odd;
    return odd;
  };
  return{at,inside,touches:(x,y)=>level(y).some(([a,b])=>pointSegDist(x,y,a,b)<=1e-7)};
}
/* Boundary loops of the region where inside(p) holds, traced along the edges of polys split at
   every crossing. Each loop has the region on its left: outer boundaries have positive area,
   enclosed islands negative. Largest first. rule tells from a list of flags, one per polygon and
   true where the point is inside it, whether the point belongs to the region. Polygons whose
   bounding boxes are apart are not tested against each other: the same loops, sooner. */
export function regionLoops(polys,rule){
  const ccw=polys.map(P=>polyArea(P)>0),boxes=polys.map(bboxOf),rows=polys.map(edgeRows);
  const near=(j,x0,y0,x1,y1,m)=>{const b=boxes[j];return x1>=b.x0-m&&x0<=b.x1+m&&y1>=b.y0-m&&y0<=b.y1+m;};
  const inside=p=>rule(polys.map((P,j)=>near(j,p[0],p[1],p[0],p[1],1e-7)&&(rows[j].touches(p[0],p[1])||rows[j].inside(p[0],p[1]))));
  const segments=[];
  const collect=(P,pi)=>{
    for(let i=0;i<P.length;i++){
      const a=P[i],b=P[(i+1)%P.length],ts=[0,1];
      const x0=Math.min(a[0],b[0]),x1=Math.max(a[0],b[0]),y0=Math.min(a[1],b[1]),y1=Math.max(a[1],b[1]);
      polys.forEach((Q,qi)=>{
        if(qi===pi||!near(qi,x0,y0,x1,y1,1e-6))return;
        for(const[c,d]of rows[qi].at(y0,y1))segmentSplitParams(a,b,c,d).forEach(t=>ts.push(t));
      });
      ts.sort((x,y)=>x-y);
      const uniq=[];
      ts.forEach(t=>{if(!uniq.length||Math.abs(t-uniq[uniq.length-1])>1e-9)uniq.push(t);});
      for(let k=0;k<uniq.length-1;k++){
        const p=[a[0]+(b[0]-a[0])*uniq[k],a[1]+(b[1]-a[1])*uniq[k]];
        const q=[a[0]+(b[0]-a[0])*uniq[k+1],a[1]+(b[1]-a[1])*uniq[k+1]];
        if(Math.hypot(q[0]-p[0],q[1]-p[1])>1e-9)segments.push([p,q,pi]);
      }
    }
  };
  polys.forEach((P,i)=>collect(P,i));
  const nodeKey=p=>Math.round(p[0]*1e6)+','+Math.round(p[1]*1e6);
  const nodes=new Map(),edgeMap=new Map();
  segments.forEach(([p,q,pi])=>{
    const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
    if(len<=1e-9)return;
    const mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2;
    let leftIn,rightIn;
    if(polys.every((Q,j)=>j===pi||!near(j,mx,my,mx,my,1e-7)||!rows[j].touches(mx,my))){
      // Off every other boundary, the segment is wholly inside or outside each other polygon
      // (it was split at every crossing), so only its own polygon's side changes across it.
      // Testing sample points beside it instead misreads short segments next to a crossing.
      const flags=polys.map((Q,j)=>j!==pi&&near(j,mx,my,mx,my,0)&&rows[j].inside(mx,my)),side=own=>rule(flags.map((v,j)=>j===pi?own:v));
      leftIn=side(ccw[pi]);
      rightIn=side(!ccw[pi]);
    }else{ // on another polygon's edge too: sample both sides
      const eps=Math.min(1e-4,len/3);
      if(eps<1e-7)return;
      const nx=-dy/len,ny=dx/len;
      leftIn=inside([mx+nx*eps,my+ny*eps]);
      rightIn=inside([mx-nx*eps,my-ny*eps]);
    }
    if(leftIn===rightIn)return;
    const from=leftIn?p:q,to=leftIn?q:p;
    const fk=nodeKey(from),tk=nodeKey(to);
    if(fk===tk)return;
    if(!nodes.has(fk))nodes.set(fk,from);
    if(!nodes.has(tk))nodes.set(tk,to);
    const key=fk+'>'+tk;
    if(!edgeMap.has(key))edgeMap.set(key,{id:key,from:fk,to:tk,
      angle:Math.atan2(nodes.get(tk)[1]-nodes.get(fk)[1],nodes.get(tk)[0]-nodes.get(fk)[0])});
  });
  const edges=Array.from(edgeMap.values());
  const outgoing=new Map();
  edges.forEach(e=>{
    if(!outgoing.has(e.from))outgoing.set(e.from,[]);
    outgoing.get(e.from).push(e);
  });
  outgoing.forEach(list=>list.sort((a,b)=>a.angle-b.angle));
  const used=new Set(),loops=[];
  edges.forEach(start=>{
    if(used.has(start.id))return;
    const loop=[];let cur=start,guard=0;
    while(cur&&!used.has(cur.id)&&guard++<edges.length+5){
      used.add(cur.id);
      loop.push(nodes.get(cur.from));
      const outs=outgoing.get(cur.to)||[];
      if(!outs.length){cur=null;break;}
      const fp=nodes.get(cur.from),tp=nodes.get(cur.to);
      const reverse=Math.atan2(fp[1]-tp[1],fp[0]-tp[0]);
      let chosen=null;
      outs.forEach(e=>{if(e.angle<reverse-1e-10&&(!chosen||e.angle>chosen.angle))chosen=e;});
      if(!chosen)chosen=outs[outs.length-1];
      cur=chosen;
      if(cur.id===start.id)break;
    }
    if(cur&&cur.id===start.id&&loop.length>=3){
      const clean=simplifyCollinear(dropCloseVertices(simplifyCollinear(loop),5e-4));
      if(clean.length>=3&&Math.abs(polyArea(clean))>1e-7)loops.push(clean);
    }
  });
  return loops.sort((a,b)=>Math.abs(polyArea(b))-Math.abs(polyArea(a)));
}
export function polygonIntersectionLoops(polyA,polyB){
  const A=cleanPoly(polyA),B=cleanPoly(polyB);
  if(A.length<3||B.length<3||Math.abs(polyArea(A))<1e-9||Math.abs(polyArea(B))<1e-9)return[];
  return regionLoops([A,B],flags=>flags.every(Boolean));
}
// The part of polyA outside every polygon of list.
export function polygonDifferenceLoops(polyA,list){
  const A=cleanPoly(polyA),rest=list.map(cleanPoly).filter(P=>P.length>=3&&Math.abs(polyArea(P))>=1e-9);
  if(A.length<3||Math.abs(polyArea(A))<1e-9)return[];
  return regionLoops([A,...rest],([inA,...inRest])=>inA&&!inRest.some(Boolean));
}
export function polygonUnionLoops(list){
  const polys=list.map(cleanPoly).filter(P=>P.length>=3&&Math.abs(polyArea(P))>=1e-9);
  if(!polys.length)return[];
  return regionLoops(polys,flags=>flags.some(Boolean));
}
// Vertices closer than tol merge: STL export welds vertices on a 1e-4 mm grid.
function dropCloseVertices(pts,tol){
  const out=[];
  pts.forEach(p=>{if(!out.length||Math.hypot(p[0]-out[out.length-1][0],p[1]-out[out.length-1][1])>tol)out.push(p);});
  while(out.length>2&&Math.hypot(out[0][0]-out[out.length-1][0],out[0][1]-out[out.length-1][1])<=tol)out.pop();
  return out;
}
// Polygon around a circle (its edges touch the circle), so the circle stays fully inside it.
export function circlePoly(x,y,r){
  const n=Math.max(24,Math.ceil(2*Math.PI*r/0.25)),R=r/Math.cos(Math.PI/n),pts=[];
  for(let i=0;i<n;i++){const a=2*Math.PI*i/n;pts.push([x+R*Math.cos(a),y+R*Math.sin(a)]);}
  return pts;
}
export function polyEdgeDist(x,y,poly){
  let d=Infinity;for(let i=0;i<poly.length;i++)d=Math.min(d,pointSegDist(x,y,poly[i],poly[(i+1)%poly.length]));return d;
}
export function segmentsProperlyCross(a,b,c,d){
  const r=[b[0]-a[0],b[1]-a[1]],s=[d[0]-c[0],d[1]-c[1]];
  const denom=r[0]*s[1]-r[1]*s[0];
  if(Math.abs(denom)<=1e-12)return false;
  const qp=[c[0]-a[0],c[1]-a[1]];
  const t=(qp[0]*s[1]-qp[1]*s[0])/denom;
  const u=(qp[0]*r[1]-qp[1]*r[0])/denom;
  return t>1e-9&&t<1-1e-9&&u>1e-9&&u<1-1e-9;
}
// The side of polyline pts within box (an axis-aligned rectangle containing every point), or
// null when the line, with its ends extended to the box, crosses itself. dirs: directions of travel
// at the two ends, for a curve whose first and last segments only approximate them.
export function auxSideRegion(pts,sign,box,dirs=null){
  const bb=bboxOf(box),x0=bb.x0,y0=bb.y0,x1=bb.x1,y1=bb.y1,W=x1-x0,H=y1-y0;
  const exit=(p,u)=>{ // where the ray p + t·u leaves the box
    let tt=Infinity;
    if(u[0]>1e-12)tt=Math.min(tt,(x1-p[0])/u[0]);else if(u[0]<-1e-12)tt=Math.min(tt,(x0-p[0])/u[0]);
    if(u[1]>1e-12)tt=Math.min(tt,(y1-p[1])/u[1]);else if(u[1]<-1e-12)tt=Math.min(tt,(y0-p[1])/u[1]);
    return[p[0]+u[0]*tt,p[1]+u[1]*tt];
  };
  const dir=(a,b)=>{const L=Math.hypot(b[0]-a[0],b[1]-a[1]);return[(b[0]-a[0])/L,(b[1]-a[1])/L];};
  const n=pts.length,[u0,un]=dirs||[dir(pts[0],pts[1]),dir(pts[n-2],pts[n-1])];
  let path=[exit(pts[0],[-u0[0],-u0[1]]),...pts,exit(pts[n-1],un)];
  for(let i=0;i<path.length-1;i++)for(let j=i+2;j<path.length-1;j++)
    if(segmentsProperlyCross(path[i],path[i+1],path[j],path[j+1]))return null;
  if(sign<0)path=path.reverse(); // keep the right side = the left of the reversed line
  // close along the box boundary counter-clockwise from the path's end back to its start
  const per=q=>Math.abs(q[1]-y0)<1e-9?q[0]-x0:Math.abs(q[0]-x1)<1e-9?W+q[1]-y0
    :Math.abs(q[1]-y1)<1e-9?W+H+x1-q[0]:2*W+H+y1-q[1];
  const P=2*(W+H),corners=[[0,[x0,y0]],[W,[x1,y0]],[W+H,[x1,y1]],[2*W+H,[x0,y1]]];
  const from=per(path[path.length-1]),span=((per(path[0])-from)%P+P)%P;
  const walk=corners.map(([c,pt])=>[((c-from)%P+P)%P,pt]).filter(([d])=>d>1e-9&&d<span-1e-9)
    .sort((a,b)=>a[0]-b[0]).map(([,pt])=>pt);
  return cleanPoly(path.concat(walk));
}
export function polyInsidePoly(inner,outer){
  if(!inner.every(p=>pointInPolyInclusive(p[0],p[1],outer,1e-7)))return false;
  for(let i=0;i<inner.length;i++){
    const a=inner[i],b=inner[(i+1)%inner.length];
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    if(!pointInPolyInclusive(mid[0],mid[1],outer,1e-7))return false;
    for(let j=0;j<outer.length;j++){
      if(segmentsProperlyCross(a,b,outer[j],outer[(j+1)%outer.length]))return false;
    }
  }
  return true;
}
export function polyMinDist(A,B){
  let best=Infinity;
  A.forEach(p=>{for(let i=0;i<B.length;i++)best=Math.min(best,pointSegDist(p[0],p[1],B[i],B[(i+1)%B.length]));});
  B.forEach(p=>{for(let i=0;i<A.length;i++)best=Math.min(best,pointSegDist(p[0],p[1],A[i],A[(i+1)%A.length]));});
  return best;
}
/* polygon-intersection:end */

/* ---------- outline loops ----------
   A closed loop taken from the chassis outline: simplified, then moved inwards or outwards.
   simplify: mm the simplified outline may be off; inset: mm inwards to start with, within insetRange. */
export const LOOP={simplify:0.05,inset:0.5,insetRange:[-5,5]};
// Douglas–Peucker on the closed loop pts: every point of pts lies within tol of the result.
export function simplifyPath(pts,tol){
  const P=cleanPoly(pts),n=P.length;if(n<4)return P;
  const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  // the loop splits into two open paths at the point farthest from the first one
  let far=1;P.forEach((p,i)=>{if(dist(p,P[0])>dist(P[far],P[0]))far=i;});
  const keep=P.map((_,i)=>i===0||i===far),todo=[[0,far],[far,n]];
  while(todo.length){
    const[i,j]=todo.pop(),a=P[i],b=P[j%n];let best=-1,at=-1;
    for(let k=i+1;k<j;k++){const d=pointSegDist(P[k][0],P[k][1],a,b);if(d>best){best=d;at=k;}}
    if(best>tol){keep[at]=true;todo.push([i,at],[at,j]);}
  }
  return P.filter((_,i)=>keep[i]);
}
const OFFSET_TOL=0.01; // mm; a round corner of an offset loop is a polygon at most this far outside its circle
/* The loop pts moved inwards by d mm (outwards when d < 0), counter-clockwise, corners that move apart
   rounded: the outer boundaries of at least 1 mm², the largest first. An outline with narrow necks falls
   apart into several when moved inwards; what it closes off when moved outwards is filled. The band within |d| of the
   outline, on the side it moves to, is cut into pieces that meet exactly: a strip along each side, a
   round fan where the corner opens up, and where it closes the two strips meet on the bisector (or,
   at a sharp corner or between short sides, simply overlap). */
export function offsetLoops(pts,d){
  let P=simplifyCollinear(cleanPoly(pts));if(P.length<3)return[];
  if(polyArea(P)<0)P=P.slice().reverse();
  const n=P.length,r=Math.abs(d),side=d>0?1:-1,band=[];
  if(r>1e-9){
    const u=P.map((a,i)=>{const b=P[(i+1)%n],L=Math.hypot(b[0]-a[0],b[1]-a[1]);return[(b[0]-a[0])/L,(b[1]-a[1])/L,L];});
    const m=u.map(([x,y])=>[-y*side,x*side]); // towards the band: inside (left) or outside (right)
    const at=(p,v,k)=>[p[0]+v[0]*k,p[1]+v[1]*k],start=new Array(n),end=new Array(n),most=2*Math.acos(r/(r+OFFSET_TOL));
    P.forEach((v,i)=>{
      const j=(i-1+n)%n,m0=m[j],m1=m[i],cos=m0[0]*m1[0]+m0[1]*m1[1];
      const turn=Math.atan2(m0[0]*m1[1]-m0[1]*m1[0],cos),opens=(u[j][0]*u[i][1]-u[j][1]*u[i][0])*side<-1e-12;
      const shift=r*Math.tan(Math.abs(turn)/2);
      if(!opens&&Math.abs(turn)<=Math.PI/3&&shift<=0.45*Math.min(u[j][2],u[i][2])){end[j]=start[i]=at(v,[m0[0]+m1[0],m0[1]+m1[1]],r/(1+cos));return;}
      end[j]=at(v,m0,r);start[i]=at(v,m1,r);
      if(!opens)return;
      // the arc seen from outside: its ends on the circle, the points between on tangents to it
      const steps=Math.max(1,Math.ceil(Math.abs(turn)/most)),w=turn/steps,R=r/Math.cos(w/2),a0=Math.atan2(m0[1],m0[0]),fan=[v,end[j]];
      for(let k=1;k<=steps;k++)fan.push(at(v,[Math.cos(a0+(k-0.5)*w),Math.sin(a0+(k-0.5)*w)],R));
      fan.push(start[i]);band.push(fan);
    });
    P.forEach((a,i)=>band.push([a,P[(i+1)%n],end[i],start[i]]));
  }
  const loops=regionLoops([P,...band],d>0?f=>f[0]&&!f.slice(1).some(Boolean):f=>f.some(Boolean));
  return loops.filter(l=>polyArea(l)>=1).sort((a,b)=>polyArea(b)-polyArea(a));
}
// The largest of them, or null.
export function offsetLoop(pts,d){return offsetLoops(pts,d)[0]||null;}
/* The openings inside an outline loop (line.voids, kept as they are without an inset): an inset that makes
   the loop smaller makes them larger. */
export function loopVoids(line){return(line.voids||[]).flatMap(v=>line.inset?offsetLoops(v,-line.inset):[v]);}
/* What a closed loop keeps of a region: the part inside it (sign 1) or outside it (-1). region is a
   list of loops, a point belonging to it when inside an odd number of them (so it may have islands).
   Returns loops in the same form: outer boundaries counter-clockwise, islands clockwise. */
export function loopCut(region,loop,sign){
  const n=region.length;
  return regionLoops([...region,cleanPoly(loop)],f=>f.slice(0,n).filter(Boolean).length%2===1&&f[n]===(sign>0));
}

/* ---------- merging openings ---------- */
/* A new hole, spring slot or cutout that overlaps existing holes or slots is merged with them
   into one opening, stored as a slot polygon. The merged holes stay in inst.holes, because guide
   lines, spring slots and rollers refer to holes by index; a hole that lies inside a slot or a
   larger hole is simply not cut again (cutHoles). */
export const OPENING_TOUCH=0.01; // mm: openings this close without a clear overlap cannot be meshed
export function holeInSlot(h,slots){
  return slots.some(sl=>pointInPolyInclusive(h[0],h[1],sl,1e-9)&&polyEdgeDist(h[0],h[1],sl)>=h[2]-0.02);
}
export function cutHoles(holes,slots){
  return(holes||[]).filter((h,i)=>!holeInSlot(h,slots||[])&&!holes.some((e,j)=>j!==i
    &&Math.hypot(h[0]-e[0],h[1]-e[1])+h[2]<=e[2]+1e-6&&(e[2]>h[2]+1e-6||j<i)));
}
/* The drilled holes (inst.drilled, [x, y, r] as the drill tool made them) that are still holes of
   their own: centre and radius within 1e-6 of a hole cut through the plate, not merged into an opening. */
export function drilledHoles(holes,slots,drilled){
  const cut=cutHoles(holes,slots);
  return(drilled||[]).filter(d=>cut.some(h=>Math.abs(h[0]-d[0])<=1e-6&&Math.abs(h[1]-d[1])<=1e-6&&Math.abs(h[2]-d[2])<=1e-6));
}
export function mergeOpening(poly,holes,slots){
  let shape=cleanPoly(poly),island=false;
  const hs=new Set(),ss=new Set();
  const depth=(h,sh)=>{const d=polyEdgeDist(h[0],h[1],sh);return pointInPolyInclusive(h[0],h[1],sh,1e-9)?h[2]+d:h[2]-d;};
  const overlapArea=(a,b)=>polygonIntersectionLoops(a,b).reduce((sum,l)=>sum+Math.abs(polyArea(l)),0);
  for(let guard=0;guard<50;guard++){
    const add=[];
    holes.forEach((h,i)=>{if(!hs.has(i)&&depth(h,shape)>OPENING_TOUCH){hs.add(i);add.push(circlePoly(h[0],h[1],h[2]));}});
    slots.forEach((sl,i)=>{if(!ss.has(i)&&overlapArea(shape,sl)>1e-4){ss.add(i);add.push(sl);}});
    if(!add.length)break;
    const loops=polygonUnionLoops([shape,...add]);
    if(loops.some(l=>polyArea(l)<0))island=true;
    const outer=loops.filter(l=>polyArea(l)>0);
    if(!outer.length)break;
    shape=simplifyCollinear(outer[0]);
  }
  let touch=false;
  holes.forEach((h,i)=>{if(!hs.has(i)&&Math.abs(depth(h,shape))<=OPENING_TOUCH)touch=true;});
  slots.forEach((sl,i)=>{if(!ss.has(i)&&polyMinDist(sl,shape)<=OPENING_TOUCH)touch=true;});
  // the merged opening must cover everything it was merged with
  const failed=[...hs].some(i=>!holeInSlot(holes[i],[shape]))
    ||[...ss].some(i=>!slots[i].every(p=>pointInPolyInclusive(p[0],p[1],shape,1e-3)));
  return{poly:shape,holes:[...hs],slots:[...ss],touch,island,failed};
}
// Replace the slots an opening was merged with (by reference) with the merged polygon, in place.
export function replaceSlots(list,merged,poly){
  for(let i=list.length-1;i>=0;i--)if(merged.includes(list[i]))list.splice(i,1);
  list.push(poly);
}

export function cloneJSON(v){return JSON.parse(JSON.stringify(v));}

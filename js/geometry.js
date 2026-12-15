// Open Jig Studio — polygon intersection / overlap geometry helpers.
import { clamp, pointInPoly, polyArea } from './state.js';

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
export function polygonIntersectionLoops(polyA,polyB){
  const A=cleanPoly(polyA),B=cleanPoly(polyB);
  if(A.length<3||B.length<3||Math.abs(polyArea(A))<1e-9||Math.abs(polyArea(B))<1e-9)return[];
  const segments=[];
  const collect=(P,Q)=>{
    for(let i=0;i<P.length;i++){
      const a=P[i],b=P[(i+1)%P.length],ts=[0,1];
      for(let j=0;j<Q.length;j++){
        segmentSplitParams(a,b,Q[j],Q[(j+1)%Q.length]).forEach(t=>ts.push(t));
      }
      ts.sort((x,y)=>x-y);
      const uniq=[];
      ts.forEach(t=>{if(!uniq.length||Math.abs(t-uniq[uniq.length-1])>1e-9)uniq.push(t);});
      for(let k=0;k<uniq.length-1;k++){
        const p=[a[0]+(b[0]-a[0])*uniq[k],a[1]+(b[1]-a[1])*uniq[k]];
        const q=[a[0]+(b[0]-a[0])*uniq[k+1],a[1]+(b[1]-a[1])*uniq[k+1]];
        if(Math.hypot(q[0]-p[0],q[1]-p[1])>1e-9)segments.push([p,q]);
      }
    }
  };
  collect(A,B);collect(B,A);
  const inBoth=p=>pointInPolyInclusive(p[0],p[1],A,1e-7)&&pointInPolyInclusive(p[0],p[1],B,1e-7);
  const nodeKey=p=>Math.round(p[0]*1e6)+','+Math.round(p[1]*1e6);
  const nodes=new Map(),edgeMap=new Map();
  segments.forEach(([p,q])=>{
    const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
    if(len<=1e-9)return;
    const eps=Math.min(1e-4,len/3);
    if(eps<1e-7)return;
    const mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2,nx=-dy/len,ny=dx/len;
    const leftIn=inBoth([mx+nx*eps,my+ny*eps]);
    const rightIn=inBoth([mx-nx*eps,my-ny*eps]);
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
      const clean=simplifyCollinear(loop);
      if(clean.length>=3&&Math.abs(polyArea(clean))>1e-7)loops.push(clean);
    }
  });
  return loops.sort((a,b)=>Math.abs(polyArea(b))-Math.abs(polyArea(a)));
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

export function cloneJSON(v){return JSON.parse(JSON.stringify(v));}

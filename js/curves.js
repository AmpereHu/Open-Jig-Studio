// Open Jig Studio — curve geometry of guide lines: Bezier curves, arcs and rounded corners, flattened to short segments.
/* A guide line is {kind, pts, …} in plate-local mm, pts being the points the user drags:
   - line / poly: straight segments; a poly may round its corners (radius, mm)
   - curve: cubic Bezier through every point. nodes[i] = {corner, in, out}: in / out are the handles
     as offsets from the point, or null for automatic ones (a smooth node gets a tangent parallel to
     its neighbours, a corner node points at them, so two corner nodes are joined by a straight line)
   - arc: start, a point on the way, end
   - loop: a closed outline taken from the chassis, counter-clockwise; base is the outline as taken,
     inset how far pts lies inside it (negative: outside). removeSign 1 keeps the inside, -1 the
     outside. It has no ends, so nothing to extend, and no points to drag.
   linePath() turns any of them into the polyline that is drawn, cut and exported. */
const CURVE_TOL=0.02;      // mm; largest gap between a curve and its segments
const CURVE_MAX_STEPS=400; // per Bezier segment or arc
export const MAX_CURVE_NODES=40;
const vAdd=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const vSub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const vMul=(a,k)=>[a[0]*k,a[1]*k];
const vLen=a=>Math.hypot(a[0],a[1]);
const vMid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const vUnit=a=>{const L=vLen(a);return L>1e-9?[a[0]/L,a[1]/L]:null;};
const round6=v=>Math.round(v*1e6)/1e6;

export function curveNode(corner=false){return{corner,in:null,out:null};}
// The handles in use at every node, automatic ones worked out. The outer handle of an end node is unused.
export function curveHandles(line){
  const pts=line.pts,n=pts.length;
  const node=i=>(line.nodes&&line.nodes[i])||curveNode();
  const out=pts.map((p,i)=>{
    const nd=node(i),prev=pts[i-1],next=pts[i+1];
    let hi=prev?vMul(vSub(prev,p),1/3):[0,0],ho=next?vMul(vSub(next,p),1/3):[0,0];
    if(prev&&next&&!nd.corner){
      const u=vUnit(vSub(next,prev))||vUnit([p[1]-prev[1],prev[0]-p[0]])||[0,0];
      hi=vMul(u,-vLen(vSub(prev,p))/3);ho=vMul(u,vLen(vSub(next,p))/3);
    }
    return{in:nd.in||hi,out:nd.out||ho};
  });
  // a smooth end node bends evenly into the handle it faces (a raised quadratic)
  const ease=(i,j,own,facing)=>{
    if(n<3||node(i).corner||node(i)[own])return;
    const q=vAdd(pts[j],vMul(out[j][facing],1.5));
    out[i][own]=vMul(vSub(q,pts[i]),2/3);
  };
  ease(0,1,'out','in');ease(n-1,n-2,'in','out');
  return out;
}
function bezierControls(line,i,handles){
  const a=line.pts[i],b=line.pts[i+1];
  return[a,vAdd(a,handles[i].out),vAdd(b,handles[i+1].in),b];
}
function bezierPoint(c,k){
  const m=1-k,w=[m*m*m,3*m*m*k,3*m*k*k,k*k*k];
  return[0,1].map(d=>c[0][d]*w[0]+c[1][d]*w[1]+c[2][d]*w[2]+c[3][d]*w[3]);
}
// Equal parameter steps, as many as the curve's second differences need to stay within CURVE_TOL.
function bezierSteps(c){
  const bend=(p,q,r)=>Math.hypot(p[0]-2*q[0]+r[0],p[1]-2*q[1]+r[1]);
  const m=Math.max(bend(c[0],c[1],c[2]),bend(c[1],c[2],c[3]));
  return Math.min(CURVE_MAX_STEPS,Math.max(1,Math.ceil(Math.sqrt(0.75*m/CURVE_TOL)-1e-6)));
}
function arcSteps(r,sweep){
  const step=2*Math.acos(1-Math.min(1,CURVE_TOL/r));
  return Math.min(CURVE_MAX_STEPS,Math.max(2,Math.ceil(Math.abs(sweep)/step)));
}
// Circle through start, middle and end; null when they lie on a straight line. sweep > 0 is counter-clockwise.
export function arcGeom(pts){
  const[a,b,c]=pts,p=vSub(b,a),q=vSub(c,a),d=2*(p[0]*q[1]-p[1]*q[0]);
  const size=Math.max(vLen(p),vLen(q),vLen(vSub(c,b)));
  if(Math.abs(d)<=1e-6*size*size||!size)return null;
  const p2=p[0]*p[0]+p[1]*p[1],q2=q[0]*q[0]+q[1]*q[1];
  const o=[(q[1]*p2-p[1]*q2)/d,(p[0]*q2-q[0]*p2)/d],ctr=vAdd(a,o);
  const ang=v=>Math.atan2(v[1]-ctr[1],v[0]-ctr[0]),turn=(from,to)=>((to-from)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);
  const a0=ang(a),ccw=d>0,full=turn(a0,ang(c)),half=turn(a0,ang(b));
  return{c:ctr,r:vLen(o),a0,sweep:ccw?full:full-2*Math.PI,sweepMid:ccw?half:half-2*Math.PI};
}
const arcAt=(g,sweep)=>[g.c[0]+g.r*Math.cos(g.a0+sweep),g.c[1]+g.r*Math.sin(g.a0+sweep)];
/* The arc through the same two ends with radius r, on the same side and still the minor (or major)
   arc. A circle smaller than half the distance between the ends cannot reach both: use that half. */
export function arcWithRadius(pts,r){
  const[a,b,c]=pts,chord=vSub(c,a),half=vLen(chord)/2,u=vUnit(chord);
  if(!u)return pts;
  const g=arcGeom(pts),rr=Math.max(r,half),s=Math.sqrt(Math.max(0,rr*rr-half*half));
  const side=u[0]*(b[1]-a[1])-u[1]*(b[0]-a[0])<0?-1:1;
  const rise=side*(g&&Math.abs(g.sweep)>Math.PI+1e-6?rr+s:rr-s),m=vMid(a,c);
  return[a,[round6(m[0]-u[1]*rise),round6(m[1]+u[0]*rise)],c];
}
// Replace each corner with an arc of the given radius, smaller where a segment is too short for it.
function roundedPath(nodes,radius){
  const pts=nodes.filter((p,i)=>!i||vLen(vSub(p,nodes[i-1]))>1e-9),n=pts.length,out=[];
  const push=p=>{if(!out.length||vLen(vSub(p,out[out.length-1]))>1e-9)out.push(p);};
  pts.forEach((p,i)=>{
    if(!i||i===n-1){push(p);return;}
    const u1=vUnit(vSub(p,pts[i-1])),u2=vUnit(vSub(pts[i+1],p));
    const turn=Math.atan2(u1[0]*u2[1]-u1[1]*u2[0],u1[0]*u2[0]+u1[1]*u2[1]),k=Math.tan(Math.abs(turn)/2);
    if(Math.abs(turn)<1e-6||Math.abs(turn)>Math.PI-1e-3){push(p);return;}
    // two corners share the segment between them; an end segment keeps a bit, which sets its direction
    const room=(q,end)=>vLen(vSub(p,q))*(end?0.95:0.5);
    const cut=Math.min(radius*k,room(pts[i-1],i===1),room(pts[i+1],i===n-2)),r=cut/k,s=Math.sign(turn);
    const from=vSub(p,vMul(u1,cut)),ctr=[from[0]-u1[1]*r*s,from[1]+u1[0]*r*s];
    const g={c:ctr,r,a0:Math.atan2(from[1]-ctr[1],from[0]-ctr[0])},steps=arcSteps(r,turn);
    push(from);
    for(let j=1;j<steps;j++)push(arcAt(g,turn*j/steps));
    push(vAdd(p,vMul(u2,cut)));
  });
  return out;
}
/* The same line on another plate. f maps plate-local points by a rigid motion; flips: it is a mirror
   image, which swaps the two sides of the line. */
export function moveLine(line,f,flips){
  const at=p=>f(p).map(round6),o=f([0,0]),dir=v=>v&&vSub(f(v),o).map(round6);
  if(line.kind==='loop'){ // a mirror image runs the other way round: turned back to counter-clockwise
    const ring=list=>{const out=list.map(at);return flips?out.reverse():out;};
    return{...line,pts:ring(line.pts),base:ring(line.base),...(line.voids?{voids:line.voids.map(ring)}:{})};
  }
  const out={...line,pts:line.pts.map(at),removeSign:flips?-line.removeSign:line.removeSign};
  if(line.nodes)out.nodes=line.nodes.map(n=>({corner:n.corner,in:dir(n.in),out:dir(n.out)}));
  delete out.axis;
  if(line.mirror){
    const ax=line.axis||{x:0,y:0,rot:0},a=ax.rot*Math.PI/180;
    const c=f([ax.x,ax.y]),u=vSub(f([-Math.sin(a),Math.cos(a)]),o);
    const rot=round6(((Math.atan2(-u[0],u[1])*180/Math.PI)%180+180)%180)%180;
    // the point of the axis nearest the plate centre: the same axis always gets the same numbers
    const along=c[0]*u[0]+c[1]*u[1],p=[c[0]-u[0]*along,c[1]-u[1]*along].map(round6);
    if(rot||vLen(p)>1e-5)out.axis={x:p[0],y:p[1],rot};
  }
  return out;
}
/* Mirror axis of a symmetric line: x=0 of the plate, unless line.axis = {x, y, rot} says otherwise (a
   line point and the angle from the y axis). Lines being designed always use x=0; a recorded line gets
   its own axis when its plate was split or the line was copied. These convert to and from the frame
   in which the axis is x=0. */
export function toAxisFrame(line,p){
  const{x,y,rot}=line.axis,a=-rot*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=p[0]-x,dy=p[1]-y;
  return[dx*c-dy*s,dx*s+dy*c];
}
export function fromAxisFrame(line,p){
  const{x,y,rot}=line.axis,a=rot*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return[x+p[0]*c-p[1]*s,y+p[0]*s+p[1]*c];
}
export function mirrorPoint(line,p){
  if(!line.axis)return[-p[0],p[1]];
  const q=toAxisFrame(line,p);return fromAxisFrame(line,[-q[0],q[1]]);
}
// Every path the line cuts along (two when symmetric), its ends extended by ext mm.
export function cutPaths(line,ext){
  if(line.kind==='loop')return[linePath(line)];
  const pts=linePath(line),[u0,u1]=endDirs(line);
  const path=[vSub(pts[0],vMul(u0,ext)),...pts,vAdd(pts[pts.length-1],vMul(u1,ext))];
  return line.mirror?[path,path.map(p=>mirrorPoint(line,p))]:[path];
}
// The line as a polyline, from its first point to its last.
export function linePath(line){
  const pts=line.pts;
  if(line.kind==='loop')return[...pts,pts[0]].map(p=>p.slice());
  if(line.kind==='curve'){
    const handles=curveHandles(line),out=[pts[0].slice()];
    for(let i=0;i<pts.length-1;i++){
      const c=bezierControls(line,i,handles),n=bezierSteps(c);
      for(let k=1;k<n;k++)out.push(bezierPoint(c,k/n));
      out.push(pts[i+1].slice());
    }
    return out;
  }
  if(line.kind==='arc'){
    const g=arcGeom(pts);
    if(!g)return(vLen(vSub(pts[2],pts[0]))>1e-9?[pts[0],pts[2]]:pts).map(p=>p.slice());
    const n=arcSteps(g.r,g.sweep),out=[pts[0].slice()];
    for(let k=1;k<n;k++)out.push(arcAt(g,g.sweep*k/n));
    out.push(pts[2].slice());
    return out;
  }
  if(line.kind==='poly'&&line.radius>0)return roundedPath(pts,line.radius).map(p=>p.slice());
  return pts.map(p=>p.slice());
}
// Unit directions of travel at the two ends: the line continues straight along them.
export function endDirs(line){
  const pts=line.pts;
  if(line.kind==='loop')return[[0,0],[0,0]]; // closed: drawn without the bit past the ends
  if(line.kind==='arc'){
    const g=arcGeom(pts);
    if(g){
      const s=Math.sign(g.sweep),a1=g.a0+g.sweep;
      return[[-Math.sin(g.a0)*s,Math.cos(g.a0)*s],[-Math.sin(a1)*s,Math.cos(a1)*s]];
    }
  }
  const path=line.kind==='curve'?null:linePath(line);
  const first=(p,list)=>{for(const q of list){const u=vUnit(vSub(q,p));if(u)return u;}return[1,0];};
  if(path){
    const rev=path.slice().reverse();
    return[first(path[0],path.slice(1)),vMul(first(rev[0],rev.slice(1)),-1)];
  }
  const handles=curveHandles(line),n=pts.length;
  const ctrl=pts.slice(1).flatMap((_,i)=>bezierControls(line,i,handles)),rev=ctrl.slice().reverse();
  return[first(pts[0],ctrl),vMul(first(pts[n-1],rev),-1)];
}
/* Two spots on the line clear of the draggable points, as {p, u: direction of travel}: the first is
   for the keep / remove labels (middle of the longest span), the second for the name. */
export function lineAnchors(line){
  const pts=line.pts;
  if(line.kind==='arc'){
    const g=arcGeom(pts);
    if(g){
      const s=Math.sign(g.sweep);
      return[g.sweepMid/2,(g.sweepMid+g.sweep)/2].map(w=>({p:arcAt(g,w),u:[-Math.sin(g.a0+w)*s,Math.cos(g.a0+w)*s]}));
    }
  }
  const handles=line.kind==='curve'?curveHandles(line):null;
  const spans=pts.slice(1).map((q,i)=>{
    const straight=vUnit(vSub(q,pts[i]))||[1,0];
    if(!handles)return{i,len:vLen(vSub(q,pts[i])),p:vMid(pts[i],q),u:straight};
    const c=bezierControls(line,i,handles);
    return{i,len:vLen(vSub(q,pts[i])),p:bezierPoint(c,0.5),u:vUnit(vSub(vAdd(c[3],c[2]),vAdd(c[1],c[0])))||straight};
  });
  const longest=list=>list.reduce((m,s)=>s.len>m.len?s:m);
  const side=longest(spans),rest=spans.filter(s=>s!==side);
  return[side,handles&&rest.length?longest(rest):spans[0]];
}
// Add a point halfway along segment seg without changing the line's shape; returns its index.
export function insertNode(line,seg){
  const pts=line.pts;
  if(line.kind!=='curve'){pts.splice(seg+1,0,vMid(pts[seg],pts[seg+1]).map(round6));return seg+1;}
  const handles=curveHandles(line),A=line.nodes[seg],B=line.nodes[seg+1];
  if(A.corner&&B.corner&&!A.out&&!B.in){
    pts.splice(seg+1,0,vMid(pts[seg],pts[seg+1]).map(round6));
    line.nodes.splice(seg+1,0,curveNode(true));
    return seg+1;
  }
  const c=bezierControls(line,seg,handles);
  const p01=vMid(c[0],c[1]),p12=vMid(c[1],c[2]),p23=vMid(c[2],c[3]),l=vMid(p01,p12),r=vMid(p12,p23),m=vMid(l,r);
  const off=(q,p)=>vSub(q,p).map(round6);
  // the split halves the facing handles; a smooth neighbour keeps its other one as it is
  if(!A.corner&&seg>0)A.in=handles[seg].in.map(round6);
  if(!B.corner&&seg+2<pts.length)B.out=handles[seg+1].out.map(round6);
  A.out=off(p01,c[0]);B.in=off(p23,c[3]);
  pts.splice(seg+1,0,m.map(round6));
  line.nodes.splice(seg+1,0,{corner:false,in:off(l,m),out:off(r,m)});
  return seg+1;
}
export function removeNode(line,i){
  line.pts.splice(i,1);
  if(line.nodes)line.nodes.splice(i,1);
}
// Move one handle (which: 'in' or 'out') to offset v; on a smooth node the other one stays in line with it.
export function setHandle(line,i,which,v){
  const nd=line.nodes[i],other=which==='in'?'out':'in';
  if(!nd.corner){
    const len=vLen(curveHandles(line)[i][other]),u=vUnit(v);
    if(u)nd[other]=vMul(u,-len).map(round6);
  }
  nd[which]=v;
}

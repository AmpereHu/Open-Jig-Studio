// Open Jig Studio — what holds the carbon plate on an exported jig: walls along the plate's own
// edges and M2 nut traps under its holes. Touches no page, so node can load it.
import { BUILD, placeOnSource } from './build-plan.js';
import { cutPaths } from './curves.js';
import { auxSideRegion, circlePoly, cleanPoly, cutHoles, drilledHoles, pointSegDist, polyEdgeDist, polyMinDist, polygonDifferenceLoops, polygonIntersectionLoops, regionLoops, simplifyCollinear } from './geometry.js';
import { bboxOf, pointInPoly, polyArea } from './state.js';
import { stitchTriangles } from './stl-mesh.js';

/* mm. gap: between the plate and the wall (gapMax the most it can be set to); wall: thickness;
   bolt: diameter of an M2 hole through the jig; nut: across the flats of the trap, depth from
   the bottom, the base it needs and the least wall around it; m2: plate hole diameter taken as M2;
   guide: how much wider than the drilled hole a drill guide is. */
export const JIG_HOLD={gap:0.15,gapMax:0.5,wall:2,bolt:2.4,nutFlat:4.1,nutDepth:1.8,nutBase:3,nutWall:0.8,m2:2,m2Tol:0.05,guide:0.1};
const HOLD_ARC=Math.PI/18; // round outside corners of a wall in steps of 10°

export function pathDist(p,path){return path.reduce((m,b,i)=>i?Math.min(m,pointSegDist(p[0],p[1],path[i-1],b)):m,Infinity);}
/* For each side of loop (side i runs from point i to i+1): true when a recorded cut runs along it,
   that is the points at 0.3 and 0.7 of the side lie on a cut line, ends extended. */
export function cutSides(loop,cuts){
  const paths=(cuts||[]).flatMap(line=>cutPaths(line,1000));
  const covered=p=>paths.some(path=>pathDist(p,path)<0.02);
  return loop.map((a,i)=>{
    const b=loop[(i+1)%loop.length],at=k=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
    return covered(at(0.3))&&covered(at(0.7));
  });
}

/* The plate of the library as it was before anything was cut, in the coordinates of inst, when a side of loop that no
   record covers (cut) is not one of its edges, as beside the tongue of a spring; else null. Those sides become cut
   sides: the plate is still there when it goes into the jig. Changes cut.
   Returns {plate, loop: with its corners, which growPlate() rounds, back on the edges of the plate}. */
function uncutPlate(inst,loop,cut){
  if(cut.every(Boolean))return null;
  const at=placeOnSource(inst);if(!at)return null;
  const plate=at.src.outline.map(p=>[p[0]-at.d[0],p[1]-at.d[1]]),turned=polyArea(plate)<0?plate.reverse():plate,near=(a,b,k)=>polyEdgeDist(a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,plate)<BUILD.same;let found=false;
  loop.forEach((a,i)=>{const b=loop[(i+1)%loop.length];if(!cut[i]&&!(near(a,b,0.3)&&near(a,b,0.7)))cut[i]=found=true;});
  if(!found)return null;
  const on=loop.map(p=>{
    for(let k=0;k<plate.length;k++){
      const a=plate[k],b=plate[(k+1)%plate.length],dx=b[0]-a[0],dy=b[1]-a[1],f=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy),q=[a[0]+dx*f,a[1]+dy*f];
      if(f>=0&&f<=1&&Math.hypot(q[0]-p[0],q[1]-p[1])<=2e-5)return q;
    }
    return p;
  });
  return{plate:turned,loop:on};
}

const holdDir=(a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy);return[dx/L,dy/L];};
const holdOut=u=>[u[1],-u[0]]; // right of the direction: the outside of a counter-clockwise loop
/* The band within d outside the given sides of a counter-clockwise loop, as convex pieces whose union
   it is: a rectangle on each side and a round fan at each corner where the outline turns left (where
   it turns right the rectangles overlap). closed: the sides go all the way round; otherwise the band
   also reaches on by ext past both ends, to be cut back flush with the cut there. Each piece is
   {pts, at}: at is the side or corner it belongs to, as a segment. lap: how far the rectangles reach into the
   loop, where rounded corners would leave a gap of a few nm between the band and the plate. */
function bandPieces(loop,sides,d,closed,ext=0,lap=0){
  const out=[],n=loop.length,off=(p,v,k)=>[p[0]+v[0]*k,p[1]+v[1]*k];
  sides.forEach((i,k)=>{
    const a=loop[i],b=loop[(i+1)%n],u=holdDir(a,b),m=holdOut(u);
    out.push({pts:[off(a,m,d),off(b,m,d),...lap?[off(b,m,-lap),off(a,m,-lap)]:[b,a]],at:[a,b]});
    if(closed)return;
    if(k===0)out.push({pts:[off(a,u,-ext),a,off(a,m,d),off(off(a,u,-ext),m,d)],at:[a,a]});
    if(k===sides.length-1)out.push({pts:[b,off(b,u,ext),off(off(b,u,ext),m,d),off(b,m,d)],at:[b,b]});
  });
  (closed?sides:sides.slice(1)).forEach(i=>{
    const p=loop[i],u1=holdDir(loop[(i-1+n)%n],p),u2=holdDir(p,loop[(i+1)%n]);
    if(u1[0]*u2[1]-u1[1]*u2[0]<=1e-12)return;
    const m1=holdOut(u1),m2=holdOut(u2),a0=Math.atan2(m1[1],m1[0]);
    let a1=Math.atan2(m2[1],m2[0]);while(a1<a0)a1+=2*Math.PI;
    // the arc drawn from outside: its ends on the circle, the points between on tangents, so the
    // band holds the whole circle and stays at least d from the corner
    const steps=Math.max(1,Math.ceil((a1-a0)/HOLD_ARC)),w=(a1-a0)/steps,R=d/Math.cos(w/2);
    const at=(ang,r)=>[p[0]+Math.cos(ang)*r,p[1]+Math.sin(ang)*r];
    const fan=[p,at(a0,d)];
    for(let k=1;k<=steps;k++)fan.push(at(a0+(k-0.5)*w,R));
    fan.push(at(a1,d));
    out.push({pts:fan,at:[p,p]});
  });
  return out;
}
// The part of convex polygon P left of the line through a and b, the line included.
function clipLeft(P,a,b){
  const u=holdDir(a,b),side=p=>u[0]*(p[1]-a[1])-u[1]*(p[0]-a[0]),out=[];
  P.forEach((p,i)=>{
    const q=P[(i+1)%P.length],sp=side(p),sq=side(q);
    if(sp>=-1e-9)out.push(p);
    if(sp>1e-9&&sq<-1e-9||sp<-1e-9&&sq>1e-9){const f=sp/(sp-sq);out.push([p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f]);}
  });
  return out;
}
/* Runs of the plate's own sides between cut sides: {sides, closed, ends}. ends: at each end the
   corner and the cut side there (from a to b, the way the loop runs). */
function ownRuns(loop,cut){
  const n=loop.length;
  if(cut.every(c=>!c))return[{sides:loop.map((_,i)=>i),closed:true,ends:[]}];
  const start=cut.findIndex((c,i)=>c&&!cut[(i+1)%n]),runs=[];
  if(start<0)return runs; // every side is cut
  for(let k=1;k<=n;k++){
    const i=(start+k)%n,prev=(i-1+n)%n,next=(i+1)%n;
    if(cut[i])continue;
    if(cut[prev])runs.push({sides:[],closed:false,ends:[{corner:loop[i],a:loop[prev],b:loop[i]}]});
    const run=runs[runs.length-1];
    run.sides.push(i);
    if(cut[next])run.ends.push({corner:loop[next],a:loop[next],b:loop[(next+1)%n]});
  }
  return runs;
}
/* For every path of the recorded cuts that runs along a side of the loop: {far, keep}. far: the path
   with its ends extended by 1000 mm, as cutSides() reads it. keep: the side of the path (its ends
   extended to a box round everything) that holds the jig, or null when the extended path crosses
   itself and has no clear sides. two: the jig also lies on the other side of the path (a reverse keep);
   group: shared by the two-sided paths whose cut sides meet at a reflex corner of the jig, as the lines
   of one reverse keep do (sides of different cuts meet at convex corners). Walls may stand on any of
   the kept sides of a group; when the jig is not within their union the group has no clear side
   either. Walls never reach past a cut: the carbon beyond it is still there when the plate goes into
   the jig. An outline loop (kind 'loop') is closed and has no ends: keep is the loop itself and loop
   is 1 when the jig lies inside it, -1 outside; null when the jig lies on both sides. */
function cutKeeps(loop,cut,cuts){
  const n=loop.length;
  // far: the path with its ends reaching on as far as cutSides() looks; path: just past its ends
  const far=(cuts||[]).flatMap(line=>cutPaths(line,1000)),paths=(cuts||[]).flatMap(line=>cutPaths(line,1));
  const from=(cuts||[]).flatMap(line=>cutPaths(line,1).map(()=>line));
  const bb=bboxOf(loop.concat(...paths)),box=[[bb.x0-50,bb.y0-50],[bb.x1+50,bb.y0-50],[bb.x1+50,bb.y1+50],[bb.x0-50,bb.y1+50]];
  const keeps=paths.map((path,m)=>{
    const sides=loop.map((a,k)=>k).filter(k=>cut[k]&&pathDist([(loop[k][0]+loop[(k+1)%n][0])/2,(loop[k][1]+loop[(k+1)%n][1])/2],far[m])<0.02);
    if(!sides.length)return null; // this path makes no side of the jig
    if(from[m].kind==='loop'){
      const ring=path.slice(0,-1),sign=from[m].removeSign>0?1:-1;
      const kept=loop.every(p=>polyEdgeDist(p[0],p[1],ring)<=0.01||pointInPoly(p[0],p[1],ring)===(sign>0));
      return{far:far[m],keep:kept?ring:null,loop:sign,sides};
    }
    const left=auxSideRegion(path,1,box);
    if(!left)return{far:far[m],keep:null,sides};
    // a point just inside the jig from its longest side on the path tells which side of the path is
    // kept (a side of a few µm, where the path meets another cut, may lie on the other path's line)
    const len=k=>Math.hypot(loop[(k+1)%n][0]-loop[k][0],loop[(k+1)%n][1]-loop[k][1]),s0=sides.reduce((m,k)=>len(k)>len(m)?k:m,sides[0]);
    const a=loop[s0],b=loop[(s0+1)%n],u=holdDir(a,b),q=[(a[0]+b[0])/2-u[1]*1e-3,(a[1]+b[1])/2+u[0]*1e-3];
    const keep=pointInPoly(q[0],q[1],left)?left:auxSideRegion(path,-1,box);
    const two=loop.some(p=>!pointInPoly(p[0],p[1],keep)&&polyEdgeDist(p[0],p[1],keep)>0.01);
    return{far:far[m],keep,two,sides};
  }).filter(Boolean);
  const twos=keeps.filter(k=>k.keep&&k.two),root=twos.map((_,i)=>i),find=i=>root[i]===i?i:(root[i]=find(root[i]));
  loop.forEach((p,k)=>{ // the corner between cut sides k-1 and k, where the loop turns right
    const prev=(k-1+n)%n,u1=holdDir(loop[prev],p),u2=holdDir(p,loop[(k+1)%n]);
    if(!cut[prev]||!cut[k]||u1[0]*u2[1]-u1[1]*u2[0]>=-1e-9)return;
    twos.forEach((A,i)=>{if(A.sides.includes(prev))twos.forEach((B,j)=>{if(B.sides.includes(k))root[find(i)]=find(j);});});
  });
  twos.forEach((k,i)=>{k.group=find(i);});
  const inside=(p,k)=>pointInPoly(p[0],p[1],k.keep)||polyEdgeDist(p[0],p[1],k.keep)<=0.01;
  const holds=set=>loop.every(p=>set.some(k=>inside(p,k)));
  // groups that do not hold the jig alone may together (the lines of one reverse keep whose corner
  // lies just off the plate meet at no corner of the jig): then they are one group
  const failing=[...new Set(twos.map(k=>k.group))].filter(g=>!holds(twos.filter(k=>k.group===g)));
  if(failing.length>1){
    const set=twos.filter(k=>failing.includes(k.group));
    if(holds(set)){set.forEach(k=>{k.group=failing[0];});failing.length=0;}
  }
  failing.forEach(g=>twos.filter(k=>k.group===g).forEach(k=>{k.keep=null;}));
  return keeps;
}
/* The band of reach d along a run, within the kept side of every cut (for cuts with the jig on both
   sides: within any kept side of their group). A cut without clear sides only cuts back the pieces
   near the run's ends that meet it, along the line of the cut side there. */
function wallPieces(loop,run,d,keeps,lap=0){
  const ext=4*d,on=e=>keeps.find(k=>pathDist([(e.a[0]+e.b[0])/2,(e.a[1]+e.b[1])/2],k.far)<0.02);
  const ends=run.ends.filter(e=>{const k=on(e);return!k||!k.keep;});
  const groups=[...new Set(keeps.filter(k=>k.keep&&k.two).map(k=>k.group))];
  return bandPieces(loop,run.sides,d,run.closed,ext,lap).flatMap(pc=>{
    const P=ends.reduce((P,e)=>P.length>=3&&pointSegDist(e.corner[0],e.corner[1],pc.at[0],pc.at[1])<=ext+d?clipLeft(P,e.a,e.b):P,pc.pts);
    if(P.length<3||Math.abs(polyArea(P))<=1e-9)return[];
    const one=keeps.reduce((list,k)=>k.keep&&!k.two?list.flatMap(Q=>k.loop<0?loopOutside(Q,k.keep):polygonIntersectionLoops(Q,k.keep).filter(l=>polyArea(l)>0)):list,[P]);
    return groups.reduce((list,g)=>{
      const sides=keeps.filter(k=>k.keep&&k.two&&k.group===g).map(k=>k.keep);
      return list.flatMap(Q=>regionLoops([Q,...sides],f=>f[0]&&f.slice(1).some(Boolean)).map(l=>{
        if(polyArea(l)<=0)throw new Error('a wall piece clipped to the kept sides of a cut has an island');
        return l;
      }));
    },one);
  });
}
// The part of wall piece Q outside the outline loop ring, for a jig kept outside it.
function loopOutside(Q,ring){
  return polygonDifferenceLoops(Q,[ring]).map(l=>{
    if(polyArea(l)<=0)throw new Error('a wall piece outside an outline loop has an island');
    return l;
  });
}
// Hexagon around (x,y), flat across 2·apothem = flat, two of its sides parallel to the x axis.
function nutHexagon(x,y,flat){
  const R=flat/Math.sqrt(3),pts=[];
  for(let k=0;k<6;k++){const a=k*Math.PI/3;pts.push([x+R*Math.cos(a),y+R*Math.sin(a)]);}
  return pts;
}
export const isM2=h=>Math.abs(2*h[2]-JIG_HOLD.m2)<=JIG_HOLD.m2Tol;
// Loops fit to stack: corners 5e-4 apart merged, spike tips gone, split where a corner repeats, none under 1e-6 mm².
export function holdLoops(loops){
  const tol=5e-4,near=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<=tol;
  const tidy=l=>{
    const pts=cleanPoly(l);let again=true;
    while(again&&pts.length>=3){
      again=false;
      for(let i=0;i<pts.length&&pts.length>=3;i++){
        const a=pts[(i-1+pts.length)%pts.length],p=pts[i],b=pts[(i+1)%pts.length];
        if(near(p,b)){pts.splice(p[0]<b[0]||p[0]===b[0]&&p[1]<b[1]?(i+1)%pts.length:i,1);again=true;break;}
        if((p[0]-a[0])*(b[0]-p[0])+(p[1]-a[1])*(b[1]-p[1])<0&&Math.min(pointSegDist(b[0],b[1],a,p),pointSegDist(a[0],a[1],p,b))<=tol){pts.splice(i,1);again=true;break;}
      }
    }
    return pts;
  };
  const parts=l=>{
    const pts=tidy(l),cells=new Map();
    for(let j=0;j<pts.length;j++){
      const p=pts[j],cx=Math.floor(p[0]/tol),cy=Math.floor(p[1]/tol);
      for(let x=cx-1;x<=cx+1;x++)for(let y=cy-1;y<=cy+1;y++)for(const i of cells.get(x+','+y)||[])
        if(near(pts[i],p))return[...parts(pts.slice(i,j)),...parts(pts.slice(j).concat(pts.slice(0,i)))];
      const k=cx+','+cy;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(j);
    }
    return[pts];
  };
  return loops.flatMap(parts).filter(l=>l.length>=3&&Math.abs(polyArea(l))>=1e-6);
}

/* The jig as layers from the bottom up, in plate coordinates (not flipped).
   inst: {srcId, outline, holes, slots, cuts, thick, drilled}: thick is the carbon plate, so the height of the
   walls; drilled the holes the drill tool made (see drilledHoles()), which become drill guides.
   base: thickness of the jig under the plate; gap: between the plate and its walls.
   Returns {layers:[{z0,z1,loops}], nuts:[[x,y]], skipped:[{hole,why}], guides:[hole]}. loops have the
   region on their left (outer boundaries counter-clockwise, islands clockwise); nuts are the centres of
   the nut traps; why is 'thin' (base under nutBase), 'edge' (too near an edge, a hole or an opening)
   or 'nut' (too near another nut trap). A drill guide is guide wider than its hole where that keeps
   clear of the cut sides, openings and other holes, and gets no nut trap. */
export function holdLayers(inst,base,gap){
  let loop=simplifyCollinear(cleanPoly(inst.outline));
  if(polyArea(loop)<0)loop=loop.slice().reverse();
  const cut=cutSides(loop,inst.cuts),uncut=uncutPlate(inst,loop,cut),reach=gap+JIG_HOLD.wall;
  const openings=(inst.slots||[]).map(s=>simplifyCollinear(cleanPoly(s))).filter(s=>s.length>=3);
  const holes=cutHoles(inst.holes,inst.slots).filter(h=>pointInPoly(h[0],h[1],loop));
  const drilled=drilledHoles(inst.holes,inst.slots,inst.drilled),guides=holes.map(h=>drilled.some(d=>Math.abs(d[0]-h[0])<=1e-6&&Math.abs(d[1]-h[1])<=1e-6&&Math.abs(d[2]-h[2])<=1e-6));
  // an M2 hole opens up to the bolt size, a drilled hole to its guide, where that keeps clear of the
  // cut sides, openings and other holes
  const boltR=JIG_HOLD.bolt/2;
  const opens=(h,r)=>loop.every((a,i)=>!cut[i]||pointSegDist(h[0],h[1],a,loop[(i+1)%loop.length])>r+0.05)
    &&openings.every(s=>!pointInPoly(h[0],h[1],s)&&polyEdgeDist(h[0],h[1],s)>r+0.05)
    &&holes.every((o,j)=>o===h||Math.hypot(o[0]-h[0],o[1]-h[1])>r+(guides[j]?o[2]+JIG_HOLD.guide/2:isM2(o)?boltR:o[2])+0.05);
  const bolts=holes.map((h,k)=>isM2(h)&&!guides[k]&&opens(h,boltR));
  const wide=holes.map((h,k)=>guides[k]&&opens(h,h[2]+JIG_HOLD.guide/2));
  // a wall corner within 0.1 µm of a cut side's line, not past the wall's reach from it, lies on that line
  // (regionLoops puts points off by a fraction of a µm at shallow angles), so the layers meet flush there
  const flush=q=>{
    // the corners of a plate with tongues are rounded, so a wall can end a few nm beside one and miss the plate
    if(uncut){const c=loop.find(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<=1e-4);if(c)return c;}
    for(let i=0;i<loop.length;i++){
      const a=loop[i],b=loop[(i+1)%loop.length];if(!cut[i]||pointSegDist(q[0],q[1],a,b)>reach+1e-3)continue;
      const u=holdDir(a,b),f=(q[0]-a[0])*u[0]+(q[1]-a[1])*u[1],o=[a[0]+u[0]*f,a[1]+u[1]*f];
      if(Math.hypot(q[0]-o[0],q[1]-o[1])<=1e-4)return o;
    }
    return q;
  };
  const bandAt=(more=0,lap=0)=>{const keeps=cutKeeps(loop,cut,inst.cuts);return ownRuns(loop,cut).flatMap(r=>wallPieces(loop,r,reach+more,keeps,lap)).map(Q=>Q.map(flush));};
  let band=bandAt();
  if(uncut){
    // points a few nm apart, which tongues bring about, can lose a boundary of the union: the area tells, and other
    // corners or walls a few µm thicker move them apart
    const forms=[loop,uncut.loop,loop.map(p=>p.map(v=>Math.round(v*1e3)/1e3))],area=rule=>regionLoops([loop,...band],rule).reduce((n,l)=>n+polyArea(l),0);
    const whole=()=>Math.abs(area(f=>f.some(Boolean))-area(f=>!f[0]&&f.some(Boolean))-polyArea(loop))<0.01;
    for(const more of [0,0.003,0.013])if(forms.some(l=>{loop=l;band=bandAt(more,0.002+more/2);return whole();}))break;
  }
  const list=[loop,...band],o0=list.length;
  list.push(...openings,...holes.map((h,k)=>circlePoly(h[0],h[1],bolts[k]?boltR:wide[k]?h[2]+JIG_HOLD.guide/2:h[2])));
  const o1=list.length;
  const inBand=f=>f.slice(1,o0).some(Boolean);
  const solid=f=>(f[0]||inBand(f))&&!f.slice(o0,o1).some(Boolean);
  const baseLoops=holdLoops(regionLoops(list,solid));
  // the walls: the band without the plate and the gap around it; slivers under 0.5 mm² go
  const clear=gap>0?bandPieces(loop,loop.map((_,i)=>i),gap,true).map(pc=>pc.pts):[];
  if(uncut)clear.push(uncut.plate,...gap>0?bandPieces(uncut.plate,uncut.plate.map((_,i)=>i),gap,true).map(pc=>pc.pts):[]);
  const wallLoops=band.length?holdLoops(regionLoops([...list,...clear],f=>inBand(f)&&!f[0]&&!f.slice(o1).some(Boolean)))
    .filter(l=>polyArea(l)<0||polyArea(l)>=0.5):[];
  const skipped=[],nuts=[],hexes=[];
  holes.forEach((h,k)=>{
    if(!isM2(h)||guides[k])return; // a drill guide is drilled through, not bolted
    if(base<JIG_HOLD.nutBase-1e-9){skipped.push({hole:h,why:'thin'});return;}
    const hex=nutHexagon(h[0],h[1],JIG_HOLD.nutFlat);
    const own=l=>polyArea(l)<0&&pointInPoly(h[0],h[1],l)&&l.every(p=>Math.hypot(p[0]-h[0],p[1]-h[1])<=boltR+0.01); // the hole itself
    const fits=bolts[k]&&hex.every(p=>baseLoops.some(l=>polyArea(l)>0&&pointInPoly(p[0],p[1],l)))
      &&baseLoops.every(l=>own(l)||polyMinDist(hex,l)>=JIG_HOLD.nutWall);
    if(!fits){skipped.push({hole:h,why:'edge'});return;}
    if(hexes.some(o=>polyMinDist(hex,o)<JIG_HOLD.nutWall)){skipped.push({hole:h,why:'nut'});return;}
    hexes.push(hex);nuts.push([h[0],h[1]]);
  });
  const layers=[];
  if(hexes.length){
    layers.push({z0:0,z1:JIG_HOLD.nutDepth,loops:holdLoops(regionLoops([...list,...hexes],f=>solid(f)&&!f.slice(o1).some(Boolean)))});
    layers.push({z0:JIG_HOLD.nutDepth,z1:base,loops:baseLoops});
  }else layers.push({z0:0,z1:base,loops:baseLoops});
  if(wallLoops.length)layers.push({z0:base,z1:base+inst.thick,loops:wallLoops});
  return{layers,nuts,skipped,guides:holes.filter((h,k)=>guides[k])};
}

/* ---------- layers to one closed mesh ---------- */
// Inside the region of loops: inside an odd number of them.
const holdInside=flags=>flags.filter(Boolean).length%2===1;
// Every corner point of the loops, in 1 mm cells, to find the ones lying on an edge.
function pointGrid(loopSets){
  const grid=new Map();
  loopSets.forEach(loops=>loops.forEach(l=>l.forEach(p=>{
    const k=Math.floor(p[0])+','+Math.floor(p[1]);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p);
  })));
  return grid;
}
// The points of the grid on segment a-b strictly between its ends, as [f, point]: f of the way from a.
function pointsOn(grid,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy,L=Math.sqrt(L2),out=[],seen=new Set();
  for(let x=Math.floor(Math.min(a[0],b[0]))-1;x<=Math.floor(Math.max(a[0],b[0]))+1;x++)
    for(let y=Math.floor(Math.min(a[1],b[1]))-1;y<=Math.floor(Math.max(a[1],b[1]))+1;y++)(grid.get(x+','+y)||[]).forEach(p=>{
      const f=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L2;
      if(f*L<=1e-5||(1-f)*L<=1e-5||pointSegDist(p[0],p[1],a,b)>1e-5)return;
      const k=Math.round(p[0]*1e5)+','+Math.round(p[1]*1e5);
      if(!seen.has(k)){seen.add(k);out.push([f,p]);}
    });
  return out.sort((u,v)=>u[0]-v[0]);
}
/* Triangles covering the region of loops at height z, facing up or down. Where points of the grid lie
   on a side of a triangle that is a side of the loops, the triangle becomes a fan from its middle
   through them, so that faces meeting there share edges. */
function capTriangles(loops,z,up,grid){
  const outers=loops.filter(l=>polyArea(l)>0),owner=new Map(),tris=[],key=p=>p[0]+','+p[1],sides=new Set();
  loops.forEach(l=>l.forEach((a,i)=>{const b=l[(i+1)%l.length];sides.add(key(a)+' '+key(b));sides.add(key(b)+' '+key(a));}));
  loops.filter(l=>polyArea(l)<0).forEach(h=>{
    let best=null;
    outers.forEach(o=>{if(pointInPoly(h[0][0],h[0][1],o)&&(!best||polyArea(o)<polyArea(best)))best=o;});
    if(best){if(!owner.has(best))owner.set(best,[]);owner.get(best).push(h);}
  });
  outers.forEach(o=>{
    const holes=owner.get(o)||[],pts=[o,...holes].flat(),v2=l=>l.map(([x,y])=>new THREE.Vector2(x,y));
    THREE.ShapeUtils.triangulateShape(v2(o),holes.map(v2)).forEach(([i,j,k])=>{
      const a=pts[i],b=pts[j],c=pts[k],ccw=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0,tri=ccw===up?[a,b,c]:[a,c,b];
      const ring=[],seen=new Set();
      tri.forEach((p,e)=>{
        const q=tri[(e+1)%3],add=x=>{if(!seen.has(key(x))){seen.add(key(x));ring.push(x);}};
        add(p);
        if(sides.has(key(p)+' '+key(q)))pointsOn(grid,p,q).forEach(x=>add(x[1]));
      });
      if(ring.length===3){tris.push(tri);return;}
      const m=[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3];
      ring.forEach((p,n)=>tris.push([p,ring[(n+1)%ring.length],m]));
    });
  });
  return tris.map(tri=>tri.map(p=>[p[0],p[1],z]));
}
/* One closed mesh of the layers (each sits on the one below): the side walls of every layer, and at
   each level the part of the layer below that the one above leaves bare (facing up) and the part of
   the layer above with nothing under it (facing down). Uses THREE.ShapeUtils. */
export function stackTriangles(layers){
  const n=layers.length,levels=[layers[0].z0,...layers.map(l=>l.z1)],caps=[],grids=[],tris=[];
  for(let k=0;k<=n;k++){
    const below=k?layers[k-1].loops:[],above=k<n?layers[k].loops:[],list=[...below,...above],nb=below.length;
    const up=k===n?below:k?regionLoops(list,f=>holdInside(f.slice(0,nb))&&!holdInside(f.slice(nb))):[];
    const down=!k?above:k<n?regionLoops(list,f=>holdInside(f.slice(nb))&&!holdInside(f.slice(0,nb))):[];
    caps.push({up,down});grids.push(pointGrid([below,above,up,down]));
  }
  caps.forEach((c,k)=>tris.push(...capTriangles(c.up,levels[k],true,grids[k]),...capTriangles(c.down,levels[k],false,grids[k])));
  layers.forEach((layer,i)=>layer.loops.forEach(loop=>loop.forEach((a,j)=>{
    const b=loop[(j+1)%loop.length];
    const row=(grid,z)=>[[0,a],...pointsOn(grid,a,b),[1,b]].map(([f,p])=>[f,[p[0],p[1],z]]);
    const B=row(grids[i],levels[i]),T=row(grids[i+1],levels[i+1]);
    let p=0,q=0;
    while(p<B.length-1||q<T.length-1){
      if(q===T.length-1||(p<B.length-1&&B[p+1][0]<=T[q+1][0])){tris.push([B[p][1],B[p+1][1],T[q][1]]);p++;}
      else{tris.push([B[p][1],T[q+1][1],T[q][1]]);q++;}
    }
  })));
  // loops from separate polygon operations put their points up to a few tenths of a µm apart along
  // near-collinear cut edges, so the faces are stitched where they miss each other by up to 1 µm
  return stitchTriangles(tris,1e-3);
}

/* The jig with its holding structure: holdLayers() and tris, in plate coordinates (not flipped,
   zero-area ones not yet removed). The last results are kept, failures too (thrown again): the 3D
   view and the export dialog ask again for the same jig. tris is null until asked for with mesh (it
   needs Three.js). */
const holdCache=new Map();
export function holdPlan(inst,base,gap,mesh=false){
  const key=JSON.stringify([inst.srcId,inst.outline,inst.holes,inst.slots,inst.cuts||[],inst.drilled||[],inst.thick,base,gap]);
  let plan=holdCache.get(key);
  if(!plan){
    try{plan={...holdLayers(inst,base,gap),tris:null};}catch(err){plan={error:err};}
    holdCache.set(key,plan);
    if(holdCache.size>48)holdCache.delete(holdCache.keys().next().value);
  }
  if(mesh&&!plan.error&&!plan.tris)try{plan.tris=stackTriangles(plan.layers);}catch(err){plan.error=err;}
  if(plan.error)throw plan.error;
  return plan;
}

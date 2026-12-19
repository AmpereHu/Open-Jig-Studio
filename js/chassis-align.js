// Open Jig Studio — lining up a plate with the chassis: positions where its holes meet chassis holes,
// a fit through two chosen pairs of holes, and the chassis holes the plate has no hole for.
// Touches no page, so node can load it.
import { D2R, invXform, normDeg, pointInPoly } from './state.js';

/* tol: mm a plate hole may be from a chassis hole and still match it; minDist: mm between the two
   plate holes that suggest a position; max: candidates kept; minMatch: holes a candidate must match;
   seeds: positions tried at most for each side of the plate (bounds the work on a dense chassis). */
export const CHASSIS_ALIGN={tol:0.3,minDist:5,max:8,minMatch:2,seeds:4000};

/* A pose is {x, y, rot, flip}, the fields of a plate: a plate point p lands at (x, y) + R(rot)·p, its x
   negated first when flip is set (as xform() in state.js). */
function alignPlace(pose,p){
  const x=pose.flip?-p[0]:p[0],c=Math.cos(pose.rot*D2R),s=Math.sin(pose.rot*D2R);
  return[pose.x+x*c-p[1]*s,pose.y+x*s+p[1]*c];
}
// The rotation and shift that take points qs (plate points, already flipped) onto cs in the least squares.
function rigidFit(qs,cs,flip){
  const n=qs.length,mean=list=>[list.reduce((s,p)=>s+p[0],0)/n,list.reduce((s,p)=>s+p[1],0)/n];
  const qm=mean(qs),cm=mean(cs);let dot=0,cross=0;
  qs.forEach((q,i)=>{
    const a=[q[0]-qm[0],q[1]-qm[1]],b=[cs[i][0]-cm[0],cs[i][1]-cm[1]];
    dot+=a[0]*b[0]+a[1]*b[1];cross+=a[0]*b[1]-a[1]*b[0];
  });
  const th=Math.atan2(cross,dot),c=Math.cos(th),s=Math.sin(th);
  return{x:cm[0]-(c*qm[0]-s*qm[1]),y:cm[1]-(s*qm[0]+c*qm[1]),rot:th/D2R,flip};
}
// The pose as stored on a plate: angle 0–360 without noise, position to 0.001 mm.
const alignRound=pose=>({x:Math.round(pose.x*1000)/1000,y:Math.round(pose.y*1000)/1000,rot:normDeg(pose.rot),flip:pose.flip});
// Chassis holes in cells of 1 mm, to find the ones near a point (a cell is a number: x · 2^16 + y).
const alignCell=(x,y)=>(x+32768)*65536+y+32768;
function anchorGrid(anchors){
  const grid=new Map();
  anchors.forEach((a,i)=>{const k=alignCell(Math.floor(a[0]),Math.floor(a[1]));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);});
  return grid;
}
/* The plate holes that meet a chassis hole within tol at pose: [{hole, anchor, err}], hole and anchor
   being indices, nearest pairs first. A chassis hole meets one plate hole at most. */
export function matchHoles(holes,anchors,pose,grid=anchorGrid(anchors)){
  const tol=CHASSIS_ALIGN.tol,near=[];
  holes.forEach((h,i)=>{
    const w=alignPlace(pose,h),cx=Math.floor(w[0]),cy=Math.floor(w[1]);
    for(let x=cx-1;x<=cx+1;x++)for(let y=cy-1;y<=cy+1;y++)(grid.get(alignCell(x,y))||[]).forEach(j=>{
      const err=Math.hypot(anchors[j][0]-w[0],anchors[j][1]-w[1]);
      if(err<=tol)near.push({hole:i,anchor:j,err});
    });
  });
  near.sort((a,b)=>a.err-b.err);
  const usedH=new Set(),usedA=new Set(),pairs=[];
  near.forEach(q=>{if(usedH.has(q.hole)||usedA.has(q.anchor))return;usedH.add(q.hole);usedA.add(q.anchor);pairs.push(q);});
  return pairs;
}
// A pose with the holes it matches and their mean and largest error.
function alignResult(pose,pairs){
  return{...pose,pairs,mean:pairs.reduce((s,q)=>s+q.err,0)/(pairs.length||1),max:pairs.reduce((m,q)=>Math.max(m,q.err),0)};
}
/* Positions of a plate where at least minMatch of its holes meet chassis holes, best first (more holes,
   then the smaller mean error), at most max of them. holes: the plate's holes [x, y, …] in plate
   coordinates; anchors: chassis holes [x, y] in the world; canFlip: try the plate turned over too.
   Every pair of plate holes at least minDist apart, the farthest apart first, is matched with each pair
   of chassis holes as far apart (within tol), both ways round; the holes matched then are fitted in the
   least squares, and matched again, until no more join. At most seeds positions are tried for each side,
   and one that matches fewer holes than the max-th best found so far is dropped before it is fitted. flip: whether the plate is turned over now, kept unless canFlip.
   Returns [{x, y, rot, flip, pairs, mean, max}]. */
export function alignCandidates(holes,anchors,{canFlip=false,flip:now=false}={}){
  const{tol,minDist,max,minMatch,seeds}=CHASSIS_ALIGN;
  if(holes.length<2||anchors.length<2)return[];
  const grid=anchorGrid(anchors),pairsOf=[];
  for(let i=0;i<anchors.length;i++)for(let j=i+1;j<anchors.length;j++)
    pairsOf.push({i,j,d:Math.hypot(anchors[j][0]-anchors[i][0],anchors[j][1]-anchors[i][1])});
  pairsOf.sort((a,b)=>a.d-b.d);
  const firstFrom=d=>{let lo=0,hi=pairsOf.length;while(lo<hi){const mid=(lo+hi)>>1;if(pairsOf[mid].d<d)lo=mid+1;else hi=mid;}return lo;};
  const found=[],seen=new Set();
  for(const flip of canFlip?[false,true]:[!!now]){
    const done=new Set(),qs=holes.map(h=>flip?[-h[0],h[1]]:[h[0],h[1]]),counts=[],plate=[];
    let tried=0;
    for(let a=0;a<holes.length;a++)for(let b=a+1;b<holes.length;b++){
      const D=Math.hypot(qs[b][0]-qs[a][0],qs[b][1]-qs[a][1]);if(D>=minDist)plate.push({a,b,D});
    }
    plate.sort((p,q)=>q.D-p.D||p.a-q.a||p.b-q.b);
    for(const{a,b,D}of plate){
      if(tried>=seeds)break;
      for(let k=firstFrom(D-tol);k<pairsOf.length&&pairsOf[k].d<=D+tol&&tried<=seeds;k++){
        const{i,j}=pairsOf[k];
        for(const[ci,cj]of[[i,j],[j,i]]){
          if(done.has(((a*holes.length+b)*anchors.length+ci)*anchors.length+cj))continue;
          let pose=rigidFit([qs[a],qs[b]],[anchors[ci],anchors[cj]],flip);
          const key=Math.round(pose.x*20)+','+Math.round(pose.y*20)+','+Math.round(normDeg(pose.rot)*20)+','+flip;
          if(seen.has(key))continue;
          seen.add(key);
          if(++tried>seeds)break;
          let pairs=matchHoles(holes,anchors,pose,grid);
          if(pairs.length<minMatch||counts.length>=max&&pairs.length<counts[max-1])continue;
          // two holes alone are already fitted; more are fitted together until no more join
          for(let guard=0;guard<4&&pairs.length>2;guard++){
            const next=alignRound(rigidFit(pairs.map(q=>qs[q.hole]),pairs.map(q=>anchors[q.anchor]),flip)),again=matchHoles(holes,anchors,next,grid);
            if(again.length<pairs.length)break;
            const grew=again.length>pairs.length;pose=next;pairs=again;
            if(!grew&&guard)break;
          }
          // the errors are those at the position as stored (to 0.001 mm), so none is over tol
          pose=alignRound(pose);pairs=matchHoles(holes,anchors,pose,grid);
          if(pairs.length<minMatch)continue;
          found.push(alignResult(pose,pairs));
          counts.push(pairs.length);counts.sort((p,q)=>q-p);
          // every other pair of these holes would only find this position again
          pairs.forEach(q=>pairs.forEach(r=>{if(q.hole<r.hole)done.add(((q.hole*holes.length+r.hole)*anchors.length+q.anchor)*anchors.length+r.anchor);}));
        }
      }
    }
  }
  // a mirror-symmetric plate matches the same holes turned over too: the one not turned over first
  found.sort((p,q)=>q.pairs.length-p.pairs.length||Math.round((p.mean-q.mean)*1e6)||p.flip-q.flip||p.mean-q.mean);
  const out=[],same=(p,q)=>p.flip===q.flip&&Math.hypot(p.x-q.x,p.y-q.y)<=0.1&&Math.abs(((p.rot-q.rot)%360+540)%360-180)<=0.1;
  for(const c of found){if(out.length>=max)break;if(!out.some(o=>same(o,c)))out.push(c);}
  return out;
}
/* The pose that puts two plate holes on two chassis holes as well as they can be, the middles of the
   two pairs together and the two directions in line, so the difference in length is shared by both
   ends. pairs: [{hole: [x, y], anchor: [x, y]}, …] (plate and world). Returns the pose with d, the
   difference of the two lengths, and the error at each pair. */
export function twoHoleFit(pairs,flip=false){
  const qs=pairs.map(q=>flip?[-q.hole[0],q.hole[1]]:[q.hole[0],q.hole[1]]),cs=pairs.map(q=>q.anchor);
  const pose=alignRound(rigidFit(qs,cs,flip)),len=list=>Math.hypot(list[1][0]-list[0][0],list[1][1]-list[0][1]);
  return{...pose,d:Math.abs(len(qs)-len(cs)),errs:pairs.map(q=>{const w=alignPlace(pose,q.hole);return Math.hypot(w[0]-q.anchor[0],w[1]-q.anchor[1]);})};
}
/* Chassis holes (world [x, y]) the plate has no hole for: each with its index, world and plate
   position, its centre inside the outline and not in an opening, and no hole of the plate nor any
   drill hole still to be made (marks: plate [x, y, …]) within tol. */
export function missingChassisHoles(inst,chassisHoles,marks){
  const tol=CHASSIS_ALIGN.tol;
  return chassisHoles.map((w,idx)=>({idx,world:[w[0],w[1]],local:invXform(inst,w).map(v=>Math.round(v*1000)/1000)})).filter(({local:[x,y]})=>
    pointInPoly(x,y,inst.outline)&&!(inst.slots||[]).some(s=>pointInPoly(x,y,s))
    &&!inst.holes.concat(marks).some(h=>Math.hypot(h[0]-x,h[1]-y)<=tol));
}
/* Put plate inst at pose and move the other plates of its object with it: every plate is turned by the
   same angle about the same point and shifted the same way, so their holes stay where they were on
   each other. Only a plate on its own (plates = [inst]) may be turned over. Returns the angle turned. */
export function alignPlates(plates,inst,pose){
  const turn=pose.rot-inst.rot,c=Math.cos(turn*D2R),s=Math.sin(turn*D2R),from=[inst.x,inst.y],tidy=v=>Math.round(v*1e6)/1e6;
  plates.forEach(p=>{
    if(p===inst)return;
    const v=[p.x-from[0],p.y-from[1]];
    p.x=tidy(pose.x+c*v[0]-s*v[1]);p.y=tidy(pose.y+s*v[0]+c*v[1]);p.rot=normDeg(p.rot+turn);
  });
  inst.x=pose.x;inst.y=pose.y;inst.rot=normDeg(pose.rot);
  if(plates.length===1)inst.flip=pose.flip;
  return turn;
}

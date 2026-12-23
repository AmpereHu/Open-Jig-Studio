// Open Jig Studio — lining up a plate with the chassis: positions where its holes meet chassis holes,
// a fit through two chosen pairs of holes, and the chassis holes the plate has no hole for.
// Touches no page, so node can load it.
import { D2R, invXform, normDeg, pointInPoly } from './state.js';

/* tol: mm a plate hole may be from a chassis hole and still match it; minDist: mm between the two
   plate holes that suggest a position; max: candidates kept; minMatch: holes a candidate must match. */
export const CHASSIS_ALIGN={tol:0.3,minDist:5,max:8,minMatch:2};
/* How far alignCandidates() looks past what it must: slack, groups of plate holes to spare; work, plate holes put down
   before it may stop (1e8 is about a second in node; a chassis that is not a lattice needs less than a quarter of it). */
const ALIGN_EFFORT={slack:1,work:1e8};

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
/* Chassis holes for the search, in flat arrays: the cells of anchorGrid() (1 mm, on whole millimetres), head[cell]
   the first chassis hole in a cell and next[i] the one after hole i, in index order; usedA and usedH are scratch flags
   for alignMatch(). null when the holes spread too far for an array. */
function alignIndex(anchors,holeCount){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  anchors.forEach(a=>{x0=Math.min(x0,Math.floor(a[0]));x1=Math.max(x1,Math.floor(a[0]));y0=Math.min(y0,Math.floor(a[1]));y1=Math.max(y1,Math.floor(a[1]));});
  const w=x1-x0+1,h=y1-y0+1;
  if(w*h>4e6)return null;
  const head=new Int32Array(w*h).fill(-1),next=new Int32Array(anchors.length).fill(-1);
  for(let i=anchors.length-1;i>=0;i--){const k=(Math.floor(anchors[i][1])-y0)*w+Math.floor(anchors[i][0])-x0;next[i]=head[k];head[k]=i;}
  return{head,next,x0,y0,w,h,usedA:new Uint8Array(anchors.length),usedH:new Uint8Array(holeCount)};
}
// Calls fn(i, d) for each chassis hole i within r mm of (x, y), d its distance, in the order matchHoles() meets them.
function alignNear(ix,anchors,x,y,r,fn){
  const gx0=Math.max(0,Math.floor(x-r)-ix.x0),gx1=Math.min(ix.w-1,Math.floor(x+r)-ix.x0),gy0=Math.max(0,Math.floor(y-r)-ix.y0),gy1=Math.min(ix.h-1,Math.floor(y+r)-ix.y0);
  for(let gx=gx0;gx<=gx1;gx++)for(let gy=gy0;gy<=gy1;gy++)for(let i=ix.head[gy*ix.w+gx];i>=0;i=ix.next[i]){
    const d=Math.hypot(anchors[i][0]-x,anchors[i][1]-y);
    if(d<=r)fn(i,d);
  }
}
// matchHoles() on alignIndex(): the same pairs in the same order.
function alignMatch(holes,anchors,pose,ix){
  const near=[],c=Math.cos(pose.rot*D2R),s=Math.sin(pose.rot*D2R);
  holes.forEach((h,i)=>{
    const x=pose.flip?-h[0]:h[0];
    alignNear(ix,anchors,pose.x+x*c-h[1]*s,pose.y+x*s+h[1]*c,CHASSIS_ALIGN.tol,(j,err)=>near.push({hole:i,anchor:j,err}));
  });
  // nearest first, as near as each other in the order met (as the stable sort of matchHoles())
  for(let k=1;k<near.length;k++){const q=near[k];let m=k;while(m>0&&near[m-1].err>q.err){near[m]=near[m-1];m--;}near[m]=q;}
  const pairs=[];
  near.forEach(q=>{if(ix.usedH[q.hole]||ix.usedA[q.anchor])return;ix.usedH[q.hole]=ix.usedA[q.anchor]=1;pairs.push(q);});
  pairs.forEach(q=>{ix.usedH[q.hole]=ix.usedA[q.anchor]=0;});
  return pairs;
}
/* A mask of where a chassis hole may be met: the cells (about 0.25 mm) within tol of a chassis hole, a few more than
   needed. bits[cy * w + cx] is 0 only where no chassis hole is within tol; k: cells per mm. */
function anchorMask(anchors,tol){
  const r=tol+0.01;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  anchors.forEach(a=>{x0=Math.min(x0,a[0]);x1=Math.max(x1,a[0]);y0=Math.min(y0,a[1]);y1=Math.max(y1,a[1]);});
  x0-=r;y0-=r;x1+=r;y1+=r;
  const cs=Math.max(0.25,Math.sqrt((x1-x0)*(y1-y0)/4e6)),w=Math.floor((x1-x0)/cs)+1,h=Math.floor((y1-y0)/cs)+1,bits=new Uint8Array(w*h);
  anchors.forEach(a=>{
    for(let cx=Math.floor((a[0]-r-x0)/cs);cx<=Math.floor((a[0]+r-x0)/cs);cx++)for(let cy=Math.floor((a[1]-r-y0)/cs);cy<=Math.floor((a[1]+r-y0)/cs);cy++)bits[cy*w+cx]=1;
  });
  return{bits,x0,y0,k:1/cs,w,h};
}
/* The order in which the pairs of plate holes are tried. The holes are put in groups, any two of a group at least
   minDist apart; trying the pairs within the groups finds every position matching more holes than there are groups
   (two of its holes share a group). From one hole a group, each step merges the two groups that add the fewest pairs
   (then those whose pairs are the longest), one group fewer each step. Returns the steps, each a list of pairs [a, b]
   (a < b, the longest first); the pairs no group takes come last, as one step with rest set. gap: the distances, H × H. */
function alignSteps(H,gap){
  const{minDist}=CHASSIS_ALIGN,member=[],apart=[],alive=[],taken=new Uint8Array(H*H),steps=[];
  const longest=(p,q)=>gap[q[0]*H+q[1]]-gap[p[0]*H+p[1]]||p[0]-q[0]||p[1]-q[1];
  // apart[g][k]: the least distance between a hole of group g and one of group k
  for(let i=0;i<H;i++){member.push([i]);apart.push(gap.slice(i*H,i*H+H));alive.push(i);}
  for(;;){
    let A=-1,B=-1;
    for(let x=0;x<alive.length;x++)for(let y=x+1;y<alive.length;y++){
      const g=alive[x],k=alive[y];if(apart[g][k]<minDist)continue;
      const cost=member[g].length*member[k].length,was=A<0?Infinity:member[A].length*member[B].length;
      if(cost<was||cost===was&&apart[g][k]>apart[A][B]){A=g;B=k;}
    }
    if(A<0)break;
    const pairs=[];
    member[A].forEach(a=>member[B].forEach(b=>{pairs.push(a<b?[a,b]:[b,a]);taken[a*H+b]=taken[b*H+a]=1;}));
    steps.push(pairs.sort(longest));
    member[A].push(...member[B]);alive.splice(alive.indexOf(B),1);
    alive.forEach(g=>{apart[A][g]=apart[g][A]=Math.min(apart[A][g],apart[B][g]);});
  }
  const rest=[];
  for(let a=0;a<H;a++)for(let b=a+1;b<H;b++)if(!taken[a*H+b]&&gap[a*H+b]>=minDist)rest.push([a,b]);
  if(rest.length){rest.sort(longest);rest.rest=true;steps.push(rest);}
  return steps;
}
// Two poses closer than 0.1 mm and 0.1° (one list entry for both)
const samePose=(p,q)=>p.flip===q.flip&&Math.hypot(p.x-q.x,p.y-q.y)<=0.1&&Math.abs(((p.rot-q.rot)%360+540)%360-180)<=0.1;
// The order of the list: more holes first, then the smaller mean error, then not turned over.
const alignOrder=(p,q)=>q.pairs.length-p.pairs.length||Math.round((p.mean-q.mean)*1e6)||p.flip-q.flip||p.mean-q.mean;
// A pose with the holes it matches and their mean and largest error.
function alignResult(pose,pairs){
  return{...pose,pairs,mean:pairs.reduce((s,q)=>s+q.err,0)/(pairs.length||1),max:pairs.reduce((m,q)=>Math.max(m,q.err),0)};
}
/* Positions of a plate where at least minMatch of its holes meet chassis holes, best first (more holes,
   then the smaller mean error), at most max of them. holes: the plate's holes [x, y, …] in plate
   coordinates; anchors: chassis holes [x, y] in the world; canFlip: try the plate turned over too;
   flip: whether the plate is turned over now, kept unless canFlip. Returns [{x, y, rot, flip, pairs, mean, max}].
   Each pair of plate holes at least minDist apart, put on each pair of chassis holes as far apart (within tol) both
   ways round, gives a position; the holes matched there are fitted in the least squares and matched again until no
   more join. The pairs of plate holes are taken in the order of alignSteps(). The positions of one pair are first
   scored on a mask of the chassis holes (the other plate holes each puts on it) and fitted best first: one scoring too
   few to match as many holes as the max-th best found so far is not fitted, and no two fits start from the same holes.
   The search ends once the max-th best matches more holes than there are groups left (with ALIGN_EFFORT.slack to
   spare; any position not tried matches fewer) and its work is over ALIGN_EFFORT.work; then the pairs the mask left
   out that may grow past the max-th best, those with a hole just out of reach of a position found, are fitted. */
export function alignCandidates(holes,anchors,{canFlip=false,flip:now=false}={}){
  const{tol,minDist,max,minMatch}=CHASSIS_ALIGN,H=holes.length,n=anchors.length;
  if(H<2||n<2)return[];
  const gap=new Float64Array(H*H);let reach=0;
  for(let a=0;a<H;a++)for(let b=a+1;b<H;b++){
    const d=Math.hypot(holes[b][0]-holes[a][0],holes[b][1]-holes[a][1]);gap[a*H+b]=gap[b*H+a]=d;
    if(d>=minDist)reach=Math.max(reach,d);
  }
  if(!reach)return[];
  // the pairs of chassis holes no further apart than any two plate holes, by distance in buckets of bw mm (bucket b from start[b] to start[b + 1])
  const bw=0.25,lim=reach+tol,lim2=lim*lim*(1+1e-9),top=Math.floor(lim/bw)+1,start=new Int32Array(top+2);
  const eachPair=fn=>{for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const dx=anchors[j][0]-anchors[i][0],dy=anchors[j][1]-anchors[i][1];if(dx*dx+dy*dy<=lim2)fn(i,j,Math.hypot(dx,dy));}};
  eachPair((i,j,d)=>start[Math.min(top,Math.floor(d/bw))+1]++);
  for(let b=0;b<=top;b++)start[b+1]+=start[b];
  const fill=start.slice(),pi=new Int32Array(start[top+1]),pj=new Int32Array(start[top+1]),pd=new Float64Array(start[top+1]);
  eachPair((i,j,d)=>{const o=fill[Math.min(top,Math.floor(d/bw))]++;pi[o]=i;pj[o]=j;pd[o]=d;});
  const ix=alignIndex(anchors,H),grid=ix?null:anchorGrid(anchors),mask=anchorMask(anchors,tol),steps=alignSteps(H,gap);
  const sides=(canFlip?[false,true]:[!!now]).map(flip=>{const qs=holes.map(h=>flip?[-h[0],h[1]]:[h[0],h[1]]);return{flip,qs,qx:Float64Array.from(qs,q=>q[0]),qy:Float64Array.from(qs,q=>q[1])};});
  /* found: the positions fitted that may get into the list; best: the best max of them, no two the same pose;
     seen: the positions of pairs tried (to 0.05 mm and 0.05°); tried: the holes matched where a fit started.
     work: plate holes put down so far (one for each looked up on the mask, ten for each matched) */
  const found=[],best=[],seen=new Set(),tried=new Set();
  let work=0;
  const bar=()=>best.length>=max?best[max-1].pairs.length:minMatch;
  const match=pose=>{work+=10*H;return ix?alignMatch(holes,anchors,pose,ix):matchHoles(holes,anchors,pose,grid);};
  // Fits a pair of plate holes a, b put on chassis holes ci, cj, unless a pair has given that position or those holes.
  function fit(sd,a,b,ci,cj){
    const{flip,qs}=sd;
    let pose=rigidFit([qs[a],qs[b]],[anchors[ci],anchors[cj]],flip);
    const key=(((Math.round(pose.x*20)&65535)*65536+(Math.round(pose.y*20)&65535))*8192+Math.round(normDeg(pose.rot)*20)%7200)*2+(flip?1:0);
    if(seen.has(key))return;
    seen.add(key);
    let pairs=match(pose),stored=false;
    if(pairs.length<minMatch)return;
    // (from the same holes, the fit below gives the same position)
    const at=new Int32Array(H).fill(-1);pairs.forEach(q=>{at[q.hole]=q.anchor;});
    const begun=at.join()+(flip?'f':'');
    if(tried.has(begun))return;
    tried.add(begun);
    // two holes alone are already fitted; more are fitted together until no more join
    for(let guard=0;guard<4&&pairs.length>2;guard++){
      const next=alignRound(rigidFit(pairs.map(q=>qs[q.hole]),pairs.map(q=>anchors[q.anchor]),flip)),again=match(next);
      if(again.length<pairs.length)break;
      const grew=again.length>pairs.length;pose=next;pairs=again;stored=true;
      if(!grew&&guard)break;
    }
    // the errors are those at the position as stored (to 0.001 mm), so none is over tol
    if(!stored){pose=alignRound(pose);pairs=match(pose);}
    if(pairs.length<Math.max(minMatch,bar()))return;
    const res=alignResult(pose,pairs),same=best.findIndex(o=>samePose(o,res));
    found.push(res);
    if(same>=0){if(alignOrder(res,best[same])<0){best[same]=res;best.sort(alignOrder);}}
    else if(best.length<max||alignOrder(res,best[max-1])<0){best.push(res);best.sort(alignOrder);best.length=Math.min(best.length,max);}
  }
  let cap=1024,score=new Int32Array(cap),from=new Int32Array(cap),to=new Int32Array(cap);
  const tally=new Int32Array(H+1);
  // Every position of plate holes a and b (a < b) on a pair of chassis holes as far apart.
  function tryPair(a,b,sd){
    const{qx,qy}=sd,D=gap[a*H+b],ux=qx[b]-qx[a],uy=qy[b]-qy[a],mx=qx[a]+qx[b],my=qy[a]+qy[b],miss=H-bar();
    let count=0;
    // the other plate holes each position puts on the mask; one that cannot reach the max-th best is left out
    for(let bk=Math.max(0,Math.floor((D-tol)/bw));bk<=Math.min(top,Math.floor((D+tol)/bw));bk++)for(let o=start[bk];o<start[bk+1];o++){
      if(pd[o]<D-tol||pd[o]>D+tol)continue;
      for(let turn=0;turn<2;turn++){
        const ci=turn?pj[o]:pi[o],cj=turn?pi[o]:pj[o],vx=anchors[cj][0]-anchors[ci][0],vy=anchors[cj][1]-anchors[ci][1];
        const dot=ux*vx+uy*vy,cross=ux*vy-uy*vx,len=Math.hypot(dot,cross),c=dot/len,s=cross/len;
        const tx=(anchors[ci][0]+anchors[cj][0]-mx*c+my*s)/2,ty=(anchors[ci][1]+anchors[cj][1]-mx*s-my*c)/2;
        let hits=0,lost=0,m=0;
        for(;m<H&&lost<=miss;m++){
          if(m===a||m===b)continue;
          const cx=Math.floor((tx+c*qx[m]-s*qy[m]-mask.x0)*mask.k),cy=Math.floor((ty+s*qx[m]+c*qy[m]-mask.y0)*mask.k);
          if(cx>=0&&cy>=0&&cx<mask.w&&cy<mask.h&&mask.bits[cy*mask.w+cx]===1)hits++;else lost++;
        }
        work+=m+4;
        if(lost>miss)continue;
        if(count===cap){cap*=2;const grow=v=>{const g=new Int32Array(cap);g.set(v);return g;};score=grow(score);from=grow(from);to=grow(to);}
        score[count]=hits;from[count]=ci;to[count]=cj;count++;
      }
    }
    // fitted by score, the highest first (a counting sort: positions of one score in the order met)
    tally.fill(0);
    for(let k=0;k<count;k++)tally[score[k]]++;
    for(let v=H,sum=0;v>=0;v--){const c=tally[v];tally[v]=sum;sum+=c;}
    const order=new Int32Array(count);
    for(let k=0;k<count;k++)order[tally[score[k]]++]=k;
    for(let r=0;r<count&&score[order[r]]+2>=bar();r++)fit(sd,a,b,from[order[r]],to[order[r]]);
  }
  let groups=H;
  const enough=()=>best.length>=max&&bar()>groups+ALIGN_EFFORT.slack&&work>ALIGN_EFFORT.work;
  search:for(const pairs of steps){
    for(const[a,b]of pairs){
      sides.forEach(sd=>tryPair(a,b,sd));
      if(enough())break search;
    }
    if(!pairs.rest)groups--;
  }
  /* The mask counts the holes a position matches before it is fitted again, and the fit can bring in a hole a little
     out of reach: from each position as good as the max-th best, best first, each plate hole it leaves out that is
     within 2 tol of a chassis hole is paired with each hole it matches (on its chassis hole, as far apart within tol). */
  const grown=new Set(),pool=found.filter(c=>c.pairs.length>=bar()).sort(alignOrder);
  for(const c of pool){
    if(work>2*ALIGN_EFFORT.work)break;
    const key=c.x+','+c.y+','+c.rot+','+c.flip;
    if(grown.has(key)||!ix)continue;
    grown.add(key);
    const sd=sides.find(s=>s.flip===c.flip),cs=Math.cos(c.rot*D2R),sn=Math.sin(c.rot*D2R),at=new Int32Array(H).fill(-1);
    c.pairs.forEach(q=>{at[q.hole]=q.anchor;});
    holes.forEach((h,i)=>{
      if(at[i]>=0)return;
      const x=c.flip?-h[0]:h[0];
      alignNear(ix,anchors,c.x+x*cs-h[1]*sn,c.y+x*sn+h[1]*cs,2*tol,j=>{
        if(c.pairs.some(q=>q.anchor===j))return;
        c.pairs.forEach(q=>{
          const D=gap[q.hole*H+i],d=Math.hypot(anchors[j][0]-anchors[q.anchor][0],anchors[j][1]-anchors[q.anchor][1]);
          if(D>=minDist&&d>=D-tol&&d<=D+tol){if(q.hole<i)fit(sd,q.hole,i,q.anchor,j);else fit(sd,i,q.hole,j,q.anchor);}
        });
      });
    });
  }
  // a mirror-symmetric plate matches the same holes turned over too: the one not turned over first
  found.sort(alignOrder);
  const out=[];
  for(const c of found){if(out.length>=max)break;if(!out.some(o=>samePose(o,c)))out.push(c);}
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

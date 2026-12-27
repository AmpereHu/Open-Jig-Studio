// Open Jig Studio — what the track editor works out about a track: the pieces to choose from, what a track is made of, its
// size, where it runs into itself, and the pieces that lead back to the start. Does not touch the page or S.
// The pieces have the sizes of Tamiya's three-lane circuit as far as they are known: 540 mm for a straight and for the
// radius of the middle lane fit the 306 × 144 cm and about 20 m for three laps it gives for the oval; the slope section
// climbs 110 mm. The rest is an estimate. mm and degrees.
import { TRACK_FIRST, TRACK_LIMITS, TRACK_ROOM, layTrack, linePart, partLength, slantPart, turnPart, wavePart } from './corner-track.js';

export const TRACK_UNIT=540,TRACK_CLIMB=110;
const CUT=TRACK_UNIT/4,BEND=45,BORDER=3; // shortest straight; degrees of a corner piece; mm of the outer wall
// id: [what a tap puts in, key]
export const TRACK_PIECES={
  straight:[()=>linePart(TRACK_UNIT),'1'],half:[()=>linePart(TRACK_UNIT/2),'2'],quarter:[()=>linePart(CUT),'3'],
  left:[()=>turnPart('left',BEND),'4'],right:[()=>turnPart('right',BEND),'5'],
  up:[()=>linePart(TRACK_UNIT,TRACK_CLIMB),'6'],down:[()=>linePart(TRACK_UNIT,-TRACK_CLIMB),'7'],
  slantLeft:[()=>slantPart('left'),'8'],slantRight:[()=>slantPart('right'),'9'],
  sway:[()=>({kind:'sway',to:'right',length:TRACK_UNIT,shift:30}),'0'],lane:[()=>({kind:'lane',length:TRACK_UNIT}),'-'],wave:[()=>wavePart(),'='],
};
/* What can be changed of a part: [name of the value, its limit, step of the buttons]. */
export function partFields(q){
  const climb=[['rise','rise',10],...q.rise||q.bank?[['ease','ease',10]]:[]];
  return{line:[['length','length',CUT],...climb],turn:[['angle','angle',BEND],['radius','radius',5],['bank','bank',5],...climb],slant:[['slant','slant',5],['radius','radius',5],['approach','approach',10]],
    sway:[['shift','shift',5],['length','sway',CUT]],lane:[['length','length',CUT]],wave:[['length','length',CUT],['height','height',1],['count','count',1]]}[q.kind];
}
// The value one step further, on the marks of the step.
export function partStep(v,step,way,key){
  const[lo,hi]=TRACK_LIMITS[key],next=way>0?(Math.floor(v/step+1e-6)+1)*step:(Math.ceil(v/step-1e-6)-1)*step;return Math.min(hi,Math.max(lo,next));
}
const near=(a,b,by=0.5)=>Math.abs(a-b)<by;
// Which piece a part is: {id, n: how many of it, long: mm of a straight of no usual length}
export function pieceOf(q){
  if(q.kind==='line')return q.rise?{id:q.rise>0?'up':'down',n:1}:near(q.length,TRACK_UNIT)?{id:'straight',n:1}:near(q.length,TRACK_UNIT/2)?{id:'half',n:1}:near(q.length,CUT)?{id:'quarter',n:1}:{id:'cut',n:1,long:q.length};
  if(q.kind==='turn')return{id:q.to,n:1,angle:q.angle};
  return{id:q.kind==='slant'?q.to==='left'?'slantLeft':'slantRight':q.kind,n:1};
}
/* The pieces a track takes: [{id, n, long, angle, radius}], corners by 45° and long straights by 540 mm. */
export function countPieces(track){
  const all=new Map(),put=(id,n=1,more={})=>{const k=id+JSON.stringify(more);if(!all.has(k))all.set(k,{id,n:0,...more});all.get(k).n+=n;};
  track.parts.forEach(q=>{
    if(q.kind==='line'&&!q.rise){let l=q.length;const n=Math.floor(l/TRACK_UNIT+1e-3);if(n)put('straight',n);l-=n*TRACK_UNIT;for(const[id,long]of[['half',TRACK_UNIT/2],['quarter',CUT]])if(l>long-0.5){put(id);l-=long;}if(l>0.5)put('cut',1,{long:Math.round(l*10)/10});}
    else if(q.kind==='line')put('slope');
    else if(q.kind==='turn'){const n=q.angle/BEND,whole=near(n,Math.round(n),1e-3);put('bend',whole?Math.round(n):1,{angle:whole?BEND:q.angle,radius:q.radius});}
    else if(q.kind==='slant'){put('approach',2);put('bend',180/BEND,{angle:BEND,radius:q.radius});}
    else put(q.kind);
  });
  return[...all.values()];
}
// {x, y: the space it takes, mm, up: how far its floor goes up and down}
export function trackSize(track,laid){
  const side=track.lanes*track.width/2+BORDER,lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity],put=(p,k)=>{lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);};
  for(let s=0;s<=laid.length;s+=20){for(const n of[-side,side]){const p=laid.at(s,n);put(p,0);put(p,1);}put(laid.at(s,0),2);}
  return{x:hi[0]-lo[0],y:hi[1]-lo[1],up:hi[2]-lo[2]<0.5?0:hi[2]-lo[2]};
}
/* Where the track, with all its lanes, goes over, under or into itself. gap: least height between two floors, null when it
   nowhere meets; clash: numbers of the parts that are too close; level: they meet at the same height. */
export function trackMeets(track,laid){
  const wide=track.lanes*track.width*0.97,apart=wide*1.5,step=40,{ring,length:lap}=laid,cells=new Map(),clash=new Set();let gap=null,leg=0;
  for(let s=step/2;s<lap;s+=step){
    while(leg<laid.legs.length-1&&s>=laid.legs[leg].to)leg++;
    const[x,y,z]=laid.at(s,0),i=Math.floor(x/wide),j=Math.floor(y/wide),part=laid.legs[leg].part;
    for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++)for(const q of cells.get(a+','+b)||[]){
      const way=s-q.s;if(way<apart||ring&&lap-way<apart||Math.hypot(q.x-x,q.y-y)>=wide)continue;
      const high=Math.abs(q.z-z);gap=Math.min(gap??Infinity,high);if(high<TRACK_ROOM){clash.add(q.part);clash.add(part);}
    }
    const k=i+','+j;if(!cells.has(k))cells.set(k,[]);cells.get(k).push({x,y,z,s,part});
  }
  return{gap,clash:[...clash].sort((a,b)=>a-b)};
}

/* ---------- back to the start ---------- */
// What is missing at the end: {off: mm from the start, up: how much too high, turn: degrees too far to the left}
export function trackOpen(laid){
  const e=laid.frame(laid.length,{leg:0}),turn=((e.a*180/Math.PI)%360+540)%360-180;
  return{off:Math.hypot(e.x,e.y),up:e.z,turn:near(Math.abs(turn),180,1e-6)?180:turn};
}
const straights=length=>{const out=[];for(let l=length;l>0.5;){const n=[TRACK_UNIT,TRACK_UNIT/2,CUT].find(u=>l>u-0.5&&(l-u<0.5||l-u>=TRACK_LIMITS.length[0]))??l;out.push(Math.round(n*100)/100);l-=n;}return out;};
/* The parts that lead from the end back to the start: straight, corner, straight, corner, straight, as short as it goes and
   where possible of whole pieces; slopes are put in the straights when the end is too high or too low. [] when it is closed,
   null when no way was found that does not run into the track. */
export function closeTrack(track){
  if(layTrack(track).ring)return[];
  const direct=leadBack(track);if(direct)return direct;
  // in a tight place it takes one corner more to get out of it
  let best=null;for(const n of[1,2,3,4]){if(best)break;for(const to of['left','right'])for(const long of[0,1,2]){
    const out=[...Array.from({length:n},()=>turnPart(to,BEND)),...Array.from({length:long},()=>linePart(TRACK_UNIT))],next={...track,parts:[...track.parts,...out]};if(next.parts.length>=TRACK_LIMITS.parts[1])continue;
    if(trackMeets(next,layTrack(next)).clash.length>trackMeets(track,layTrack(track)).clash.length)continue;
    const more=leadBack(next,60);if(!more)continue;const all=[...out,...more],cost=all.reduce((sum,q)=>sum+partLength(q),0)+2500*all.filter(q=>pieceOf(q).id==='cut').length;if(!best||cost<best.cost)best={all,cost};
  }}
  return best&&best.all;
}
// The same with two corners at most; null when that does not do.
function leadBack(track,tries=250){
  const laid=layTrack(track);if(laid.ring)return[];
  const e=laid.frame(laid.length,{leg:0}),R=TRACK_FIRST.radius,before=trackMeets(track,laid).clash.length,ahead=a=>[-Math.sin(a),Math.cos(a)],rad=Math.PI/180,found=[];
  const round=(a,turn)=>{const d=Math.sign(turn),b=a+turn;return d?[(Math.cos(b)-Math.cos(a))*d*R,(Math.sin(b)-Math.sin(a))*d*R]:[0,0];};
  const snap=v=>{const n=Math.round(v/CUT)*CUT;return near(v,n)?n:v;},turnBack=-e.a/rad;
  for(let t2=-180;t2<=180;t2+=BEND)for(const lap of[-360,0,360]){
    let t1=((turnBack-t2)%360+540)%360-180+lap;if(near(t1,0,0.01))t1=0;if(Math.abs(t1)>270||t1&&Math.abs(t1)<TRACK_LIMITS.angle[0])continue;
    const a1=e.a+t1*rad,a2=a1+t2*rad,D1=round(e.a,t1*rad),D2=round(a1,t2*rad),d=[ahead(e.a),ahead(a1),ahead(a2)],rest=[-e.x-D1[0]-D2[0],-e.y-D1[1]-D2[1]];
    const take=L=>{
      L=L.map(snap);if(L.some(v=>v<0||v>0&&v<TRACK_LIMITS.length[0]))return;
      const odd=L.filter(v=>!near(v,Math.round(v/CUT)*CUT)).length;found.push({L,t1,t2,cost:L[0]+L[1]+L[2]+(Math.abs(t1)+Math.abs(t2))*rad*R+odd*2500});
    };
    for(let free=0;free<3;free++){
      const[j,k]=[0,1,2].filter(i=>i!==free),det=d[j][0]*d[k][1]-d[j][1]*d[k][0];
      for(let m=0;m<=40;m++){
        const long=m*CUT,x=rest[0]-d[free][0]*long,y=rest[1]-d[free][1]*long,L=[0,0,0];L[free]=long;
        if(Math.abs(det)>1e-6){L[j]=(x*d[k][1]-y*d[k][0])/det;L[k]=(d[j][0]*y-d[j][1]*x)/det;take(L);}
        else{const along=x*d[j][0]+y*d[j][1];if(near(Math.hypot(x-d[j][0]*along,y-d[j][1]*along),0)){L[j]=along;take(L);}}
      }
    }
  }
  const slopes=Math.abs(e.z)<0.5?0:Math.ceil(Math.abs(e.z)/TRACK_CLIMB-0.02),seen=new Set();
  for(const{L,t1,t2}of found.sort((a,b)=>a.cost-b.cost)){
    const id=[...L,t1,t2].map(v=>v.toFixed(1)).join();if(seen.has(id))continue;seen.add(id);if(seen.size>tries)return null;
    let left=slopes;const parts=[],line=long=>straights(long).forEach(l=>{const steep=left>0&&near(l,TRACK_UNIT);if(steep)left--;parts.push(linePart(l,steep?-Math.round(e.z/slopes*100)/100:0));});
    const bend=t=>{for(let a=Math.abs(t);a>0.01;){const n=a>=BEND-0.01&&(a-BEND<0.01||a-BEND>=TRACK_LIMITS.angle[0])?BEND:a;parts.push(turnPart(t>0?'left':'right',Math.round(n*1000)/1000));a-=n;}};
    line(L[0]);bend(t1);line(L[1]);bend(t2);line(L[2]);if(left||track.parts.length+parts.length>TRACK_LIMITS.parts[1])continue;
    const next={...track,parts:[...track.parts,...parts]};if(next.parts.reduce((n,q)=>n+partLength(q),0)>TRACK_LIMITS.all[1])continue;
    const now=layTrack(next);if(now.ring&&trackMeets(next,now).clash.length<=before)return parts;
  }
  return null;
}

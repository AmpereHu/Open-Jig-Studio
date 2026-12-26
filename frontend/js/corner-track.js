// Open Jig Studio — the track of the cornering simulation: one lane as a row of straights and turns, its file
// (.track.json, apart from the project) and its geometry. Does not touch the page or S.
// Lane width and height of the walls are Tamiya's figures for its three-lane circuit; no radius is published, 540 mm is an
// estimate. mm and degrees.
export const TRACK_FORMAT='jig-track',TRACK_SCHEMA=1;
export const TRACK_LIMITS={width:[105,200],wall:[10,100],length:[20,5000],radius:[150,2000],angle:[5,360],parts:[1,20],all:[1,20000]};
export const RADIUS_FIRST=540,WIDTH_FIRST=115,WALL_FIRST=50;
const turnPart=(to,angle=90,radius=RADIUS_FIRST)=>({kind:'turn',to,radius,angle}),linePart=length=>({kind:'line',length});
// Tracks to start from.
export const TRACK_STARTS={
  single:[turnPart('left')],
  ess:[turnPart('left'),turnPart('right')],
  hairpin:[turnPart('left',180)],
  chicane:[turnPart('left',45),turnPart('right',90),turnPart('left',45)],
};
export function trackFrom(start,name=''){return{name,width:WIDTH_FIRST,wall:WALL_FIRST,parts:TRACK_STARTS[start].map(q=>({...q}))};}
export function freshPart(kind){return kind==='line'?linePart(300):turnPart(kind);}
export function partLength(q){return q.kind==='line'?q.length:q.radius*q.angle*Math.PI/180;}

const trackFail=(key,params={})=>{throw{key:'track.'+key,params};};
/* A track as a file or the browser has it → {name, width, wall, parts: [{kind: 'line', length} | {kind: 'turn', to: 'left' |
   'right', radius, angle}]}. What cannot be used is thrown as {key, params}: nothing is left out or guessed, the user would
   be shown the results of another track. */
export function cleanTrack(raw){
  const o=raw&&typeof raw==='object'?raw:{},num=(v,k,at)=>{const[lo,hi]=TRACK_LIMITS[k];if(typeof v!=='number'||!(v>=lo&&v<=hi))trackFail(at?'badPart':'badValue',{0:at,1:lo,2:hi,key:'track.'+k});return v;};
  if(!Array.isArray(o.parts)||!o.parts.length||o.parts.length>TRACK_LIMITS.parts[1])trackFail('badParts',{0:TRACK_LIMITS.parts[1]});
  const parts=o.parts.map((q,i)=>{
    if(q?.kind==='line')return{kind:'line',length:num(q.length,'length',i+1)};
    if(q?.kind==='turn'&&(q.to==='left'||q.to==='right'))return{kind:'turn',to:q.to,radius:num(q.radius,'radius',i+1),angle:num(q.angle,'angle',i+1)};
    return trackFail('badKind',{0:i+1});
  });
  if(parts.reduce((n,q)=>n+partLength(q),0)>TRACK_LIMITS.all[1])trackFail('tooLong',{0:TRACK_LIMITS.all[1]/1000});
  return{name:typeof o.name==='string'?o.name.trim().slice(0,60):'',width:num(o.width,'width'),wall:num(o.wall,'wall'),parts};
}
export function trackFile(track){return{format:TRACK_FORMAT,schemaVersion:TRACK_SCHEMA,app:'Open Jig Studio',track};}
export function isTrackFile(data){return data?.format===TRACK_FORMAT;}
export function readTrackFile(data){
  if(!isTrackFile(data))trackFail('notTrack');
  if(data.schemaVersion!==TRACK_SCHEMA)trackFail(data.schemaVersion>TRACK_SCHEMA?'newer':'notTrack');
  return cleanTrack(data.track);
}

/* ---------- geometry ----------
   It begins at 0, 0 towards +y; a straight is put before and after. s: way along the centre line from there, n: distance
   from it, > 0 on the right. */
const LEAD=300,TAIL=600,NEAR=250; // mm; NEAR: how far along the lane a point of the car may be from its middle
/* {half: half the width, length, from, to, turns: [{part: index in parts, dir: 1 left, −1 right, from, to}], at(s, n): [x, y],
   place(x, y, near): {s, n, out: [x, y] the way n grows, along: [x, y], turned: radians the lane has turned there, > 0
   left}}. near: about where on the track the point is, for one that comes back past itself. */
export function layTrack(track){
  const legs=[],turns=[];let x=0,y=0,a=0,s=0;
  const add=(length,dir,R)=>{
    legs.push({x,y,a,s,length,dir,R});
    if(dir){const cx=x-Math.cos(a)*dir*R,cy=y-Math.sin(a)*dir*R;a+=dir*length/R;x=cx+Math.cos(a)*dir*R;y=cy+Math.sin(a)*dir*R;Object.assign(legs.at(-1),{cx,cy});}
    else{x-=Math.sin(a)*length;y+=Math.cos(a)*length;}
    s+=length;
  };
  s=-LEAD;y=-LEAD;add(LEAD,0);s=0;y=0;
  track.parts.forEach((q,part)=>{const dir=q.kind==='line'?0:q.to==='left'?1:-1,from=s;add(partLength(q),dir,q.radius);if(dir)turns.push({part,dir,from,to:s});});
  const length=s;add(TAIL,0);
  // a point as a leg has it: {l: from its start, n, a: turned by there}
  const inLeg=(g,px,py,near)=>{
    if(!g.dir){const dx=px-g.x,dy=py-g.y,c=Math.cos(g.a),k=Math.sin(g.a);return{l:-k*dx+c*dy,n:c*dx+k*dy,a:g.a};}
    const dx=(px-g.cx)*g.dir,dy=(py-g.cy)*g.dir,mid=(near===undefined?g.length/2:near-g.s)/g.R;
    let f=(Math.atan2(dy,dx)-g.a)*g.dir-mid;f+=mid-2*Math.PI*Math.round(f/2/Math.PI); // turned since the start of the leg, of all the times round the one nearest
    return{l:f*g.R,n:(Math.hypot(dx,dy)-g.R)*g.dir,a:g.a+g.dir*f};
  };
  const place=(px,py,near)=>{
    let best=null;
    for(const g of legs){
      if(near!==undefined&&(g.s>near+2*NEAR||g.s+g.length<near-2*NEAR))continue;
      const q=inLeg(g,px,py,near),over=Math.max(0,-q.l,q.l-g.length)+(near===undefined?0:Math.max(0,Math.abs(g.s+q.l-near)-NEAR))+(Math.abs(q.n)>track.width?1e6:0);
      if(!best||over<best.over-1e-9||over<best.over+1e-9&&Math.abs(q.n)<Math.abs(best.n))best={over,s:g.s+q.l,n:q.n,a:q.a};
    }
    const c=Math.cos(best.a),k=Math.sin(best.a);
    return{s:best.s,n:best.n,out:[c,k],along:[-k,c],turned:best.a};
  };
  const at=(way,n)=>{
    const g=legs.find(q=>way<=q.s+q.length)||legs.at(-1),l=way-g.s;
    if(!g.dir)return[g.x-Math.sin(g.a)*l+Math.cos(g.a)*n,g.y+Math.cos(g.a)*l+Math.sin(g.a)*n];
    const b=g.a+g.dir*l/g.R,r=g.dir*g.R+n;return[g.cx+Math.cos(b)*r,g.cy+Math.sin(b)*r];
  };
  return{half:track.width/2,length,turns,from:-LEAD,to:length+TAIL,at,place};
}
// Whether the lane runs over itself, which a flat track cannot.
export function trackCrosses(laid){
  const pts=[];for(let s=0;s<=laid.length;s+=20)pts.push([...laid.at(s,0),s]);
  return pts.some((p,i)=>{for(let j=i+1;j<pts.length;j++)if(pts[j][2]-p[2]>laid.half*4&&Math.hypot(pts[j][0]-p[0],pts[j][1]-p[1])<laid.half*2)return true;return false;});
}

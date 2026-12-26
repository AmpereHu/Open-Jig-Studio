// Open Jig Studio — the track of the cornering simulation: one lane in space as a row of straights, turns and waves that
// may climb and lean, its file (.track.json, apart from the project) and its geometry. Does not touch the page or S.
// Lane width and height of the walls are Tamiya's figures for its three-lane circuit. Nothing else is published: radius,
// climb, lean and how gently a slope begins are estimates. mm and degrees.
export const TRACK_FORMAT='jig-track',TRACK_SCHEMA=2; // 1: flat, without rise, ease, bank and waves
export const TRACK_LIMITS={width:[105,200],wall:[10,100],length:[20,5000],radius:[150,2000],angle:[5,360],rise:[-300,300],ease:[20,1000],bank:[0,45],height:[2,100],count:[1,10],parts:[1,20],all:[1,20000],grade:1};
export const TRACK_FIRST={width:115,wall:50,radius:540,ease:200};
const turnPart=(to,angle=90,radius=TRACK_FIRST.radius,rise=0,bank=0,ease=TRACK_FIRST.ease)=>({kind:'turn',to,radius,angle,rise,bank,ease}),linePart=(length,rise=0,ease=TRACK_FIRST.ease)=>({kind:'line',length,rise,ease});
const wavePart=(length=900,height=5,count=3)=>({kind:'wave',length,height,count});
// Tracks to start from, all of them general shapes.
export const TRACK_STARTS={
  single:[turnPart('left')],
  ess:[turnPart('left'),turnPart('right')],
  hairpin:[turnPart('left',180)],
  chicane:[turnPart('left',45),turnPart('right',90),turnPart('left',45)],
  hill:[linePart(800,80,300),linePart(400),linePart(800,-80,300),linePart(900),turnPart('left')],
  hop:[linePart(500,30),linePart(500,-30),linePart(1200),turnPart('left')],
  bank:[turnPart('left',180,540,0,20,500)],
  over:[linePart(900),turnPart('left',270,540,120),linePart(700),linePart(1200,-120,300),linePart(500)],
  waves:[wavePart(),linePart(600),turnPart('left')],
};
export function trackFrom(start,name=''){return{name,width:TRACK_FIRST.width,wall:TRACK_FIRST.wall,parts:TRACK_STARTS[start].map(q=>({...q}))};}
export function freshPart(kind){return kind==='line'?linePart(300):kind==='wave'?wavePart():turnPart(kind);}
export function partLength(q){return q.kind==='turn'?q.radius*q.angle*Math.PI/180:q.length;}
// The steepest place of a part: height for each mm on the plan.
const steepest=q=>q.kind==='wave'?Math.PI*q.height*q.count/q.length:Math.abs(q.rise)/(partLength(q)-easeOf(q));
const easeOf=q=>Math.min(q.ease,partLength(q)/2);
export function steepAngle(q){return Math.atan(steepest(q))*180/Math.PI;}

const trackFail=(key,params={})=>{throw{key:'track.'+key,params};};
/* A track as a file or the browser has it → {name, width, wall, parts}: {kind: 'line', length, rise, ease} | {kind: 'turn', to:
   'left' | 'right', radius, angle, rise, bank, ease} | {kind: 'wave', length, height, count}. rise: how much higher it ends;
   ease: way over which it starts to climb or lean, and stops; bank: leaning towards the inside. What cannot be used is thrown
   as {key, params}: nothing is left out or guessed, the user would be shown the results of another track. flat: from a file
   of the first version, which had no heights. */
export function cleanTrack(raw,flat=false){
  const o=raw&&typeof raw==='object'?raw:{},num=(v,k,at)=>{const[lo,hi]=TRACK_LIMITS[k];if(typeof v!=='number'||!(v>=lo&&v<=hi))trackFail(at?'badPart':'badValue',{0:at,1:lo,2:hi,key:'track.'+k});return v;};
  if(!Array.isArray(o.parts)||!o.parts.length||o.parts.length>TRACK_LIMITS.parts[1])trackFail('badParts',{0:TRACK_LIMITS.parts[1]});
  const parts=o.parts.map((q,i)=>{
    const get=(...keys)=>Object.fromEntries(keys.map(k=>[k,num(q[k],k,i+1)])),climb=(...keys)=>flat?{...Object.fromEntries(keys.map(k=>[k,0])),ease:TRACK_FIRST.ease}:get(...keys,'ease');
    const part=q?.kind==='line'?{kind:'line',...get('length'),...climb('rise')}:q?.kind==='turn'&&(q.to==='left'||q.to==='right')?{kind:'turn',to:q.to,...get('radius','angle'),...climb('rise','bank')}
      :q?.kind==='wave'&&!flat?{kind:'wave',...get('length','height','count')}:trackFail('badKind',{0:i+1});
    if(part.kind==='wave')part.count=Math.round(part.count);
    if(steepest(part)>TRACK_LIMITS.grade)trackFail('tooSteep',{0:i+1,1:Math.round(Math.atan(TRACK_LIMITS.grade)*180/Math.PI)});
    return part;
  });
  if(parts.reduce((n,q)=>n+partLength(q),0)>TRACK_LIMITS.all[1])trackFail('tooLong',{0:TRACK_LIMITS.all[1]/1000});
  return{name:typeof o.name==='string'?o.name.trim().slice(0,60):'',width:num(o.width,'width'),wall:num(o.wall,'wall'),parts};
}
export function trackFile(track){return{format:TRACK_FORMAT,schemaVersion:TRACK_SCHEMA,app:'Open Jig Studio',track};}
export function isTrackFile(data){return data?.format===TRACK_FORMAT;}
export function readTrackFile(data){
  if(!isTrackFile(data))trackFail('notTrack');
  if(![1,2].includes(data.schemaVersion))trackFail(data.schemaVersion>TRACK_SCHEMA?'newer':'notTrack');
  return cleanTrack(data.track,data.schemaVersion===1);
}

/* ---------- geometry ----------
   It begins at 0, 0, 0 towards +y; a level straight is put before and after. s: way along the centre line on the plan; n:
   distance from it across the floor, > 0 on the right; h: height above the floor, square to it. A part that leans is lifted, so
   that its inner edge stays where it was. */
const LEAD=300,TAIL=600; // mm
const smooth=k=>k*k*(3-2*k);
/* {half: half the width, wall, length, from, to, turns: [{part: index in parts, dir: 1 left, −1 right, from, to}], legs: [{part, from,
   to}], frame(s, f): the lane at s, find(p, s, f): where a point is, at(s, n, h): [x, y, z], low: height of its lowest place}. */
export function layTrack(track){
  const legs=[],turns=[],half=track.width/2;let x=0,y=-LEAD,z=0,a=0,s=-LEAD;
  const add=(part,q,length)=>{
    const dir=q.kind==='turn'?q.to==='left'?1:-1:0,R=q.radius,g={part,s,length,dir,R,x,y,a,z,rise:q.rise||0,ease:q.ease?Math.min(q.ease,length/2):0,wave:q.kind==='wave'?q:null,bank:(q.bank||0)*dir*Math.PI/180,b0:0,b1:0};
    if(dir){g.cx=x-Math.cos(a)*dir*R;g.cy=y-Math.sin(a)*dir*R;a+=dir*length/R;x=g.cx+Math.cos(a)*dir*R;y=g.cy+Math.sin(a)*dir*R;turns.push({part,dir,from:s,to:s+length});}
    else{x-=Math.sin(a)*length;y+=Math.cos(a)*length;}
    const was=legs.at(-1);if(was&&was.bank&&was.bank===g.bank)was.b1=g.b0=g.bank; // stays leaning from one to the next
    legs.push(g);s+=length;z+=g.rise;
  };
  add(-1,{kind:'line'},LEAD);track.parts.forEach((q,i)=>add(i,q,partLength(q)));const length=s;add(-1,{kind:'line'},TAIL);
  const legAt=(way,near=0)=>{let i=near;while(i>0&&way<legs[i].s)i--;while(i<legs.length-1&&way>=legs[i].s+legs[i].length)i++;return i;};
  /* f gets: x, y, z of the centre of the floor; T along, R to the right, U up, as xyz; a: turned to the left since the start; L:
     way in space for each mm of s; and how the frame goes on with s: rt: R along T, ru: R along U, tu: T along U. */
  const frame=(way,f)=>{
    const i=legAt(way,f.leg),g=legs[i],l=way-g.s,k=Math.min(g.length,Math.max(0,l)),turn=g.dir/(g.R||1);f.leg=i;f.s=way;
    const a=g.a+(g.dir?turn*l:0),ca=Math.cos(a),sa=Math.sin(a);
    if(g.dir){f.x=g.cx+ca*g.dir*g.R;f.y=g.cy+sa*g.dir*g.R;}else{f.x=g.x-sa*l;f.y=g.y+ca*l;}
    // height: slope and its change
    let h=g.z,d=0,dd=0;const e=g.ease,n=g.length;
    if(g.wave){const w=2*Math.PI*g.wave.count/n;h+=g.wave.height/2*(1-Math.cos(w*k));d=g.wave.height/2*w*Math.sin(w*k);dd=g.wave.height/2*w*w*Math.cos(w*k);}
    else if(g.rise){const m=g.rise/(n-e);if(k<e){h+=m*k*k/2/e;d=m*k/e;dd=m/e;}else if(k>n-e){const r=n-k;h+=g.rise-m*r*r/2/e;d=m*r/e;dd=-m/e;}else{h+=m*(k-e/2);d=m;}}
    if(l!==k)dd=0;
    // lean: > 0 lifts the right side
    let b=g.bank,db=0,ddb=0;
    if(g.bank){
      const part=(k,from,sign)=>{b=from+(g.bank-from)*smooth(k);db=sign*(g.bank-from)*6*k*(1-k)/e;ddb=(g.bank-from)*(6-12*k)/e/e;};
      if(k<e&&g.b0!==g.bank)part(k/e,g.b0,1);else if(k>n-e&&g.b1!==g.bank)part((n-k)/e,g.b1,-1);
      const up=Math.sign(b)*half;h+=Math.abs(half*Math.sin(b));d+=up*Math.cos(b)*db;dd+=up*(Math.cos(b)*ddb-Math.sin(b)*db*db);
    }
    const L=Math.sqrt(1+d*d),c=1/L,q=d/L,cb=Math.cos(b),sb=Math.sin(b),bend=dd*c*c; // slope angle: cos, sin; how it changes
    f.z=h;f.a=a;f.L=L;f.b=b;
    f.Tx=-sa*c;f.Ty=ca*c;f.Tz=q;
    f.Rx=ca*cb+sa*q*sb;f.Ry=sa*cb-ca*q*sb;f.Rz=c*sb;
    f.Ux=sa*q*cb-ca*sb;f.Uy=-ca*q*cb-sa*sb;f.Uz=c*cb;
    f.rt=turn*c*cb-bend*sb;f.ru=db-turn*q;f.tu=bend*cb+turn*c*sb;
    return f;
  };
  /* The place of a point: s, n and h are put in f, and with them the lane at s. way: about where, as good as the last step left
     it: the point goes on from there, so a lane that passes over itself is no trouble.
     rounds: how often it is looked up again; 0 will do for a way that is off by less than 0.1 mm. */
  const find=(px,py,pz,way,f,rounds=1)=>{
    for(;;){
      frame(way,f);const dx=px-f.x,dy=py-f.y,dz=pz-f.z,t=dx*f.Tx+dy*f.Ty+dz*f.Tz;f.n=dx*f.Rx+dy*f.Ry+dz*f.Rz;f.h=dx*f.Ux+dy*f.Uy+dz*f.Uz;
      f.G=Math.max(0.2,f.L+f.n*f.rt-f.h*f.tu);way+=t/f.G;if(rounds--<=0||Math.abs(t)<1e-7){f.s=way;return f;}
    }
  };
  const at=(way,n,h=0)=>{const f=frame(way,{leg:0});return[f.x+n*f.Rx+h*f.Ux,f.y+n*f.Ry+h*f.Uy,f.z+n*f.Rz+h*f.Uz];};
  let low=0;for(let k=0;k<=length;k+=10)low=Math.min(low,at(k,-half)[2],at(k,half)[2]);
  return{half,wall:track.wall,length,turns,legs:legs.map(g=>({part:g.part,from:g.s,to:g.s+g.length})),from:-LEAD,to:length+TAIL,frame,find,at,low};
}
// Where the lane passes over itself, the least height between the two floors; null when it does not.
export function trackGap(laid){
  const pts=[];for(let s=0;s<=laid.length;s+=20)pts.push([...laid.at(s,0),s]);
  let gap=null;pts.forEach((p,i)=>{for(let j=i+1;j<pts.length;j++)if(pts[j][3]-p[3]>laid.half*4&&Math.hypot(pts[j][0]-p[0],pts[j][1]-p[1])<laid.half*2)gap=Math.min(gap??Infinity,Math.abs(pts[j][2]-p[2]));});
  return gap;
}
export const TRACK_ROOM=70; // mm: a floor lower than that over another leaves little room for a car, which may be so high

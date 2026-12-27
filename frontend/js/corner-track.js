// Open Jig Studio — the track of the cornering simulation: one lane in space as a row of straights, turns and waves that
// may climb and lean, its file (.track.json, apart from the project) and its geometry. Does not touch the page or S.
// Lane width and height of the walls are Tamiya's figures for its three-lane circuit. So are the 110 mm its
// slope section climbs and the 20° of its bank approach. Nothing else is published: radius, length of a slope and how gently
// it begins are estimates. mm and degrees.
export const TRACK_FORMAT='jig-track',TRACK_SCHEMA=4; // 1: flat, without rise, ease, bank and waves; 2: without slants; 3: without sways, lane changes, colours and number of lanes
export const TRACK_LIMITS={width:[105,200],wall:[10,100],length:[20,5000],radius:[150,2000],angle:[5,360],rise:[-300,300],ease:[20,1000],bank:[0,45],height:[2,100],count:[1,10],slant:[1,45],approach:[50,1000],shift:[5,60],sway:[400,2000],parts:[1,120],all:[1,60000],grade:1};
export const TRACK_LANES=[1,3,5]; // lanes side by side; the car runs in the middle one
export const TRACK_COLORS={white:'#f1f3f5',black:'#3d434b',red:'#d9534b',orange:'#e88a3c',yellow:'#efc02f',green:'#3fa75f',blue:'#4583d9'};
export const TRACK_FIRST={width:115,wall:50,radius:540,ease:200,approach:230,lanes:3};
export const turnPart=(to,angle=90,radius=TRACK_FIRST.radius,rise=0,bank=0,ease=TRACK_FIRST.ease)=>({kind:'turn',to,radius,angle,rise,bank,ease});
export const linePart=(length,rise=0,ease=TRACK_FIRST.ease)=>({kind:'line',length,rise,ease});
export const wavePart=(length=900,height=5,count=3)=>({kind:'wave',length,height,count});
export const slantPart=(to,radius=TRACK_FIRST.radius,slant=20,approach=TRACK_FIRST.approach)=>({kind:'slant',to,radius,slant,approach});
const row3=()=>[linePart(540),linePart(540),linePart(540)],half4=to=>Array.from({length:4},()=>turnPart(to,45));
// Tracks to start from, all of them general shapes; the oval has the 306 × 144 cm Tamiya gives for its three-lane circuit.
export const TRACK_STARTS={
  blank:[linePart(540)],
  oval:[...row3(),...half4('left'),...row3(),...half4('left')],
  single:[turnPart('left')],
  ess:[turnPart('left'),turnPart('right')],
  hairpin:[turnPart('left',180)],
  chicane:[turnPart('left',45),turnPart('right',90),turnPart('left',45)],
  hill:[linePart(540,110),linePart(540),linePart(540,-110),linePart(900),turnPart('left')],
  hop:[linePart(500,30),linePart(500,-30),linePart(1200),turnPart('left')],
  bank:[turnPart('left',180,540,0,20,500)],
  slant:[linePart(300),slantPart('left'),linePart(600)],
  over:[linePart(900),turnPart('left',270,540,120),linePart(700),linePart(1200,-120,300),linePart(500)],
  waves:[wavePart(),linePart(600),turnPart('left')],
};
export function trackFrom(start,name=''){return{name,width:TRACK_FIRST.width,wall:TRACK_FIRST.wall,lanes:TRACK_FIRST.lanes,parts:TRACK_STARTS[start].map(q=>({...q}))};}
// A sway goes to one side and back: three bends of radius R, by A, 2 A and A (radians).
function swayOf(q){const A=2*Math.atan(2*q.shift/q.length);return{A,R:q.length/4/Math.sin(A)};}
export function partLength(q){return q.kind==='turn'?q.radius*q.angle*Math.PI/180:q.kind==='slant'?q.radius*Math.PI+2*q.approach:q.kind==='sway'?4*swayOf(q).R*swayOf(q).A:q.length;}
// The steepest place of a part: height for each mm on the plan.
const steepest=q=>q.kind==='sway'||q.kind==='lane'?0:q.kind==='slant'?Math.tan(q.slant*Math.PI/180):q.kind==='wave'?Math.PI*q.height*q.count/q.length:Math.abs(q.rise)/(partLength(q)-easeOf(q));
const easeOf=q=>Math.min(q.ease,partLength(q)/2);
export function steepAngle(q){return Math.atan(steepest(q))*180/Math.PI;}

const trackFail=(key,params={})=>{throw{key:'track.'+key,params};};
/* A track as a file or the browser has it → {name, width, wall, parts}: {kind: 'line', length, rise, ease} | {kind: 'turn', to:
   'left' | 'right', radius, angle, rise, bank, ease} | {kind: 'wave', length, height, count} | {kind: 'slant', to, radius, slant, approach}: half a turn that
   lies on one slope as a whole, with an approach at each end that bends up to it and back to the level | {kind: 'sway', to, length, shift}:
   to one side and back | {kind: 'lane', length}: the lane change, which counts as a level straight here. Any of them may have a
   color. lanes: how many lie side by side. rise: how much higher it ends;
   ease: way over which it starts to climb or lean, and stops; bank: leaning towards the inside. What cannot be used is thrown
   as {key, params}: nothing is left out or guessed, the user would be shown the results of another track. version: of the
   file it comes from; the first had no heights. */
export function cleanTrack(raw,version=TRACK_SCHEMA){
  const flat=version===1;
  const o=raw&&typeof raw==='object'?raw:{},num=(v,k,at,name=k)=>{const[lo,hi]=TRACK_LIMITS[k];if(typeof v!=='number'||!(v>=lo&&v<=hi))trackFail(at?'badPart':'badValue',{0:at,1:lo,2:hi,key:'track.'+name});return v;};
  if(!Array.isArray(o.parts)||!o.parts.length||o.parts.length>TRACK_LIMITS.parts[1])trackFail('badParts',{0:TRACK_LIMITS.parts[1]});
  const parts=o.parts.map((q,i)=>{
    const get=(...keys)=>Object.fromEntries(keys.map(k=>[k,num(q[k],k,i+1)])),climb=(...keys)=>flat?{...Object.fromEntries(keys.map(k=>[k,0])),ease:TRACK_FIRST.ease}:get(...keys,'ease');
    const later=!flat&&version>3,part=q?.kind==='line'?{kind:'line',...get('length'),...climb('rise')}:q?.kind==='turn'&&(q.to==='left'||q.to==='right')?{kind:'turn',to:q.to,...get('radius','angle'),...climb('rise','bank')}
      :q?.kind==='wave'&&!flat?{kind:'wave',...get('length','height','count')}:q?.kind==='slant'&&!flat&&(q.to==='left'||q.to==='right')?{kind:'slant',to:q.to,...get('radius','slant','approach')}:later&&q?.kind==='sway'&&(q.to==='left'||q.to==='right')?{kind:'sway',to:q.to,length:num(q.length,'sway',i+1,'length'),...get('shift')}:later&&q?.kind==='lane'?{kind:'lane',...get('length')}:trackFail('badKind',{0:i+1});
    if(part.kind==='wave')part.count=Math.round(part.count);
    if(steepest(part)>TRACK_LIMITS.grade+1e-9)trackFail('tooSteep',{0:i+1,1:Math.round(Math.atan(TRACK_LIMITS.grade)*180/Math.PI)});
    if(q.color!==undefined){if(!Object.hasOwn(TRACK_COLORS,q.color))trackFail('badColor',{0:i+1});part.color=q.color;}
    return part;
  });
  if(parts.reduce((n,q)=>n+partLength(q),0)>TRACK_LIMITS.all[1])trackFail('tooLong',{0:TRACK_LIMITS.all[1]/1000});
  const lanes=o.lanes===undefined?TRACK_FIRST.lanes:o.lanes;if(!TRACK_LANES.includes(lanes))trackFail('badValue',{0:0,1:TRACK_LANES[0],2:TRACK_LANES.at(-1),key:'track.lanes'});
  return{name:typeof o.name==='string'?o.name.trim().slice(0,60):'',width:num(o.width,'width'),wall:num(o.wall,'wall'),lanes,parts};
}
export function trackFile(track){return{format:TRACK_FORMAT,schemaVersion:TRACK_SCHEMA,app:'Open Jig Studio',track};}
export function isTrackFile(data){return data?.format===TRACK_FORMAT;}
export function readTrackFile(data){
  if(!isTrackFile(data))trackFail('notTrack');
  if(![1,2,3,4].includes(data.schemaVersion))trackFail(data.schemaVersion>TRACK_SCHEMA?'newer':'notTrack');
  return cleanTrack(data.track,data.schemaVersion);
}

/* ---------- geometry ----------
   It begins at 0, 0, 0 towards +y; a level straight is put before and after. s: way along the centre line on the plan; n:
   distance from it across the floor, > 0 on the right; h: height above the floor, square to it. A part that leans is lifted, so
   that its inner edge stays where it was. */
const LEAD=300,TAIL=600; // mm
const smooth=k=>k*k*(3-2*k);
/* {half: half the width, wall, length, ring: ends where it starts, from, to, turns: [{part: index in parts, dir: 1 left, −1 right, from, to}], legs: [{part, from,
   to}], frame(s, f): the lane at s, find(p, s, f): where a point is, at(s, n, h): [x, y, z], low: height of its lowest place}. */
export function layTrack(track){
  const legs=[],turns=[],half=track.width/2;let x=0,y=-LEAD,z=0,a=0,s=-LEAD;
  const add=(part,q,length)=>{
    if(q.kind==='slant'){const k=Math.tan(q.slant*Math.PI/180),n=q.approach,ramp=bend=>add(part,{kind:'line',bend,rise:bend*k*n/2},n);ramp(1);add(part,{kind:'turn',to:q.to,radius:q.radius,tan:k},q.radius*Math.PI);ramp(-1);return;}
    if(q.kind==='sway'){const{A,R}=swayOf(q),other=q.to==='left'?'right':'left',from=s;[[q.to,1],[other,2],[q.to,1]].forEach(([to,k])=>add(part,{kind:'turn',to,radius:R,sway:k},R*A*k));turns.push({part,dir:q.to==='left'?1:-1,R,angle:0,from,to:s});return;}
    const dir=q.kind==='turn'?q.to==='left'?1:-1:0,R=q.radius,g={part,s,length,dir,R,x,y,a,z,rise:q.rise||0,ease:q.ease?Math.min(q.ease,length/2):0,wave:q.kind==='wave'?q:null,bend:q.bend||0,tan:q.tan||0,side:!!q.bend||q.sway===1,bank:(q.bank||0)*dir*Math.PI/180,b0:0,b1:0};
    if(dir){g.cx=x-Math.cos(a)*dir*R;g.cy=y-Math.sin(a)*dir*R;a+=dir*length/R;x=g.cx+Math.cos(a)*dir*R;y=g.cy+Math.sin(a)*dir*R;
      // pieces of the same bend, one after the other, are one corner
      const last=turns.at(-1),angle=length/R*180/Math.PI,bank=q.bank||0;if(q.sway){/* one entry for all of it, above */}else if(last&&last.to===s&&last.dir===dir&&last.R===R&&last.bank===bank&&last.angle+angle<360.01){last.to=s+length;last.angle+=angle;}else turns.push({part,dir,R,angle,bank,from:s,to:s+length});}
    else{x-=Math.sin(a)*length;y+=Math.cos(a)*length;}
    const was=legs.at(-1);if(was&&was.bank&&was.bank===g.bank)was.b1=g.b0=g.bank; // stays leaning from one to the next
    legs.push(g);s+=length;z+=g.rise;
  };
  add(-1,{kind:'line'},LEAD);track.parts.forEach((q,i)=>add(i,q,partLength(q)));const length=s,first=track.parts[0];
  // A track that ends where it starts is a ring; the straight after it then stays on the first part.
  const ring=length>half*8&&Math.hypot(x,y,z)<half&&Math.cos(a)>0.99,tail=ring&&first.kind==='line'&&!first.rise?Math.min(TAIL,first.length):TAIL;add(-1,{kind:'line'},tail);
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
    else if(g.bend){const m=2*g.rise/n;dd=m/n;d=g.bend>0?m*k/n:m*(1-k/n);h+=g.bend>0?m*k*k/2/n:m*(k-k*k/2/n);if(g.bend<0)dd=-dd;}
    else if(g.tan){const o=k/g.R;h+=g.tan*g.R*Math.sin(o);d=g.tan*Math.cos(o);dd=-g.tan*Math.sin(o)/g.R;}
    else if(g.rise){const m=g.rise/(n-e);if(k<e){h+=m*k*k/2/e;d=m*k/e;dd=m/e;}else if(k>n-e){const r=n-k;h+=g.rise-m*r*r/2/e;d=m*r/e;dd=-m/e;}else{h+=m*(k-e/2);d=m;}}
    if(l!==k)dd=0;
    // lean: > 0 lifts the right side
    let b=g.bank,db=0,ddb=0;
    if(g.bank){
      const part=(k,from,sign)=>{b=from+(g.bank-from)*smooth(k);db=sign*(g.bank-from)*6*k*(1-k)/e;ddb=(g.bank-from)*(6-12*k)/e/e;};
      if(k<e&&g.b0!==g.bank)part(k/e,g.b0,1);else if(k>n-e&&g.b1!==g.bank)part((n-k)/e,g.b1,-1);
      const up=Math.sign(b)*half;h+=Math.abs(half*Math.sin(b));d+=up*Math.cos(b)*db;dd+=up*(Math.cos(b)*ddb-Math.sin(b)*db*db);
    }
    if(g.tan){b=g.dir*Math.acos(Math.min(1,Math.sqrt((1+d*d)/(1+g.tan*g.tan))));db=turn*d/Math.sqrt(1+d*d);} // the floor stays in one plane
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
  return{half,wall:track.wall,length,turns,legs:legs.map(g=>({part:g.part,side:g.side,from:g.s,to:g.s+g.length})),from:-LEAD,to:length+tail,ring,frame,find,at,low};
}
export const TRACK_ROOM=70; // mm: a floor lower than that over another leaves little room for a car, which may be so high

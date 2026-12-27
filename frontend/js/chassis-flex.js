// Open Jig Studio — the springs of a chassis cut in three, whose front and rear sections slide up and down on their own:
// their force, the travel they leave and how far the car sinks on them. Neither the page nor S is touched.
// The value of a section is how far it has gone up against the middle, mm: 0 where the springs hold it at its lower stop,
// which is where the chassis is drawn.
import { GRAVITY } from './motion.js';

const FLEX_GAP=0.05; // mm that a spring keeps before its windings touch
/* The springs of an end together: {spec, free, len: as they sit at 0, solid: mm, rate: N/mm, room: mm that they can still be
   pressed from 0, hi: the travel they leave of the one asked for}. */
export function flexSprings(end,table){
  const spec=table.coils.find(q=>q.key===end.spec)||table.coils[0],free=spec.free*end.cut,solid=spec.solid*end.cut,len=free-end.preload,room=Math.max(0,len-solid-FLEX_GAP);
  return{spec,free,len,solid,rate:spec.rate/end.cut*end.n,room,hi:Math.min(end.travel,room)};
}
// As a motion of motion.js, for the run: something that slides against one spring lying in its way.
export function flexModel(end,table){
  const{free,len,solid,rate,hi}=flexSprings(end,table),oil=table.oils.find(q=>q.key===end.grease)||table.oils[0];
  return{turn:false,tilt:false,angle:false,pivot:null,dir:[1,0],weight:null,inertia:0,c:oil.c*1e6,coils:[{id:null,spec:{free,solid,rate},ways:[{moving:'a',from:[0,0],fixed:[len,0]}]}],lo:0,hi,shut:{lo:null,hi:null},held:false};
}
// How far a section goes up when the car stands on it: grams is what its springs carry.
export function flexSag(end,table,grams){const{rate,hi}=flexSprings(end,table);return Math.min(hi,Math.max(0,grams*GRAVITY/1e6/rate-end.preload));}

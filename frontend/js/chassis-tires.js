// Open Jig Studio — tyres of a chassis whose axles are known: a built-in chassis, or a STEP model in
// which they were found. A tyre's place is the tread, the distance between the centres of the left and
// right tyres, as Tamiya gives it for each chassis: a built-in chassis brings its own (its pack settings,
// axles.tread), any other gets TIRE_TREAD. The shaft length does not place the tyres: wheels sit on their
// shafts in more than one way (the ME's front and rear treads differ on the same 60 mm shafts). The rules
// allow a range of tyre sizes and a car at most TIRE_WIDE wide. Touches no page: node loads it too.
import { MESH_UNIT } from './chassis-mesh.js';

export const TIRE_SIZES={tread:[40,97],d:[22,35],w:[8,26]}; // mm, tread, diameter and width, in steps of 0.1
export const TIRE_WIDE=105;  // mm, the widest a car may be: tread + tyre width, outer face to outer face
export const TIRE_TREAD=64;  // mm, the tread of a chassis that does not give one (most of Tamiya's have it)
const TIRE_FIRST={d:26,w:10};

// Settings as stored: {show, same, front, rear}, each end {tread, d, w}. A size out of range or of the
// wrong kind falls back to the first one, a tread to the chassis's (treads: {front, rear}, axleTreads()).
// With same, the rear tyre is the front one; each end keeps its tread. A tread is cut back until the
// car is no wider than TIRE_WIDE.
export function tireSettings(saved,treads={front:TIRE_TREAD,rear:TIRE_TREAD}){
  const s=saved&&typeof saved==='object'?saved:{},same=s.same!==false;
  const end=(e,tread,size)=>{
    const o=e&&typeof e==='object'?e:{};
    const v=(k,first)=>{const[lo,hi]=TIRE_SIZES[k],x=o[k];return Number.isFinite(x)&&x>=lo&&x<=hi?Math.round(x*10)/10:first;};
    const{d,w}=size||{d:v('d',TIRE_FIRST.d),w:v('w',TIRE_FIRST.w)};
    return{tread:Math.min(v('tread',tread),Math.round((TIRE_WIDE-w)*10)/10),d,w};
  };
  const front=end(s.front,treads.front);
  return{show:s.show!==false,same,front,rear:end(s.rear,treads.rear,same?front:null)};
}
// The settings on another chassis: its treads, the tyres kept.
export function tireTreads(settings,treads){
  const{front,rear}=settings;
  return tireSettings({...settings,front:{...front,tread:treads.front},rear:{...rear,tread:treads.rear}},treads);
}
// A value typed in a field, kept in range in steps of 0.1; null when it is no number.
export function tireValue(key,text){
  const v=Number(text);
  if(!TIRE_SIZES[key]||String(text).trim()===''||!Number.isFinite(v))return null;
  const[lo,hi]=TIRE_SIZES[key];
  return Math.min(hi,Math.max(lo,Math.round(v*10)/10));
}
// The two axles of a chassis, front first, a wheelbase apart about its origin; z: height of their
// centres (mm). part: id of the part of the 3D model each one belongs to. treads: {front, rear} of a
// built-in chassis, kept on each axle as tread. None without both.
export function axlePair(wheelbase,z,front,rear,treads=null){
  if(wheelbase===null||z===null)return[];
  const at=(y,part,tread)=>treads?{y,z,part,tread}:{y,z,part};
  return[at(wheelbase/2,front,treads&&treads.front),at(-wheelbase/2,rear,treads&&treads.rear)];
}
// The treads of the axles of a chassis, the one with y ≥ 0 the front: TIRE_TREAD where it gives none.
export function axleTreads(axles){
  const of=front=>{const a=axles.find(a=>(a.y>=0)===front);return a&&Number.isFinite(a.tread)?a.tread:TIRE_TREAD;};
  return{front:of(true),rear:of(false)};
}
// The axles of a model turned over (chassis-mesh.js turnModelOver); depth in mesh units, as there.
export function turnAxlesOver(axles,depth){
  return Number.isFinite(depth)?axles.map(a=>({...a,z:Math.round((depth*MESH_UNIT-a.z)*100)/100+0})):axles;
}
// Which end gets the front settings: a built-in chassis knows its front; a STEP model does not, so its
// front is the end facing the front of the board (+y) once turned (at 90° or 270°, the file's own).
// -1: the axle with y < 0 is the front one.
export function tireFacing(pack,rot){
  return !pack&&Math.cos(rot*Math.PI/180)<-1e-9?-1:1;
}
// Where the tyres are, in chassis coordinates (mm): two on each axle, a tread apart, the front settings on the axle
// with y ≥ 0 (y ≤ 0 when facing is -1). x, y, z: centre; w: width across the car; d: diameter. None
// while they are switched off.
export function tirePlaces(axles,settings,facing=1){
  if(!settings.show)return[];
  return axles.flatMap(a=>{
    const end=a.y*facing>=0?settings.front:settings.rear,x=end.tread/2;
    return[-x,x].map(cx=>({x:cx,y:a.y,z:a.z,w:end.w,d:end.d,part:a.part}));
  });
}

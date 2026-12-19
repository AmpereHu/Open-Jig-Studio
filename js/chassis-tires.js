// Open Jig Studio — tyres of a chassis whose axles are known: a built-in chassis, or a STEP model in
// which they were found. The rules allow two shaft lengths and a range of tyre sizes; a tyre sits on
// the end of its shaft, outer face flush with it. Touches no page: node loads it too.
import { MESH_UNIT } from './chassis-mesh.js';

export const TIRE_AXLES=[60,72];             // mm, shaft lengths
export const TIRE_SIZES={d:[22,35],w:[8,26]}; // mm, diameter and width, in steps of 0.1
const TIRE_FIRST={axle:60,d:26,w:10};

// Settings as stored: {show, same, front, rear}, each end {axle, d, w}. A value out of range or of the
// wrong kind falls back to the first one. With same, the rear tyres are the front ones.
export function tireSettings(saved){
  const s=saved&&typeof saved==='object'?saved:{};
  const end=e=>{
    const o=e&&typeof e==='object'?e:{};
    const size=k=>{const[lo,hi]=TIRE_SIZES[k],v=o[k];return Number.isFinite(v)&&v>=lo&&v<=hi?Math.round(v*10)/10:TIRE_FIRST[k];};
    return{axle:TIRE_AXLES.includes(o.axle)?o.axle:TIRE_FIRST.axle,d:size('d'),w:size('w')};
  };
  const same=s.same!==false,front=end(s.front);
  return{show:s.show!==false,same,front,rear:same?{...front}:end(s.rear)};
}
// A value typed in a field, kept in range in steps of 0.1; null when it is no number, or no shaft length.
export function tireValue(key,text){
  const v=Number(text);
  if(key==='axle')return TIRE_AXLES.includes(v)?v:null;
  if(String(text).trim()===''||!Number.isFinite(v))return null;
  const[lo,hi]=TIRE_SIZES[key];
  return Math.min(hi,Math.max(lo,Math.round(v*10)/10));
}
// The two axles of a chassis, front first, a wheelbase apart about its origin; z: height of their
// centres (mm). part: id of the part of the 3D model each one belongs to. None without both.
export function axlePair(wheelbase,z,front,rear){
  return wheelbase===null||z===null?[]:[{y:wheelbase/2,z,part:front},{y:-wheelbase/2,z,part:rear}];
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
// Where the tyres are, in chassis coordinates (mm): two on each axle, the front settings on the axle
// with y ≥ 0 (y ≤ 0 when facing is -1). x, y, z: centre; w: width across the car; d: diameter. None
// while they are switched off.
export function tirePlaces(axles,settings,facing=1){
  if(!settings.show)return[];
  return axles.flatMap(a=>{
    const end=a.y*facing>=0?settings.front:settings.rear,x=(end.axle-end.w)/2;
    return[-x,x].map(cx=>({x:cx,y:a.y,z:a.z,w:end.w,d:end.d,part:a.part}));
  });
}

// Open Jig Studio — what the cornering simulation starts from: grip of the tyres, faces of the rollers, and the check of
// what a project file says about them. Does not touch the page.
// No measured figure of these was found (2026-12): the order of the tyres is what players report, the lane width and the
// height of the walls are Tamiya's (corner-track.js), everything else is an estimate and shown as one.
export const TIRE_GRIPS={soft:1.1,sponge:1,normal:0.85,hard:0.7,superhard:0.55,lowfric:0.4}; // friction coefficient on the track
// bounce: speed after an impact / before; drag: force along the wall / force against it
export const ROLLER_FACES={rubber:{bounce:0.3,drag:0.06},plastic:{bounce:0.45,drag:0.01},alu:{bounce:0.5,drag:0.03},low:{bounce:0.45,drag:0.01}};
export const FACE_FIRST='plastic';
export const CORNER_LIMITS={load:[20,300],speed:[1,15],grip:[0.1,2],bounce:[0,0.9],drag:[0,0.3]};
// How far a value may be off, as a part of it: one the user measured, one picked from a list.
export const SPREAD={own:0.1,listed:0.2};

const within=(v,k)=>typeof v==='number'&&Number.isFinite(v)&&v>=CORNER_LIMITS[k][0]&&v<=CORNER_LIMITS[k][1]?v:null;
// {front, rear: g on each axle, speed: m/s, tires: {front, rear: {kind, grip}}}. null: not filled in; a grip of null
// is that of the kind.
export function cleanCorner(raw){
  const o=raw&&typeof raw==='object'?raw:{},tire=v=>({kind:Object.hasOwn(TIRE_GRIPS,v?.kind)?v.kind:'normal',grip:within(v?.grip,'grip')});
  return{front:within(o.front,'load'),rear:within(o.rear,'load'),speed:within(o.speed,'speed'),tires:{front:tire(o.tires?.front),rear:tire(o.tires?.rear)}};
}
// The fields of a roller that belong here, those that are not as they come only: {face, bounce, drag}.
export function cleanFace(raw){
  const out={};if(Object.hasOwn(ROLLER_FACES,raw?.face)&&raw.face!==FACE_FIRST)out.face=raw.face;
  ['bounce','drag'].forEach(k=>{const v=within(raw?.[k],k);if(v!==null)out[k]=v;});
  return out;
}
// What a roller has at its rim: {kind, bounce, drag, own: {bounce, drag}: whether the user gave the value}.
export function faceOf(r){
  const kind=r.face||FACE_FIRST,from=ROLLER_FACES[kind];
  return{kind,bounce:r.bounce??from.bounce,drag:r.drag??from.drag,own:{bounce:r.bounce!==undefined,drag:r.drag!==undefined}};
}
export function gripOf(tire){return tire.grip??TIRE_GRIPS[tire.kind];}

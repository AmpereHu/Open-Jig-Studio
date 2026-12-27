// Open Jig Studio — what the cornering simulation starts from: grip and bounce of the tyres, pull of the motor, faces of
// the rollers, and the check of what a project file says about them. Does not touch the page.
// The lane width and the height of the walls are Tamiya's (corner-track.js). Grip and bounce of the standard, hard, super hard and
// low friction tyres are as one player measured them on a clean track (2024); soft and sponge ones are scaled to these. Everything else is an estimate; all of it is shown as one.
export const TIRE_GRIPS={soft:0.92,sponge:0.84,normal:0.71,hard:0.45,superhard:0.52,lowfric:0.35}; // friction coefficient on the track
export const TIRE_BOUNCE={soft:0.59,sponge:0.41,normal:0.65,hard:0.59,superhard:0.58,lowfric:0.68}; // speed after an impact / before
export const PULL=1.5; // N: what the motor gives at standstill
// bounce: as above; drag: force along the wall / force against it while it rolls; slide: the same across, where it cannot roll
export const ROLLER_FACES={rubber:{bounce:0.3,drag:0.06,slide:0.8},plastic:{bounce:0.45,drag:0.01,slide:0.25},alu:{bounce:0.5,drag:0.03,slide:0.2},low:{bounce:0.45,drag:0.01,slide:0.12}};
export const FACE_FIRST='plastic';
export const CORNER_LIMITS={load:[20,300],speed:[1,15],grip:[0.1,2],bounce:[0,0.9],drag:[0,0.3],slide:[0,1.5],thrust:[-10,10],height:[5,60],pull:[0.2,10]};
// How far a value may be off, as a part of it: one the user measured, one picked from a list.
export const SPREAD={own:0.1,listed:0.2};

const within=(v,k)=>typeof v==='number'&&Number.isFinite(v)&&v>=CORNER_LIMITS[k][0]&&v<=CORNER_LIMITS[k][1]?v:null;
// {front, rear: g on each axle, height: mm from the floor to the middle of mass, speed: m/s, pull: N, tires: {front, rear:
// {kind, grip, bounce}}}. null: not filled in; a pull, grip or bounce of null is the estimate.
export function cleanCorner(raw){
  const o=raw&&typeof raw==='object'?raw:{},tire=v=>({kind:Object.hasOwn(TIRE_GRIPS,v?.kind)?v.kind:'normal',grip:within(v?.grip,'grip'),bounce:within(v?.bounce,'bounce')});
  return{front:within(o.front,'load'),rear:within(o.rear,'load'),height:within(o.height,'height'),pull:within(o.pull,'pull'),speed:within(o.speed,'speed'),tires:{front:tire(o.tires?.front),rear:tire(o.tires?.rear)}};
}
// The fields of a roller that belong here, those that are not as they come only: {face, bounce, drag, slide, thrust: degrees
// that its front edge is lower}.
export function cleanFace(raw){
  const out={};if(Object.hasOwn(ROLLER_FACES,raw?.face)&&raw.face!==FACE_FIRST)out.face=raw.face;
  ['bounce','drag','slide','thrust'].forEach(k=>{const v=within(raw?.[k],k);if(v!==null&&(v||k!=='thrust'))out[k]=v;});
  return out;
}
// What a roller has at its rim: {kind, bounce, drag, slide, own: {bounce, drag, slide}: whether the user gave the value}.
export function faceOf(r){
  const kind=r.face||FACE_FIRST,from=ROLLER_FACES[kind];
  return{kind,bounce:r.bounce??from.bounce,drag:r.drag??from.drag,slide:r.slide??from.slide,own:{bounce:r.bounce!==undefined,drag:r.drag!==undefined,slide:r.slide!==undefined}};
}
export function gripOf(tire){return tire.grip??TIRE_GRIPS[tire.kind];}
export function reboundOf(tire){return tire.bounce??TIRE_BOUNCE[tire.kind];}

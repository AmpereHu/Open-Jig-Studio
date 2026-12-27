// Open Jig Studio — plane cuts of a chassis imported from STEP.
// A cut is {dir, tilt, at, keep} in the coordinates of the chassis, so it moves along with it:
//   dir   'y' across the body, 'x' along it, 'z' level: the axis the plane is square to
//   tilt  degrees the plane of 'x' and 'y' is turned about the upright axis
//   at    mm from the origin along that axis
//   keep  1 keeps the side the axis points to, -1 the other one, 0 both: the chassis is sawn there (chassis-saw.js)
//   lean  of a saw cut only: degrees the plane of 'x' and 'y' leans from upright, about its line at Z 0; part: the only
//         part it goes through
// All but the functions for one plane take cuts without keep 0 (trimsOf()).
// The imported model is never changed: the cuts are applied to it again whenever one of them changes.
import { MESH_UNIT, fillMap } from './chassis-mesh.js';
import { planOutline } from './chassis-step.js';
import { D2R } from './state.js';

export const CUT_MAX=8,CUT_TILT=60;
export const SECTION={inset:0.2,half:0.1,wait:150}; // mm into the face, mm half the slice, ms before a preview
const CUT_NUDGE=0.0137; // of a mesh unit; corners lie on whole units, so none lies on a plane

export function cutNormal({dir,tilt,lean=0}){
  const c=Math.cos(tilt*D2R),s=Math.sin(tilt*D2R);if(dir==='z')return[0,0,1];
  const flat=dir==='x'?[c,s,0]:[-s,c,0];if(!lean)return flat;
  const k=Math.cos(lean*D2R);return[flat[0]*k,flat[1]*k,Math.sin(lean*D2R)];
}
// How far the plane is from the origin, along its normal.
const cutLevel=({at,lean})=>lean?at*Math.cos(lean*D2R):at;
// Where the meshes start and end (mm) along a direction.
function spanAlong(meshes,n){
  let lo=Infinity,hi=-Infinity;
  for(const{xyz}of meshes)for(let i=0;i<xyz.length;i+=3){const d=n[0]*xyz[i]+n[1]*xyz[i+1]+n[2]*xyz[i+2];if(d<lo)lo=d;if(d>hi)hi=d;}
  return[lo*MESH_UNIT,hi*MESH_UNIT];
}
// Smallest and largest place (mm) at which the plane meets the parts.
export function cutRange(parts,cut){return spanAlong(parts.map(p=>p.mesh),cutNormal({...cut,lean:0}));}
// Corners of the plane, a little larger than the parts.
export function cutCorners(parts,cut){
  const meshes=parts.map(p=>p.mesh),n=cutNormal(cut),level=cut.dir==='z',flat=cutNormal({...cut,lean:0}),u=level?[1,0,0]:[-flat[1],flat[0],0],v=level?[0,1,0]:cut.lean?[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]]:[0,0,1];
  const[a,b]=spanAlong(meshes,u),[c,d]=spanAlong(meshes,v),M=4;
  return[[a-M,c-M],[b+M,c-M],[b+M,d+M],[a-M,d+M]].map(([p,q])=>n.map((w,k)=>w*cutLevel(cut)+u[k]*p+v[k]*q));
}
// The same cut on the chassis turned over (see turnModelOver).
export function turnCutOver(cut,depth){
  const keep=cut.keep&&-cut.keep;if(cut.dir==='z')return{...cut,at:depth*MESH_UNIT-cut.at,keep};
  const at=cut.lean?cut.at-Math.tan(cut.lean*D2R)*depth*MESH_UNIT:cut.at; // its line at the other face
  return cut.dir==='x'?{...cut,tilt:-cut.tilt,at:-at,keep}:{...cut,tilt:-cut.tilt,at,...cut.lean?{lean:-cut.lean}:{}};
}

/* ---------- model ----------
   Each part is cut on its own and closed again: the edges left by the plane are filled by the
   even-odd rule. caps marks the triangles that close a part. */
export function cutMesh(mesh,cuts){
  return cuts.length?cuts.reduce(cutOnce,mesh):mesh;
}
function cutOnce(mesh,cut){
  const n=cutNormal(cut).map(v=>v*cut.keep),d=(cutLevel(cut)/MESH_UNIT+CUT_NUDGE)*cut.keep,{xyz,tri}=mesh,parts=mesh.parts||[0];
  const count=xyz.length/3,side=new Float64Array(count);
  for(let i=0;i<count;i++)side[i]=n[0]*xyz[3*i]+n[1]*xyz[3*i+1]+n[2]*xyz[3*i+2]-d;
  const outXyz=[],outTri=[],outCaps=[],outParts=[],moved=new Int32Array(count).fill(-1);
  const add=(x,y,z)=>{outXyz.push(Math.round(x),Math.round(y),Math.round(z));return outXyz.length/3-1;};
  const keepCorner=i=>moved[i]<0?moved[i]=add(xyz[3*i],xyz[3*i+1],xyz[3*i+2]):moved[i];
  // the plane seen from the side cut away
  const out=n.map(v=>-v),a=Math.abs(out[2])>0.5?[1,0,0]:[0,0,1],dot=(p,q)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2];
  const cross=(p,q)=>[p[1]*q[2]-p[2]*q[1],p[2]*q[0]-p[0]*q[2],p[0]*q[1]-p[1]*q[0]],e1=cross(a,out),e2=cross(out,e1);
  parts.forEach((from,k)=>{
    const to=k+1<parts.length?parts[k+1]:tri.length,segments=[],born=new Map(),start=outTri.length;
    const between=(i,j)=>{ // where the edge from i to j meets the plane
      if(i>j)[i,j]=[j,i];
      const key=i*count+j;
      if(!born.has(key)){
        const t=side[i]/(side[i]-side[j]),p=[0,1,2].map(c=>xyz[3*i+c]+(xyz[3*j+c]-xyz[3*i+c])*t);
        born.set(key,{p,id:add(...p)});
      }
      return born.get(key);
    };
    for(let f=from;f<to;f+=3){
      const c=[tri[f],tri[f+1],tri[f+2]],inside=c.map(i=>side[i]>=0),cap=mesh.caps?mesh.caps[f/3]:0;
      if(!inside.some(Boolean))continue;
      if(inside.every(Boolean)){outTri.push(...c.map(keepCorner));outCaps.push(cap);continue;}
      const ids=[],ends=[];
      for(let i=0;i<3;i++){
        const p=c[i],q=c[(i+1)%3];
        if(inside[i])ids.push(keepCorner(p));
        if(inside[i]!==inside[(i+1)%3]){const b=between(p,q);ids.push(b.id);ends.push(b.p);}
      }
      segments.push(ends.map(p=>[dot(p,e1),dot(p,e2),...p]));
      for(let i=1;i+1<ids.length;i++){outTri.push(ids[0],ids[i],ids[i+1]);outCaps.push(cap);}
    }
    for(const piece of fillMap([],{segments,same:0.5})){
      const ids=piece.map(p=>add(p[2],p[3],p[4]));
      outTri.push(ids[0],ids[1],ids[2],ids[0],ids[2],ids[3]);outCaps.push(1,1);
    }
    if(outTri.length>start)outParts.push(start);
  });
  return{...mesh,xyz:Int16Array.from(outXyz),tri:Uint32Array.from(outTri),caps:Uint8Array.from(outCaps),parts:outParts};
}

/* ---------- plan view ----------
   Each part is cut on its own. The outline is traced from the parts that count for the plan view: a cut
   can leave pieces that lie apart, the outline is the largest and rest holds the others. */
export function cutChassis(base,cuts){
  const{data}=base,parts=base.parts.map(p=>({...p,mesh:cutMesh(p.mesh,cuts)}));
  const planes=cuts.map(c=>({...c,n:cutNormal(c)})),free=[-Infinity,Infinity];
  const stays=([x,y],range)=>planes.every(({dir,n,at,keep})=>{
    const[lo,hi]=range||free;
    return dir==='z'?(keep>0?hi*MESH_UNIT>at:lo*MESH_UNIT<at):(n[0]*x+n[1]*y-at)*keep>=0;
  });
  const faces=[];
  for(const{mesh:{xyz,tri}}of parts.filter(p=>p.plan)){
    const corner=i=>[xyz[3*i]*MESH_UNIT,xyz[3*i+1]*MESH_UNIT];
    for(let f=0;f<tri.length;f+=3){
      const a=corner(tri[f]),b=corner(tri[f+1]),c=corner(tri[f+2]);
      if(Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))>1e-6)faces.push([[a,b,c]]);
    }
  }
  const found=faces.length?planOutline(faces):{outline:null,rest:[]},round=pts=>pts.map(p=>p.map(v=>Math.round(v*100)/100));
  return{...base,parts,stored:undefined,data:{...data,outline:round(found.outline||[]),rest:found.rest.map(round),
    holes:data.holes.filter((h,i)=>stays(h,base.holeZ?.[i])),
    slots:data.slots.filter((s,i)=>stays(s.a,base.slotZ?.[i])&&stays(s.b,base.slotZ?.[i]))
  }};
}

/* ---------- sections ----------
   An outline loop can follow the chassis at the face a plate is screwed onto: the section at the upper or
   the lower end of the screw holes under the plate, SECTION.inset into the chassis. */
// The faces of some screw holes (mm, chassis z): the upper end most of them share, and the lower end most
// of those share, as holeSides() picks them (chassis-step.js). idx: indices into base.holeZ, of the base
// and not of the cut part (cutChassis keeps holeZ whole). Without any under the plate: 0 and the depth of
// the chassis; a chassis without holes at all: the top and the bottom of the model ({model:true}).
export function faceHeights(base,idx){
  const ranges=idx.map(i=>base.holeZ?.[i]).filter(Boolean);
  if(!ranges.length&&!(base.holeZ&&base.holeZ.length)&&base.parts&&base.parts.length){
    const[lo,hi]=cutRange(base.parts,{dir:'z',tilt:0});
    return{top:hi,bottom:lo,count:0,model:true};
  }
  if(!ranges.length)return{top:0,bottom:(base.depth||0)*MESH_UNIT,count:0};
  const most=values=>{
    const n=new Map();for(const v of values)n.set(v,(n.get(v)||0)+1);
    return[...n].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0][0];
  };
  const hi=most(ranges.map(r=>r[1])),lo=most(ranges.filter(r=>Math.abs(r[1]-hi)<=6).map(r=>r[0])); // 6 units: 0.06 mm
  return{top:hi*MESH_UNIT,bottom:lo*MESH_UNIT,count:ranges.length};
}
// The rings (chassis mm, the largest first) of the section at height z, the cuts of the chassis applied
// first: the plan view of a slice 2·SECTION.half thick. null where the slice holds nothing, or less than
// planOutline() traces (10 mm across).
export function sectionAt(base,cuts,z){
  const slice=[{dir:'z',tilt:0,at:z-SECTION.half,keep:1},{dir:'z',tilt:0,at:z+SECTION.half,keep:-1}];
  let data;
  try{({data}=cutChassis(base,[...cuts,...slice]));}
  catch(e){if(e&&e.key==='chassisError.stepSize')return null;throw e;}
  return data.outline.length>=3?[data.outline,...data.rest]:null;
}

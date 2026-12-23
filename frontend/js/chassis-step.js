// Open Jig Studio — STEP import of a chassis.
// Reads a solid model (ISO 10303-21, boundary representation) and returns the data of a chassis
// file: the outline seen from above, the upright screw holes and slots, and the wheelbase.
// The outline is traced on a grid, so it is exact to about one cell; holes keep the numbers of the
// model. Nothing here touches the page: problems are thrown as {key, params}, worded by chassis.js.
import { CHASSIS_LIMITS } from './chassis-data.js';
import { MESH_UNIT, meshFaces } from './chassis-mesh.js';
import { polyArea } from './state.js';

const STEP_CELL=0.05;            // mm; grid of the outline, coarser when the model is large
const STEP_MAX_CELLS=4e6;
const STEP_MAX_FACES=200000;
const STEP_CHORD=0.01;           // mm; largest gap between an arc and its segments
export const STEP_SECTORS=24;           // curved faces are cut into strips of 360°/24
const STEP_HOLE_RADIUS=[0.5,2];  // mm; upright round holes in this range are screw holes
const STEP_SLOT_LENGTH=40;       // mm; farthest two half circles that still make one slot
const STEP_WHEELBASE=[60,120];   // mm; two parallel axle bores this far apart are the axles
const TURN=Math.PI*2;

export function isStepText(txt){return /^\s*ISO-10303-21\s*;/.test(txt.slice(0,200));}

/* ---------- file ----------
   A record is read when it is first asked for: {TYPE:[arguments]}, with several types when the
   instance combines them. References and numbers are both numbers, told apart by their place;
   lists are arrays, enumerations '.T.', strings start with a quote, $ and * are null. */
function stepRecords(txt){
  const raw=new Map(),byType=new Map(),end=/'[^']*'|\/\*[\s\S]*?\*\/|;/g;
  let start=0,m;
  while((m=end.exec(txt))){
    if(m[0]!==';')continue;
    const rec=txt.slice(start,m.index).replace(/^(?:\s|\/\*[\s\S]*?\*\/)+/,'');start=end.lastIndex;
    const head=/^#(\d+)\s*=\s*/.exec(rec);
    if(!head)continue;
    const id=+head[1],body=rec.slice(head[0].length);
    raw.set(id,body);
    const simple=/^[A-Z_0-9]+/.exec(body);
    for(const type of simple?[simple[0]]:body.replace(/'[^']*'/g,'').match(/[A-Z_][A-Z_0-9]*(?=\s*\()/g)||[]){
      if(byType.has(type))byType.get(type).push(id);else byType.set(type,[id]);
    }
  }
  const parsed=new Map();
  return{
    ids:type=>byType.get(type)||[],
    types:()=>[...byType.keys()],
    get(id){
      let rec=parsed.get(id);
      if(!rec){
        if(!raw.has(id))throw new Error('missing record #'+id);
        rec=parseStepRecord(raw.get(id));parsed.set(id,rec);
      }
      return rec;
    }
  };
}
function parseStepRecord(src){
  const token=/(?:\s|\/\*[\s\S]*?\*\/)*(?:('(?:[^']|'')*')|#(\d+)|([-+]?\d+\.?\d*(?:[eE][-+]?\d+)?)|(\.\w+\.)|([A-Za-z_]\w*)|("[^"]*")|([(),$*]))/y;
  const next=()=>{const m=token.exec(src);if(!m)throw new Error('syntax');return m;};
  const list=()=>{ // after the opening bracket
    const out=[];
    for(;;){
      const m=next();
      if(m[7]===')')return out;
      if(m[7]===',')continue;
      out.push(value(m));
    }
  };
  const value=m=>{
    if(m[2]!==undefined)return +m[2];
    if(m[3]!==undefined)return +m[3];
    if(m[7]==='(')return list();
    if(m[5]!==undefined){if(next()[7]!=='(')throw new Error('syntax');return{type:m[5],args:list()};}
    return m[1]??m[4]??m[6]??null;
  };
  const first=value(next()),rec={};
  for(const part of Array.isArray(first)?first:[first])if(part&&part.type)rec[part.type]=part.args;
  return rec;
}

/* ---------- vectors and placements ----------
   A placement {o,x,y,z} maps local coordinates to the space it is given in. */
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub3=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function unit3(a){const L=Math.hypot(a[0],a[1],a[2]);if(!(L>1e-12))throw new Error('zero direction');return[a[0]/L,a[1]/L,a[2]/L];}
const turnBy=(f,v)=>[0,1,2].map(i=>f.x[i]*v[0]+f.y[i]*v[1]+f.z[i]*v[2]);
const placeBy=(f,p)=>{const v=turnBy(f,p);return[f.o[0]+v[0],f.o[1]+v[1],f.o[2]+v[2]];};
const localTo=(f,p)=>{const d=sub3(p,f.o);return[dot3(d,f.x),dot3(d,f.y),dot3(d,f.z)];};
const STEP_WORLD={o:[0,0,0],x:[1,0,0],y:[0,1,0],z:[0,0,1]};
const inPlacement=(f,g)=>({o:placeBy(f,g.o),x:turnBy(f,g.x),y:turnBy(f,g.y),z:turnBy(f,g.z)});
function inversePlacement(f){
  const row=i=>[f.x[i],f.y[i],f.z[i]];
  return{o:localTo(f,[0,0,0]),x:row(0),y:row(1),z:row(2)};
}

/* ---------- geometry of one part ---------- */
function stepGeometry(file,scale,radian){
  const point=id=>file.get(id).CARTESIAN_POINT[1].map(v=>v*scale);
  const direction=id=>unit3(file.get(id).DIRECTION[1]);
  const vertex=id=>point(file.get(id).VERTEX_POINT[1]);
  const placement=id=>{
    const[,o,axis,ref]=file.get(id).AXIS2_PLACEMENT_3D,z=axis?direction(axis):[0,0,1];
    let x=ref?direction(ref):Math.abs(z[0])<0.9?[1,0,0]:[0,1,0];
    const k=dot3(x,z);x=unit3([x[0]-k*z[0],x[1]-k*z[1],x[2]-k*z[2]]);
    return{o:point(o),x,y:cross3(z,x),z};
  };
  const ellipse=(f,a,b,p,q,forward)=>{
    const angle=v=>{const l=localTo(f,v);return Math.atan2(l[1]/b,l[0]/a);};
    const closed=Math.hypot(...sub3(p,q))<1e-6,t0=angle(p);
    let sweep=closed?TURN:((angle(q)-t0)*(forward?1:-1)%TURN+TURN)%TURN;
    if(!forward)sweep=-sweep;
    const step=Math.min(Math.PI/12,2*Math.acos(Math.max(0,1-STEP_CHORD/Math.max(a,b))));
    const n=Math.min(720,Math.max(1,Math.ceil(Math.abs(sweep)/step))),out=[p];
    for(let i=1;i<n;i++){const t=t0+sweep*i/n;out.push(placeBy(f,[a*Math.cos(t),b*Math.sin(t),0]));}
    return[...out,q];
  };
  const splinePoints=rec=>{
    const whole=rec.B_SPLINE_CURVE_WITH_KNOTS,split=rec.B_SPLINE_CURVE;
    const[degree,ctrl]=split||whole.slice(1),[mults,knots]=split?whole:whole.slice(6);
    const w=rec.RATIONAL_B_SPLINE_CURVE?.[0],pts=ctrl.map((id,i)=>{const c=point(id),k=w?w[i]:1;return[c[0]*k,c[1]*k,c[2]*k,k];});
    const U=knots.flatMap((u,i)=>Array(mults[i]).fill(u)),at=(u,s)=>{ // de Boor in span s
      const d=pts.slice(s-degree,s+1);
      for(let r=1;r<=degree;r++)for(let j=degree;j>=r;j--){
        const i=j+s-degree,k=(u-U[i])/(U[i+degree-r+1]-U[i]);
        d[j]=d[j].map((v,c)=>v*k+d[j-1][c]*(1-k));
      }
      const[x,y,z,k]=d[degree];return[x/k,y/k,z/k];
    };
    const curve=[],steps=Math.max(4,degree*4);
    for(let s=degree;s<pts.length;s++)if(U[s+1]-U[s]>1e-12)for(let i=curve.length?1:0;i<=steps;i++)curve.push(at(U[s]+(U[s+1]-U[s])*i/steps,s));
    return curve;
  };
  const spline=(rec,p,q,forward)=>{
    const curve=splinePoints(rec);
    if(!forward)curve.reverse();
    // the edge may use only a part of its curve
    const nearest=v=>curve.reduce((best,c,i)=>{const d=Math.hypot(...sub3(c,v));return d<best.d-1e-9?{d,i}:best;},{d:Infinity,i:0}).i;
    const closed=Math.hypot(...sub3(p,q))<1e-6,a=closed?0:nearest(p);let b=closed?curve.length-1:nearest(q);
    const part=b>=a?curve.slice(a,b+1):[...curve.slice(a),...curve.slice(0,b+1)];
    return[p,...part.slice(1,-1),q];
  };
  const along=(id,p,q,forward)=>{ // points of a curve from p to q; an unknown curve is a straight line
    const c=file.get(id),first=c.SURFACE_CURVE||c.SEAM_CURVE||c.INTERSECTION_CURVE;
    if(first)return along(first[1],p,q,forward);
    if(c.TRIMMED_CURVE)return along(c.TRIMMED_CURVE[1],p,q,forward===(c.TRIMMED_CURVE[4]!=='.F.'));
    if(c.CIRCLE){const r=c.CIRCLE[2]*scale;return ellipse(placement(c.CIRCLE[1]),r,r,p,q,forward);}
    if(c.ELLIPSE)return ellipse(placement(c.ELLIPSE[1]),c.ELLIPSE[2]*scale,c.ELLIPSE[3]*scale,p,q,forward);
    if(c.B_SPLINE_CURVE_WITH_KNOTS)return spline(c,p,q,forward);
    if(c.POLYLINE){const pts=c.POLYLINE[1].map(point);return forward?pts:pts.reverse();}
    return[p,q];
  };
  const whole=id=>{ // the curve itself, for the profile of a swept face
    const c=file.get(id),first=(c.SURFACE_CURVE||c.SEAM_CURVE||c.INTERSECTION_CURVE||c.TRIMMED_CURVE)?.[1],oval=c.CIRCLE||c.ELLIPSE;
    if(first)return whole(first);
    if(c.B_SPLINE_CURVE_WITH_KNOTS)return splinePoints(c);
    if(!oval)return null;
    const f=placement(oval[1]),a=oval[2]*scale,b=c.ELLIPSE?oval[3]*scale:a,start=placeBy(f,[a,0,0]);
    return ellipse(f,a,b,start,start,true);
  };
  const edges=new Map();
  const edge=id=>{
    if(!edges.has(id)){const[,a,b,curve,sense]=file.get(id).EDGE_CURVE;edges.set(id,along(curve,vertex(a),vertex(b),sense!=='.F.'));}
    return edges.get(id);
  };
  const loop=id=>{
    const l=file.get(id);
    if(l.POLY_LOOP)return l.POLY_LOOP[1].map(point);
    if(!l.EDGE_LOOP)return[]; // a single vertex, such as the tip of a cone
    return l.EDGE_LOOP[1].flatMap(oid=>{
      const[,,,eid,sense]=file.get(oid).ORIENTED_EDGE,pts=edge(eid);
      return sense==='.F.'?pts.slice(1).reverse():pts.slice(0,-1);
    });
  };
  const face=id=>{
    const rec=file.get(id),[,bounds,surface,sense]=rec.ADVANCED_FACE||rec.FACE_SURFACE;
    const s=file.get(surface),round=s.CYLINDRICAL_SURFACE||s.CONICAL_SURFACE,ball=s.TOROIDAL_SURFACE||s.SPHERICAL_SURFACE;
    const swept=s.SURFACE_OF_LINEAR_EXTRUSION,profile=swept&&whole(swept[1]);
    return{
      loops:bounds.map(b=>{
        const r=file.get(b),[,lid,keep]=r.FACE_OUTER_BOUND||r.FACE_BOUND,pts=loop(lid);
        return keep==='.F.'?pts.reverse():pts;
      }).filter(l=>l.length>1),
      round:round?{f:placement(round[1]),r:round[2]*scale,slope:s.CONICAL_SURFACE?Math.tan(round[3]*radian):0}:null,
      // a torus, or a sphere as a torus without a hole
      ball:ball?{f:placement(ball[1]),r:ball.at(s.TOROIDAL_SURFACE?3:2)*scale,ring:s.TOROIDAL_SURFACE?ball[2]*scale:0}:null,
      swept:profile?{dir:direction(file.get(swept[2]).VECTOR[1]),profile}:null, // a curve moved along a line
      hollow:sense==='.F.' // the material is outside the cylinder
    };
  };
  return{placement,face};
}

/* ---------- assembly ----------
   Parts are representations joined by placements. Two representations related without a placement
   are the same part. Returns every face in the coordinates of the whole model. */
function stepFaces(file){
  if(!file.ids('ADVANCED_FACE').length&&!file.ids('FACE_SURFACE').length)throw{key:'chassisError.stepNoSolid'};
  const scale=stepUnit(file,'LENGTH_UNIT',1000);
  if(!scale)throw{key:'chassisError.stepUnits'};
  const geo=stepGeometry(file,scale,stepUnit(file,'PLANE_ANGLE_UNIT',1)||1);
  const reps=new Map(),same=new Map(),children=new Map(),placed=new Set();
  for(const type of file.types())if(type.endsWith('REPRESENTATION'))for(const id of file.ids(type)){
    const args=file.get(id)[type],items=args&&args[1];
    if(Array.isArray(items)&&!reps.has(id))reps.set(id,items);
  }
  const add=(map,k,v)=>{if(map.has(k))map.get(k).push(v);else map.set(k,[v]);};
  for(const id of file.ids('SHAPE_REPRESENTATION_RELATIONSHIP')){
    const rec=file.get(id);if(rec.REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION)continue;
    const[,,a,b]=rec.REPRESENTATION_RELATIONSHIP||rec.SHAPE_REPRESENTATION_RELATIONSHIP;
    add(same,a,b);add(same,b,a);
  }
  // the product structure says which of two related representations is the part; files differ in the order
  const shapeOf=new Map();
  for(const id of file.ids('SHAPE_DEFINITION_REPRESENTATION')){
    const[def,rep]=file.get(id).SHAPE_DEFINITION_REPRESENTATION,of=file.get(def).PRODUCT_DEFINITION_SHAPE;
    if(of)shapeOf.set(of[2],rep);
  }
  for(const id of file.ids('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION')){
    const[relId,shapeId]=file.get(id).CONTEXT_DEPENDENT_SHAPE_REPRESENTATION,rel=file.get(relId);
    const[,,repA,repB]=rel.REPRESENTATION_RELATIONSHIP,[,,itemA,itemB]=file.get(rel.REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION[0]).ITEM_DEFINED_TRANSFORMATION;
    const use=file.get(file.get(shapeId).PRODUCT_DEFINITION_SHAPE[2]).NEXT_ASSEMBLY_USAGE_OCCURRENCE;
    const partFirst=!use||shapeOf.get(use[4])!==repB,[part,whole]=partFirst?[repA,repB]:[repB,repA];
    let[inPart,inWhole]=partFirst?[itemA,itemB]:[itemB,itemA];
    if(!(reps.get(part)||[]).includes(inPart)&&(reps.get(part)||[]).includes(inWhole))[inPart,inWhole]=[inWhole,inPart];
    placed.add(part);
    add(children,whole,{part,at:inPlacement(geo.placement(inWhole),inversePlacement(geo.placement(inPart)))});
  }
  for(const id of file.ids('REPRESENTATION_MAP'))placed.add(file.get(id).REPRESENTATION_MAP[1]);
  const group=id=>{const seen=new Set([id]);for(const r of seen)for(const s of same.get(r)||[])seen.add(s);return[...seen];};
  const faces=[],local=new Map();let part=0;
  const shell=(id,at)=>{
    const s=file.get(id);
    if(s.ORIENTED_CLOSED_SHELL)return shell(s.ORIENTED_CLOSED_SHELL[2],at);
    part++;
    for(const fid of (s.CLOSED_SHELL||s.OPEN_SHELL)[1]){
      if(!local.has(fid))local.set(fid,geo.face(fid));
      const f=local.get(fid);
      if(faces.length>=STEP_MAX_FACES)throw{key:'chassisError.stepHeavy',params:{0:STEP_MAX_FACES}};
      const move=surface=>surface&&{...surface,f:inPlacement(at,surface.f)};
      faces.push({loops:f.loops.map(l=>l.map(p=>placeBy(at,p))),round:move(f.round),ball:move(f.ball),
        swept:f.swept&&{dir:turnBy(at,f.swept.dir),profile:f.swept.profile.map(p=>placeBy(at,p))},hollow:f.hollow,part});
    }
  };
  const walk=(id,at,path)=>{
    const ids=group(id);
    if(ids.some(r=>path.includes(r)))return; // a part that contains itself
    const inside=[...path,...ids];
    for(const r of ids){
      for(const item of reps.get(r)||[]){
        const rec=file.get(item),solid=rec.MANIFOLD_SOLID_BREP||rec.BREP_WITH_VOIDS||rec.FACETED_BREP;
        if(solid)shell(solid[1],at);
        else if(rec.SHELL_BASED_SURFACE_MODEL)rec.SHELL_BASED_SURFACE_MODEL[1].forEach(s=>shell(s,at));
        else if(rec.MAPPED_ITEM){
          const[from,rep]=file.get(rec.MAPPED_ITEM[1]).REPRESENTATION_MAP;
          walk(rep,inPlacement(at,inPlacement(geo.placement(rec.MAPPED_ITEM[2]),inversePlacement(geo.placement(from)))),inside);
        }
      }
      for(const c of children.get(r)||[])walk(c.part,inPlacement(at,c.at),inside);
    }
  };
  const done=new Set();
  for(const id of reps.keys()){
    const ids=group(id);
    if(done.has(id)||ids.some(r=>placed.has(r)))continue;
    ids.forEach(r=>done.add(r));walk(id,STEP_WORLD,[]);
  }
  return faces;
}
// Millimetres or radians per unit of the file; null when it states none or several.
function stepUnit(file,kind,si){
  const PREFIX={MILLI:1e-3,CENTI:1e-2,DECI:0.1,MICRO:1e-6,KILO:1e3};
  const factor=id=>{
    const u=file.get(id);
    if(u.SI_UNIT)return(u.SI_UNIT[0]?PREFIX[u.SI_UNIT[0].slice(1,-1)]:1)*si;
    const m=file.get(u.CONVERSION_BASED_UNIT[1]),[value,base]=Object.values(m).find(a=>a.length>1);
    return(typeof value==='number'?value:value.args[0])*factor(base);
  };
  const found=new Set();
  for(const id of file.ids('GLOBAL_UNIT_ASSIGNED_CONTEXT'))for(const u of file.get(id).GLOBAL_UNIT_ASSIGNED_CONTEXT[0])
    if(file.get(u)[kind])found.add(+Number(factor(u)).toPrecision(9));
  const[only]=found;
  return found.size===1&&only>0?only:null;
}

/* ---------- plan view ---------- */
// A loop on a turned surface as [angle round the axis, second coordinate], the angle running on past
// 360°. The last point is the first one again, one or more turns on when the loop goes all the way
// round. On the axis itself the angle changes at once.
function unrollLoop(loop,f,second,tube){
  const pts=loop.map(p=>{const[x,y,h]=localTo(f,p),q=Math.hypot(x,y);return[q>1e-6?Math.atan2(y,x):null,second(q,h)];});
  const start=pts.findIndex(p=>p[0]!==null),out=[];
  if(start<0)return out;
  let prev=null,tip=null;
  for(let i=0;i<=pts.length;i++){
    let[a,b]=pts[(start+i)%pts.length];
    if(a===null){tip=b;out.push([prev[0],b]);continue;}
    if(prev){a+=Math.round((prev[0]-a)/TURN)*TURN;if(tube)b+=Math.round((prev[1]-b)/TURN)*TURN;}
    if(tip!==null){out.push([a,tip]);tip=null;}
    out.push(prev=[a,b]);
  }
  return out;
}
// Cylinder or cone: [angle, height]. A loop round the axis is closed over the tip of the cone, or
// over height 0, so that two of them leave the band between.
export function unrollFace({loops,round:{f,r,slope}}){
  const tip=slope?-r/slope:0;
  return loops.map(loop=>{
    const pts=unrollLoop(loop,f,(q,h)=>h),around=pts.length>0&&Math.abs(pts.at(-1)[0]-pts[0][0])>Math.PI;
    return{pts:around?[...pts,[pts.at(-1)[0],tip],[pts[0][0],tip]]:pts,around};
  });
}
// Torus or sphere: [angle, angle of the tube]. The face lies to the left of its loops; where they
// enclose the rest of the surface instead, the whole surface is added and the even-odd rule swaps the two.
export function unrollBall({loops,hollow,ball:{f,r,ring}}){
  const Q=Math.PI/2,out=[];let area=0;
  for(const loop of loops){
    const pts=unrollLoop(loop,f,(q,h)=>Math.atan2(h,q-ring),ring>0);
    if(!pts.length)continue;
    const[a0,b0]=pts[0],[a1,b1]=pts.at(-1);
    if(Math.abs(a1-a0)>Math.PI)pts.push([a1,-Q],[a0,-Q]);
    else if(Math.abs(b1-b0)>Math.PI)pts.push([0,b1],[0,b0]);
    area+=polyArea(pts)*(hollow?-1:1);out.push(pts);
  }
  if(area<-1e-6||(!ring&&area<1e-6))out.push([[0,-Q],[TURN,-Q],[TURN,ring?TURN-Q:Q],[0,ring?TURN-Q:Q]]);
  return out;
}
// Part of a polygon with lo <= coordinate k <= hi.
function clipBand(pts,k,lo,hi){
  for(const[limit,sign]of[[lo,1],[hi,-1]]){
    const out=[];
    pts.forEach((b,i)=>{
      const a=pts.at(i-1),da=(a[k]-limit)*sign,db=(b[k]-limit)*sign;
      if(da>=0!==db>=0){const t=da/(da-db),c=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];c[k]=limit;out.push(c);}
      if(db>=0)out.push(b);
    });
    pts=out;if(!pts.length)break;
  }
  return pts;
}
// Cuts a polygon into bands of 360°/STEP_SECTORS along coordinate k: [number of the band, part].
export function angleBands(pts,k){
  const width=TURN/STEP_SECTORS,angles=pts.map(p=>p[k]),last=Math.ceil(Math.max(...angles)/width-1e-9),out=[];
  for(let i=Math.floor(Math.min(...angles)/width+1e-9);i<last;i++){
    const part=clipBand(pts,k,i*width,(i+1)*width);
    if(part.length>2)out.push([((i%STEP_SECTORS)+STEP_SECTORS)%STEP_SECTORS,part]);
  }
  return out;
}
// Every face as polygons of the plan view, to be filled together by the even-odd rule. A curved face
// can reach farther than its edges, so it goes in as narrow strips; a free-form one only as its edges.
function planPatches(faces,plan,up){
  const patches=[];
  for(const face of faces){
    const rolled=face.round?Math.abs(dot3(face.round.f.z,up))<0.9999&&unrollFace(face).map(l=>l.pts):face.ball?unrollBall(face):null;
    if(!rolled){patches.push(face.loops.map(l=>l.map(plan)));continue;}
    const strips=new Map(),add=(key,pts)=>{if(!strips.has(key))strips.set(key,[]);strips.get(key).push(pts);};
    const at=(f,a,q,h)=>plan(placeBy(f,[q*Math.cos(a),q*Math.sin(a),h]));
    for(const pts of rolled)for(const[i,part]of angleBands(pts,0)){
      if(face.round)add(i,part.map(([a,h])=>at(face.round.f,a,face.round.r+h*face.round.slope,h)));
      else for(const[j,bit]of angleBands(part,1)){
        const{f,r,ring}=face.ball;add(i*STEP_SECTORS+j,bit.map(([a,b])=>at(f,a,ring+r*Math.cos(b),r*Math.sin(b))));
      }
    }
    patches.push(...strips.values());
  }
  return patches;
}
// Every border of a 0/1 grid of W×H cells as a ring, walked with the filled side on the left, in the order
// the rows are scanned: {area2, pts}. pts are the middles of the cell sides passed, in grid corners (cell x
// spans corners x to x+1); area2 is twice the area in cells², negative around an opening.
export function gridRings(grid,W,H){
  const filled=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&grid[y*W+x]===1,seen=new Uint8Array(W*H),DIR=[[1,0],[0,1],[-1,0],[0,-1]];
  const rings=[];
  // each walk starts on a left border, heading down
  for(let sy=0;sy<H;sy++)for(let sx=0;sx<W;sx++){
    if(!filled(sx,sy)||filled(sx-1,sy)||seen[sy*W+sx])continue;
    const pts=[];let x=sx,y=sy+1,d=3,area=0;
    do{
      const[dx,dy]=DIR[d];
      if(d===3)seen[(y-1)*W+x]=1;
      pts.push([x+dx/2,y+dy/2]);area+=x*dy-y*dx;x+=dx;y+=dy;
      const[ex,ey]=DIR[d],left=[x+(ex-ey-1)/2,y+(ey+ex-1)/2],right=[x+(ex+ey-1)/2,y+(ey-ex-1)/2];
      if(!filled(...left))d=(d+1)%4;else if(filled(...right))d=(d+3)%4;
    }while(x!==sx||y!==sy+1||d!==3);
    rings.push({area2:area,pts});
  }
  return rings;
}
// Outer edge of the largest connected area covered by the patches.
const ISLAND_MIN=2; // mm²; a separate piece smaller than this is left out
function traceOutline(patches){
  const box={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity};
  for(const polys of patches)for(const pts of polys)for(const[x,y]of pts){
    box.x0=Math.min(box.x0,x);box.x1=Math.max(box.x1,x);box.y0=Math.min(box.y0,y);box.y1=Math.max(box.y1,y);
  }
  const w=box.x1-box.x0,h=box.y1-box.y0;
  checkStepSize(Math.max(w,h));
  const cell=Math.max(STEP_CELL,Math.sqrt(w*h/STEP_MAX_CELLS));
  const W=Math.ceil(w/cell)+2,H=Math.ceil(h/cell)+2,x0=box.x0-cell,y0=box.y0-cell,grid=new Uint8Array(W*H);
  for(const polys of patches){
    const rows=new Map();
    for(const pts of polys)pts.forEach((b,i)=>{
      const a=pts.at(i-1),ya=(a[1]-y0)/cell-0.5,yb=(b[1]-y0)/cell-0.5,k=(b[0]-a[0])/(yb-ya);
      for(let y=Math.ceil(Math.min(ya,yb));y<Math.max(ya,yb);y++){
        const x=(a[0]+(y-ya)*k-x0)/cell-0.5;
        if(rows.has(y))rows.get(y).push(x);else rows.set(y,[x]);
      }
    });
    for(const[y,xs]of rows){
      xs.sort((p,q)=>p-q);
      for(let i=0;i+1<xs.length;i+=2)grid.fill(1,y*W+Math.ceil(xs[i]),y*W+Math.ceil(xs[i+1]));
    }
  }
  const found=[];
  for(const{area2:area,pts}of gridRings(grid,W,H))
    if(area*cell*cell/2>ISLAND_MIN||(area>0&&!found.length))found.push({area,pts}); // openings have a negative area
  return{cell,outlines:found.sort((a,b)=>b.area-a.area).map(f=>f.pts.map(([x,y])=>[x0+x*cell,y0+y*cell]))};
}
// Douglas–Peucker on a closed outline.
export function thinOutline(pts,tol){
  const keep=new Uint8Array(pts.length),n=pts.length,far=pts.reduce((b,p,i)=>{const d=Math.hypot(p[0]-pts[0][0],p[1]-pts[0][1]);return d>b.d?{d,i}:b;},{d:0,i:0}).i;
  const stack=[[0,far],[far,n]];keep[0]=keep[far]=1;
  while(stack.length){
    const[a,b]=stack.pop(),A=pts[a],B=pts[b%n],dx=B[0]-A[0],dy=B[1]-A[1],L=Math.hypot(dx,dy)||1;
    let at=-1,max=tol;
    for(let i=a+1;i<b;i++){const d=Math.abs((pts[i][0]-A[0])*dy-(pts[i][1]-A[1])*dx)/L;if(d>max){max=d;at=i;}}
    if(at>0){keep[at]=1;stack.push([a,at],[at,b]);}
  }
  return pts.filter((p,i)=>keep[i]);
}
// The outline with no more points than a chassis file may have, null when nothing is covered, and
// those of the pieces (rest) that lie apart from it.
export function planOutline(patches){
  const{cell,outlines}=traceOutline(patches);
  const[outline=null,...rest]=outlines.map(pts=>{
    let thin,tol=cell;
    do{thin=thinOutline(pts,tol);tol*=1.5;}while(thin.length>CHASSIS_LIMITS.outline[1]);
    return thin;
  });
  return{cell,outline,rest};
}

/* ---------- holes, slots, axles ---------- */
// Cylinders along one axis, seen in the plane across it. walls: the sectors with a wall, which tell a
// full circle from the end of a slot or a rounded edge; length: of all walls together; lo, hi: ends.
function roundWalls(faces,axis,flat){
  const found=[];
  for(const face of faces){
    if(!face.round||face.round.slope||Math.abs(dot3(face.round.f.z,axis))<0.9999)continue;
    const{f,r}=face.round,c=flat(f.o),hollow=face.hollow;
    let one=found.find(b=>b.hollow===hollow&&Math.abs(b.r-r)<0.01&&Math.hypot(b.c[0]-c[0],b.c[1]-c[1])<0.02);
    if(!one)found.push(one={c,r,hollow,walls:new Set(),length:0,lo:Infinity,hi:-Infinity});
    const heights=face.loops.flat().map(p=>dot3(p,axis)),low=Math.min(...heights),high=Math.max(...heights);
    one.length+=high-low;one.lo=Math.min(one.lo,low);one.hi=Math.max(one.hi,high);
    for(const{pts,around}of unrollFace(face)){
      const angles=pts.map(p=>p[0]),lo=Math.min(...angles),hi=Math.max(...angles),mid=(lo+hi)/2;
      const m=flat(placeBy(f,[Math.cos(mid),Math.sin(mid),0])),dir=Math.atan2(m[1]-c[1],m[0]-c[0]),half=around?Math.PI:(hi-lo)/2;
      for(let i=0;i<STEP_SECTORS;i++)if(Math.abs(((i+0.5)*TURN/STEP_SECTORS-dir+Math.PI*5)%TURN-Math.PI)<half)one.walls.add(i);
    }
  }
  return found;
}
const fullRound=b=>b.walls.size>=STEP_SECTORS-2;
function planHoles(bores){
  const[rMin,rMax]=STEP_HOLE_RADIUS,holes=[];
  for(const b of bores.filter(fullRound).sort((p,q)=>p.r-q.r)){ // the smallest of a stepped hole
    if(b.r<rMin||holes.some(h=>Math.hypot(h.c[0]-b.c[0],h.c[1]-b.c[1])<0.1))continue;
    holes.push(b);
  }
  return holes.filter(h=>h.r<=rMax);
}
function planSlots(bores){
  const[rMin,rMax]=STEP_HOLE_RADIUS,slots=[];
  const ends=bores.filter(b=>b.r>=rMin&&b.r<=rMax&&Math.abs(b.walls.size-STEP_SECTORS/2)<=1).map(b=>{
    const dirs=[...b.walls].map(i=>(i+0.5)*TURN/STEP_SECTORS);
    return{...b,dir:Math.atan2(dirs.reduce((s,a)=>s+Math.sin(a),0),dirs.reduce((s,a)=>s+Math.cos(a),0))};
  });
  const faces=(a,b)=>{ // the closed side of a points away from b
    const d=Math.atan2(a.c[1]-b.c[1],a.c[0]-b.c[0]);return Math.cos(d-a.dir)>0.97;
  };
  while(ends.length){
    const a=ends.shift();let best=null;
    ends.forEach((b,i)=>{
      const d=Math.hypot(a.c[0]-b.c[0],a.c[1]-b.c[1]);
      if(Math.abs(a.r-b.r)<0.01&&d>0.05&&d<=STEP_SLOT_LENGTH&&faces(a,b)&&faces(b,a)&&(!best||d<best.d))best={d,i};
    });
    if(best)slots.push({a:a.c,b:ends.splice(best.i,1)[0].c,r:a.r,lo:a.lo,hi:a.hi});
  }
  return slots;
}
// Two axle bores, or the axles themselves: across the model, at the same height and as far apart as
// axles are. An open bearing is at least a half circle. The longest pair wins.
function findAxles(faces,right,flat){
  const bores=[];
  for(const w of roundWalls(faces,right,flat)){
    if(w.r<0.5||w.r>6||!(fullRound(w)||w.hollow&&w.walls.size>=STEP_SECTORS/2-1))continue;
    const bore=bores.find(b=>Math.hypot(b.c[0]-w.c[0],b.c[1]-w.c[1])<0.1);
    if(bore)bore.length+=w.length;else bores.push(w);
  }
  let best=null;
  for(const a of bores)for(const b of bores){
    const base=a.c[0]-b.c[0],length=Math.min(a.length,b.length);
    if(base>=STEP_WHEELBASE[0]&&base<=STEP_WHEELBASE[1]&&Math.abs(a.c[1]-b.c[1])<0.3&&(!best||length>best.length))best={y:(a.c[0]+b.c[0])/2,base,length,z:(a.c[1]+b.c[1])/2};
  }
  return best;
}
// Middle line of the chassis: where most pairs of holes are mirrored.
function middleLine(holes,fallback){
  const votes=[];
  holes.forEach((a,i)=>holes.slice(i+1).forEach(b=>{
    if(Math.abs(a.c[1]-b.c[1])>0.05)return;
    const x=(a.c[0]+b.c[0])/2,v=votes.find(v=>Math.abs(v.x-x)<0.05);
    if(v)v.n++;else votes.push({x,n:1});
  }));
  const best=votes.sort((a,b)=>b.n-a.n||Math.abs(a.x-fallback)-Math.abs(b.x-fallback))[0];
  return best?best.x:fallback;
}

// The upper and lower side most screw holes have in common: where a plate is screwed on. Without
// holes the lower side of the model counts as the upper one, so it stands on height 0.
function holeSides(holes,low,high){
  const most=values=>{
    const n=new Map();for(const v of values){const k=Math.round(v*10)/10;n.set(k,(n.get(k)||0)+1);}
    return[...n].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0][0];
  };
  if(!holes.length)return{top:low,bottom:high};
  const top=most(holes.map(h=>h.hi));
  return{top,bottom:most(holes.filter(h=>Math.abs(h.hi-top)<0.06).map(h=>h.lo))};
}

/* ---------- result ----------
   {data, mesh, cell, axles, axleZ, frame}: frame is frameMatrix(), data in the chassis file format, mesh for the 3D view or null, axleZ the
   height of the axles (mm, z 0 on the screw holes) or null. A chassis is longer than wide and wider than high,
   which gives the three axes. The model does not say which end is the front, nor whether it lies upside
   down: the panel has buttons to turn and mirror the result. */
export function readStepChassis(txt){
  try{return stepChassis(txt);}
  catch(e){throw e&&e.key?e:{key:'chassisError.stepBroken'};}
}
// The faces of all solids in a STEP file.
export function readStepFaces(txt){
  try{
    if(!isStepText(txt))throw new Error('not a STEP file');
    const faces=stepFaces(stepRecords(txt));
    if(!faces.length)throw{key:'chassisError.stepNoSolid'};
    return faces;
  }catch(e){throw e&&e.key?e:{key:'chassisError.stepBroken'};}
}
function checkStepSize(longest){
  const min=10,max=CHASSIS_LIMITS.xy*2;
  if(!(longest>=min&&longest<=max))throw{key:'chassisError.stepSize',params:{0:+longest.toPrecision(3),1:min,2:max}};
}
// How the model lies and where the chassis origin is, with the plan view and the holes found on the way.
// The parts of one chassis are all placed with the frame of its body (stepMesh).
export function stepFrame(faces){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const f of faces)for(const l of f.loops)for(const p of l)for(let i=0;i<3;i++){if(p[i]<lo[i])lo[i]=p[i];if(p[i]>hi[i])hi[i]=p[i];}
  const size=[0,1,2].map(i=>hi[i]-lo[i]),[u,,y]=[0,1,2].sort((a,b)=>size[a]-size[b]);
  checkStepSize(size[y]);
  const axis=i=>[0,1,2].map(k=>+(k===i)),up=axis(u),front=axis(y),right=cross3(front,up),plan=p=>[dot3(p,right),p[y]];
  const{cell,outline:thin}=planOutline(planPatches(faces,plan,up));
  if(!thin)throw{key:'chassisError.stepNoSolid'};
  const bores=roundWalls(faces,up,plan).filter(b=>b.hollow),holes=planHoles(bores).sort((a,b)=>b.c[1]-a.c[1]||a.c[0]-b.c[0]),slots=planSlots(bores),axles=findAxles(faces,right,p=>[p[y],p[u]]);
  const xs=thin.map(p=>p[0]),ys=thin.map(p=>p[1]),middle=v=>(Math.min(...v)+Math.max(...v))/2;
  const ox=middleLine(holes,middle(xs)),oy=axles?axles.y:middle(ys);
  const{top,bottom}=holeSides(holes,lo[u],hi[u]);
  return{u,plan,ox,oy,top,bottom,cell,thin,holes,slots,axles};
}
// The faces as triangles in chassis coordinates: x to the right, y to the front, z 0 on the screw holes.
export function stepMesh(faces,{u,plan,ox,oy,top}){
  return meshFaces(faces,p=>{const[px,py]=plan(p);return[px-ox,py-oy,p[u]-top];});
}
// The same placing as a turn (row by row) and a shift, q = m·p + t (mm), for the CAD backend.
export function frameMatrix({u,plan,ox,oy,top}){
  const units=[[1,0,0],[0,1,0],[0,0,1]],at=units.map(plan);
  return{m:[...at.map(p=>p[0]),...at.map(p=>p[1]),...units.map(e=>e[u])],t:[-ox,-oy,-top]};
}
// What the frame gives besides the 3D model: the plan view in the chassis file format, the heights of the
// holes and slots in mesh units, and the axles. tools/chassis-pack.mjs takes it from the reference file.
export function frameData({ox,oy,top,bottom,cell,thin,holes,slots,axles}){
  const num=v=>Math.round(v*100)/100+0,at=([px,py])=>[num(px-ox),num(py-oy)];
  const shared=list=>list.length&&list.every(b=>Math.abs(b.r-list[0].r)<0.02)?num(list[0].r):null;
  const range=h=>[h.lo,h.hi].map(v=>Math.round((v-top)/MESH_UNIT));
  return{cell,axles:!!axles,axleZ:axles?num(axles.z-top):null,
    depth:Math.round((bottom-top)/MESH_UNIT),holeZ:holes.map(range),slotZ:slots.map(range),data:{
      units:'mm',outline:thin.map(at),
      holes:holes.map(h=>at(h.c)),holeRadius:shared(holes),
      slots:slots.map(s=>({a:at(s.a),b:at(s.b)})),slotDrawnRadius:shared(slots),
      wheelbase:axles?num(axles.base):null
    }};
}
function stepChassis(txt){
  const faces=readStepFaces(txt),frame=stepFrame(faces),{cell,axles,axleZ,depth,holeZ,slotZ,data}=frameData(frame);
  let mesh=null; // the plan view is still of use without the model
  try{mesh={...stepMesh(faces,frame),depth,holeZ,slotZ};}catch(e){console.warn('No 3D model',e);}
  return{cell,axles,axleZ,mesh,data,frame:frameMatrix(frame)};
}

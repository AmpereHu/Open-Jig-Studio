// Open Jig Studio — the solid of a plate or jig for STL: the plate extruded with its openings and holes,
// or with its holding structure (js/jig-hold.js); the pieces of a jig set; what the 3D view shows of a
// plate. No DOM: node checks load it too.
import { t } from './i18n.js';
import { cleanPoly, cloneJSON, cutHoles, pointInPolyInclusive, pointSegDist, polyInsidePoly, simplifyCollinear } from './geometry.js';
import { holdPlan } from './jig-hold.js';
import { isPocket, pocketPlaced, pocketPlan, pocketPrint, pocketThick } from './jig-pocket.js';
import { templatePlaced, templatePlan, templatePrint, templateUp } from './jig-template.js';
import { binarySTLBlob, cleanTriangles, solidTriangles, validateSTLGeometry } from './stl-mesh.js';
import { polyArea } from './state.js';

export function shapeForSTL(obj){
  const outline=simplifyCollinear(cleanPoly(obj.outline));
  if(outline.length<3||Math.abs(polyArea(outline))<1)throw new Error(t('exporters.017'));
  const flip=obj.flip?-1:1,mapPt=p=>[p[0]*flip,p[1]];
  const shape=new THREE.Shape();
  // ExtrudeGeometry only turns the holes the right way round for a counter-clockwise outline;
  // a flipped plate is clockwise and would get hole walls facing inwards
  const rim=outline.map(mapPt);if(polyArea(rim)<0)rim.reverse();
  rim.forEach((p,i)=>{if(i===0)shape.moveTo(p[0],p[1]);else shape.lineTo(p[0],p[1]);});
  shape.closePath();
  (obj.slots||[]).forEach((slot,slotIdx)=>{
    const clean=simplifyCollinear(cleanPoly(slot));
    if(clean.length<3)return;
    if(!polyInsidePoly(clean,outline))throw new Error(t('exporters.018'));
    const hole=new THREE.Path();
    // Sub-micron offsets, as for the holes below: a slot edge exactly level with a hole's top or
    // bottom point (common once round holes are merged into slots) makes earcut drop a triangle.
    const jx=((slotIdx%2)?1:-1)*0.00017,jy=((slotIdx%2)?-1:1)*((slotIdx%3)+1)*0.00031;
    clean.map(p=>mapPt([p[0]+jx,p[1]+jy])).forEach((p,i)=>{if(i===0)hole.moveTo(p[0],p[1]);else hole.lineTo(p[0],p[1]);});
    hole.closePath();shape.holes.push(hole);
  });
  // Holes inside a slot or a larger hole (incl. an identical duplicate) are not cut again.
  // Any other overlap or touch between holes cannot be meshed into a closed solid.
  const holes=cutHoles(obj.holes,obj.slots);
  for(let i=0;i<holes.length;i++)for(let j=i+1;j<holes.length;j++){
    if(Math.hypot(holes[i][0]-holes[j][0],holes[i][1]-holes[j][1])<holes[i][2]+holes[j][2]+1e-6)throw new Error(t('exporters.032'));
  }
  holes.forEach((h,holeIdx)=>{
    let edgeDist=Infinity;
    for(let i=0;i<outline.length;i++)edgeDist=Math.min(edgeDist,pointSegDist(h[0],h[1],outline[i],outline[(i+1)%outline.length]));
    if(!pointInPolyInclusive(h[0],h[1],outline,1e-7)||edgeDist<h[2]-1e-6){
      throw new Error(t('exporters.019'));
    }
    const hole=new THREE.Path();
    // Sub-micron offsets avoid earcut degeneracies when several hole tangent points are exactly collinear.
    hole.absarc((h[0]+((holeIdx%2)?0.0003:-0.0003))*flip,h[1]+((holeIdx%3)-1)*0.0007,h[2],0,Math.PI*2,true);
    shape.holes.push(hole);
  });
  return shape;
}
/* gap: the jig gets its holding structure (js/jig-hold.js) with this gap round the plate; null: a
   plain solid of the outline. skipped: the M2 holes that got no nut trap, and why. A holding
   structure that cannot be built or does not close says so, and how to export without it. */
export function makeSTLBlob(obj,thick,gap=null){
  if(isPocket(obj)){ // printed on its back; its thickness is its own
    shapeForSTL(obj);
    let tris=null,check=null;
    try{tris=cleanTriangles(pocketPrint(pocketPlan(obj,true).tris,obj.pocket.face));check=validateSTLGeometry(tris);}catch(err){check=null;}
    if(!check||check.open||Math.abs(check.volume)<1e-6)throw new Error(t('pocket.fail'));
    return{blob:binarySTLBlob(tris,check.volume<0),check,skipped:[]};
  }
  if(obj.isJig&&obj.template){ // a template: flat, printed with the face on the bed that goes against the chassis
    shapeForSTL(obj);
    let tris=null,check=null;
    try{tris=cleanTriangles(templatePrint(templatePlan(obj,thick,true).tris,obj.template));check=validateSTLGeometry(tris);}catch(err){check=null;}
    if(!check||!check.closed)throw new Error(t('template.fail'));
    return{blob:binarySTLBlob(tris,check.volume<0),check,skipped:[]};
  }
  if(gap!==null){
    shapeForSTL(obj); // the same checks of the outline, openings and holes, with the same messages
    let plan=null,tris=null,check=null;
    try{
      plan=holdPlan(obj,thick,gap,true);
      const flip=obj.flip?-1:1;
      tris=cleanTriangles(plan.tris.map(tri=>tri.map(p=>[p[0]*flip,p[1],p[2]])));check=validateSTLGeometry(tris);
    }catch(err){check=null;} // the walls or their mesh could not be made
    if(!check||!check.closed)throw new Error(t('stlExport.holdFail'));
    return{blob:binarySTLBlob(tris,check.volume<0),check,skipped:plan.skipped};
  }
  const shape=shapeForSTL(obj);
  const geo=new THREE.ExtrudeGeometry(shape,{depth:thick,bevelEnabled:false,curveSegments:32});
  try{
    const tris=solidTriangles(geo),check=validateSTLGeometry(tris);
    if(!check.closed)throw new Error(t('exporters.020')+check.boundaryEdges+t('exporters.021'));
    return{blob:binarySTLBlob(tris,check.volume<0),check,skipped:[]};
  }finally{geo.dispose();}
}

/* ---------- the pieces of a jig set (js/jig-set.js) ----------
   A piece keeps what the STL of its plate is made of, so the set gives each piece the very STL that
   exporting the plate alone gives (with the same settings): its outline, holes, openings, cuts and
   drilled holes, its pocket, whether it is a jig, turned over, and carbon: the thickness of the carbon plate (the
   height of the holding walls); piece.thick is the print thickness. */
// grouped: captured with its object, where a plate that is not a jig stays one; alone it is a jig.
export function pieceFields(inst,grouped){
  return{outline:cloneJSON(inst.outline),holes:cloneJSON(inst.holes),slots:cloneJSON(inst.slots),
    cuts:cloneJSON(inst.cuts||[]),drilled:cloneJSON(inst.drilled||[]),
    isJig:grouped?!!inst.isJig:true,template:inst.template||null,flip:!!inst.flip,carbon:inst.thick,...isPocket(inst)?{pocket:cloneJSON(inst.pocket)}:{}};
}
// The plate a piece stands for, as makeSTLBlob() and holdPlan() take it.
export function pieceSolid(piece){
  return{srcId:piece.srcId,outline:piece.outline,holes:piece.holes,slots:piece.slots,cuts:piece.cuts||[],drilled:piece.drilled||[],
    thick:piece.carbon,flip:!!piece.flip,isJig:piece.isJig!==false,template:piece.template||null,pocket:piece.pocket||null};
}
/* The STL of every piece; gapOf(piece): the gap of its holding structure or null (holdGap()). All or
   nothing: with any piece failing, blobs is null and errors says which and why ([{piece, message}]). */
export function pieceSTLs(pieces,gapOf){
  const blobs=new Map(),errors=[];
  pieces.forEach(piece=>{
    try{blobs.set(piece,makeSTLBlob(pieceSolid(piece),piece.thick,gapOf(piece)).blob);}
    catch(err){errors.push({piece,message:err.message});}
  });
  return{blobs:errors.length?null:blobs,errors};
}

/* ---------- what the 3D view shows of a plate (S.glShow) ----------
   'jig': each jig as it will be printed, at its print thickness (print: stlThickness()) with the
   holding structure the export gives it (gap: holdGap(), null for none), other plates as carbon;
   'cut': every plate, jigs too, as the carbon piece it is once cut and drilled, at the carbon
   thickness and with no holding structure. */
export const GL_SHOW=['jig','cut'];
export function glDepth(inst,show,print){return show==='cut'||!inst.isJig?inst.thick:print;}
/* {depth, jig: drawn as a jig, plan: its holdPlan() with the mesh, {error} when that cannot be built
   (the view then shows the plain solid), or null for none} */
export function glSolid(inst,show,print,gap){
  const depth=glDepth(inst,show,print),jig=show!=='cut'&&!!inst.isJig;
  if(jig&&inst.pocket){
    try{const up=(inst.pocket.face===1)===!inst.flip,plan=pocketPlan(inst,true);return{depth,jig,plan:{...plan,pocket:true,up,tris:pocketPlaced(plan.tris,up,inst.thick,pocketThick(inst))}};}
    catch(err){return{depth,jig,plan:{error:err,pocket:true}};}
  }
  if(jig&&inst.template){
    try{const up=templateUp(inst),plan=templatePlan(inst,depth,true);return{depth,jig,plan:{...plan,template:true,up,tris:templatePlaced(plan.tris,up,inst.thick)}};}
    catch(err){return{depth,jig,plan:{error:err,template:true}};}
  }
  if(!jig||gap===null)return{depth,jig,plan:null};
  try{return{depth,jig,plan:holdPlan(inst,depth,gap,true)};}catch(err){return{depth,jig,plan:{error:err}};}
}

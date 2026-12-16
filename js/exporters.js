// Open Jig Studio — STL / DXF / PNG export and .jig.json project files.
import { canvas, refresh } from './canvas2d.js';
import { importChassis, isChassisData, jsonErrorLine } from './chassis.js';
import { MAX_CURVE_NODES } from './curves.js';
import { cleanPoly, cutHoles, pointInPolyInclusive, pointSegDist, polyInsidePoly, replaceSlots, simplifyCollinear } from './geometry.js';
import { auxDisplayPts, defaultJigName, setCutMode, setTool } from './guide-lines.js';
import { ROLLER_SIZES } from './fit-tools.js';
import { LOCALES } from './locales/index.js';
import { setLocale, t } from './i18n.js';
import { runNest } from './nesting.js';
import { flattenBlocks, layerBlocks } from './objects.js';
import { plateColorKey } from './plate-colors.js';
import { bakePendingCutouts, bakePendingMarks, bakePendingSpring, cutoutStatus, markStatus, springSlotPolys, springSlotStatus } from './slots.js';
import { $, $$, S, bboxOf, clamp, fmt, pointInPoly, polyArea, pushHistory, sel, toast, worldOutline, xform, DESIGN_LISTS, assignDesignLists, normDeg } from './state.js';
import { build3D, needThree } from './view3d.js';

/* ---------- STL export (printable jig) ---------- */
/* stl-export:start */
export function stlThickness(){
  const choice=$('#stlThick').value;
  if(choice==='plate')return sel()?sel().thick:1.5;
  return parseFloat(choice)||3;
}
export function syncStlThickness(source){
  const v=source.value;
  $('#stlThick').value=v;$('#designStlThick').value=v;
  if($('#glOverlay').classList.contains('open'))build3D();
}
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
export function geometryTriangles(geo){
  const pos=geo.attributes.position;
  const idx=geo.index?geo.index.array:null;
  const tris=[];
  const vertex=i=>[pos.getX(i),pos.getY(i),pos.getZ(i)];
  if(idx){
    for(let i=0;i<idx.length;i+=3)tris.push([vertex(idx[i]),vertex(idx[i+1]),vertex(idx[i+2])]);
  }else{
    for(let i=0;i<pos.count;i+=3)tris.push([vertex(i),vertex(i+1),vertex(i+2)]);
  }
  return tris;
}
const vKey=v=>Math.round(v[0]*10000)+','+Math.round(v[1]*10000)+','+Math.round(v[2]*10000);
function isFlatTriangle([a,b,c]){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  return Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)<1e-10;
}
/* The triangles of geo without the zero-area ones, still closed. A triangle with a doubled vertex
   can simply go. One with three different vertices on a line (earcut makes them when points of
   openings line up) joins a long edge to its two halves, and dropping it leaves a gap; instead the
   triangle on the other side of the long edge is split at the middle vertex. */
export function solidTriangles(geo){
  const tris=geometryTriangles(geo).filter(tri=>new Set(tri.map(vKey)).size===3);
  for(let left=tris.length;left>0;left--){
    const at=tris.findIndex(isFlatTriangle);if(at<0)break;
    const[a,b,c]=tris[at],len=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
    // p-q is the long edge, m the vertex between its ends
    const[p,q,m]=[[a,b,c],[b,c,a],[c,a,b]].sort((e,f)=>len(f[0],f[1])-len(e[0],e[1]))[0];
    tris.splice(at,1);
    const kp=vKey(p),kq=vKey(q),km=vKey(m);
    const turns=tri=>[tri,[tri[1],tri[2],tri[0]],[tri[2],tri[0],tri[1]]];
    const across=tri=>turns(tri).find(e=>vKey(e[0])===kq&&vKey(e[1])===kp);
    const next=tris.findIndex(across);if(next<0)continue; // an open edge: the validation reports it
    const d=across(tris[next])[2];
    tris.splice(next,1,...(vKey(d)===km?[]:[[q,m,d],[m,p,d]]));
  }
  return tris;
}
// Closed: every edge is used exactly twice, once in each direction (so all faces point outwards).
export function validateSTLGeometry(tris){
  const edges=new Map();
  let volume=0;
  tris.forEach(([a,b,c])=>{
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
    [[a,b],[b,c],[c,a]].forEach(([p,q])=>{
      const kp=vKey(p),kq=vKey(q),fwd=kp<kq,key=fwd?kp+'|'+kq:kq+'|'+kp;
      const n=edges.get(key)||[0,0];n[fwd?0:1]++;edges.set(key,n);
    });
  });
  let boundaryEdges=0;
  edges.forEach(([fwd,back])=>{if(fwd!==1||back!==1)boundaryEdges++;});
  return{triangles:tris.length,boundaryEdges,volume,closed:tris.length>0&&boundaryEdges===0&&Math.abs(volume)>1e-6};
}
export function binarySTLBlob(tris,flipWinding){
  const buffer=new ArrayBuffer(84+tris.length*50);
  const view=new DataView(buffer);
  const header='Open Jig Studio STL; mm; unofficial, not affiliated with TAMIYA; own risk';
  for(let i=0;i<header.length;i++)view.setUint8(i,header.charCodeAt(i));
  view.setUint32(80,tris.length,true);
  let offset=84;
  tris.forEach(([a,b,c])=>{
    const p=flipWinding?[a,c,b]:[a,b,c];
    const ux=p[1][0]-p[0][0],uy=p[1][1]-p[0][1],uz=p[1][2]-p[0][2];
    const vx=p[2][0]-p[0][0],vy=p[2][1]-p[0][1],vz=p[2][2]-p[0][2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;
    [nx,ny,nz,...p[0],...p[1],...p[2]].forEach(v=>{view.setFloat32(offset,v,true);offset+=4;});
    view.setUint16(offset,0,true);offset+=2;
  });
  return new Blob([buffer],{type:'model/stl'});
}
export function makeSTLBlob(obj,thick){
  const shape=shapeForSTL(obj);
  const geo=new THREE.ExtrudeGeometry(shape,{depth:thick,bevelEnabled:false,curveSegments:32});
  try{
    const tris=solidTriangles(geo),check=validateSTLGeometry(tris);
    if(!check.closed)throw new Error(t('exporters.020')+check.boundaryEdges+t('exporters.021'));
    return{blob:binarySTLBlob(tris,check.volume<0),check};
  }finally{geo.dispose();}
}
export async function exportSTL(kind){
  if(!sel()){toast(t('exporters.022'));return;}
  if(!await needThree()){toast(t('exporters.023'));return;}
  const obj=sel();if(!obj)return; // may have changed while Three.js was loading
  if(kind==='plate'&&(S.springSlots.length||S.cutouts.length||S.marks.length)&&S.auxForUid===obj.uid){
    const eff={outline:obj.outline,slots:obj.slots,holes:obj.holes};
    const badSpring=S.springSlots.some(q=>!springSlotStatus(obj,q,eff).ok);
    const badCutout=S.cutouts.some(q=>!cutoutStatus(obj,q,eff).ok);
    const badMark=S.marks.some(q=>!markStatus(obj,q,eff).ok);
    if(badSpring||badCutout||badMark){
      toast(t('exporters.024'));
      return;
    }
    pushHistory();
    if(S.springSlots.length)bakePendingSpring(obj,eff,(poly,merged)=>replaceSlots(obj.slots,merged,poly));
    if(S.cutouts.length)bakePendingCutouts(obj,eff,(poly,merged)=>replaceSlots(obj.slots,merged,poly));
    if(S.marks.length)bakePendingMarks(obj,eff);
    obj.isJig=true;
    if(!obj.jigName)obj.jigName=defaultJigName(obj.srcId);
    refresh();
  }
  const thick=stlThickness();
  try{
    const{blob}=makeSTLBlob(obj,thick);
    const thickLabel=fmt(thick,thick%1?1:0);
    const filename=obj.isJig?'my-jig-plate-'+obj.srcId+'-'+thickLabel+'mm.stl'
                 :'plate-'+obj.srcId+'-jig-'+thickLabel+'mm.stl';
    download(filename,blob);
    const bb=bboxOf(obj.outline);
    toast(t('exporters.026')+(kind==='plate'&&obj.isJig?(obj.jigName||t('canvas.003'))+t('punct.colon'):'')+filename+t('punct.open')+fmt(bb.w,1)+'×'+fmt(bb.h,1)+'×'+thickLabel+t('exporters.027'));
  }catch(err){
    toast(t('exporters.028')+err.message);
  }
}
/* stl-export:end */


/* ---------- DXF / export ---------- */
export function dxfLine(layer,x1,y1,x2,y2){
  return '0\nLINE\n8\n'+layer+'\n10\n'+fmt(x1,3)+'\n20\n'+fmt(y1,3)+'\n30\n0\n11\n'+fmt(x2,3)+'\n21\n'+fmt(y2,3)+'\n31\n0\n';
}
export function dxfCircle(layer,x,y,r){
  return '0\nCIRCLE\n8\n'+layer+'\n10\n'+fmt(x,3)+'\n20\n'+fmt(y,3)+'\n30\n0\n40\n'+fmt(r,3)+'\n';
}
export function dxfPoly(layer,pts){
  let s='';for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];s+=dxfLine(layer,a[0],a[1],b[0],b[1]);}return s;
}
export function dxfWrap(body){
  const notice=t('export.dxfNotice1')+t('export.dxfNotice2');
  return notice+'0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n'+body+'0\nENDSEC\n0\nEOF\n';
}
export function assemblyDXF(){
  let body='';
  S.instances.filter(i=>i.visible).forEach(inst=>{
    const layer=inst.isJig?'MY_JIG':'PLATE_'+String(inst.thick).replace('.','_')+'MM';
    body+=dxfPoly(layer,worldOutline(inst));
    inst.slots.forEach(s=>{body+=dxfPoly(layer,s.map(p=>xform(inst,p)));});
    cutHoles(inst.holes,inst.slots).forEach(h=>{
      if(!pointInPoly(h[0],h[1],inst.outline))return;
      const c=xform(inst,[h[0],h[1]]);body+=dxfCircle(layer,c[0],c[1],h[2]);
    });
    if(S.auxForUid===inst.uid){
      S.springSlots.forEach(slot=>{
        springSlotPolys(slot).forEach(poly=>{
          body+=dxfPoly('SPRING_SLOT',poly.map(pt=>xform(inst,pt)));
        });
      });
      S.cutouts.forEach(cut=>{
        body+=dxfPoly('POLYGON_CUTOUT',cut.pts.map(pt=>xform(inst,pt)));
      });
      S.marks.forEach(m=>{
        const c=xform(inst,[m.x,m.y]);
        body+=dxfCircle(m.type==='drill'?'DRILL_MARK':'CHAMFER_MARK',c[0],c[1],
          m.type==='drill'?(m.dia||5)/2:1.5);
      });
      S.auxLines.forEach(line=>{
        const drawPts=pts=>{
          const wp=pts.map(pt=>xform(inst,pt));
          for(let i=0;i<wp.length-1;i++)body+=dxfLine('AUX_LINE',wp[i][0],wp[i][1],wp[i+1][0],wp[i+1][1]);
        };
        drawPts(auxDisplayPts(line));
        if(line.mirror)drawPts(auxDisplayPts(line).map(pt=>[-pt[0],pt[1]]));
      });
    }
  });
  return dxfWrap(body);
}
export function downloadNestDXF(){runNest();download('open-jig-studio-nesting.dxf',nestDXF(),'application/dxf');toast(t('exporters.030'));}
export function nestDXF(){
  if(!S.lastNest)runNest();
  const{sheet,groups}=S.lastNest;let body='';let yOff=0;
  groups.forEach(g=>{
    g.sheets.forEach((sh,si)=>{
      const xOff=si*(sheet.w+15),layer='CUT_'+String(g.thick).replace('.','_')+'MM';
      body+=dxfPoly('SHEET',[[xOff,yOff],[xOff+sheet.w,yOff],[xOff+sheet.w,yOff+sheet.h],[xOff,yOff+sheet.h]]);
      sh.placed.forEach(p=>{
        const inst=p.it.inst,cx=xOff+p.x+p.w/2,cy=yOff+sheet.h-(p.y+p.h/2);
        const map=pt=>{
          let x=pt[0]-p.it.ox,y=pt[1]-p.it.oy; // outline is placed by its bounding-box centre
          if(p.rot===90){const x0=x;x=-y;y=x0;}
          return[cx+x,cy+y];
        };
        body+=dxfPoly(layer,inst.outline.map(map));
        inst.slots.forEach(s=>{body+=dxfPoly(layer,s.map(map));});
        cutHoles(inst.holes,inst.slots).forEach(h=>{
          if(!pointInPoly(h[0],h[1],inst.outline))return;
          const c=map([h[0],h[1]]);body+=dxfCircle(layer,c[0],c[1],h[2]);
        });
      });
    });
    if(g.sheets.length)yOff+=sheet.h+15;
  });
  return dxfWrap(body);
}
export function download(name,content,type){
  const blob=content instanceof Blob?content:new Blob([content],{type:type||'text/plain'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
export function sanitizeImportedDesign(data){
  if(!data||!Array.isArray(data.instances)||data.instances.length>200)throw new Error('bad instances');
  const num=(v,fallback=0,min=-1000,max=1000)=>{
    const n=Number(v);return Number.isFinite(n)?clamp(n,min,max):fallback;
  };
  const deg=v=>normDeg(num(v,0,-3600,3600));
  const points=(raw,minCount=3)=>{
    if(!Array.isArray(raw)||raw.length<minCount||raw.length>3000)throw new Error('bad points');
    return raw.map(p=>{
      if(!Array.isArray(p)||p.length<2||!Number.isFinite(Number(p[0]))||!Number.isFinite(Number(p[1])))throw new Error('bad point');
      return[clamp(Number(p[0]),-1000,1000),clamp(Number(p[1]),-1000,1000)];
    });
  };
  const holes=raw=>{
    if(raw===undefined)return[];
    if(!Array.isArray(raw)||raw.length>500)throw new Error('bad holes');
    return raw.map(h=>{
      if(!Array.isArray(h)||h.length<3||!h.slice(0,3).every(v=>Number.isFinite(Number(v))))throw new Error('bad hole');
      return[clamp(Number(h[0]),-1000,1000),clamp(Number(h[1]),-1000,1000),clamp(Number(h[2]),0.1,20)];
    });
  };
  const slots=raw=>{
    if(raw===undefined)return[];
    if(!Array.isArray(raw)||raw.length>200)throw new Error('bad slots');
    return raw.map(s=>points(s,3));
  };
  const safeId=v=>{
    const id=String(v??'custom').slice(0,16);
    return /^[0-9A-Za-z_-]+$/.test(id)?id:'custom';
  };
  // object ids are renumbered; plates refer to them through objIds
  const objIds=new Map();
  const cleanObjects=Array.isArray(data.objects)?data.objects.slice(0,200).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad object');
    if(!objIds.has(Number(raw.id)))objIds.set(Number(raw.id),idx+1);
    return{id:idx+1,name:String(raw.name??'').slice(0,40),rot:deg(raw.rot)};
  }):[];
  const cleanLine=raw=>{
    if(!raw||typeof raw!=='object')throw new Error('bad aux line');
    const kind=['poly','curve','arc'].includes(raw.kind)?raw.kind:'line',pts=points(raw.pts,2);
    if(kind==='arc'&&pts.length!==3||kind==='curve'&&pts.length>MAX_CURVE_NODES)throw new Error('bad curve');
    const radius=kind==='poly'?num(raw.radius,0,0,100):0;
    const handle=v=>Array.isArray(v)&&v.length>=2&&Number.isFinite(Number(v[0]))&&Number.isFinite(Number(v[1]))?[num(v[0]),num(v[1])]:null;
    return{
      kind,...(radius?{radius}:{}),
      ...(kind==='curve'?{nodes:pts.map((_,i)=>{const n=(Array.isArray(raw.nodes)&&raw.nodes[i])||{};return{corner:!!n.corner,in:handle(n.in),out:handle(n.out)};})}:{}),
      pts,removeSign:Number(raw.removeSign)<0?-1:1,mirror:!!raw.mirror
    };
  };
  // recorded cuts; only these can have a mirror axis of their own
  const cutLines=raw=>(Array.isArray(raw)?raw.slice(0,50):[]).map(c=>{
    const line=cleanLine(c),ax=line.mirror&&c.axis&&typeof c.axis==='object'?c.axis:null;
    return ax?{...line,axis:{x:num(ax.x),y:num(ax.y),rot:num(ax.rot,0,-360,360)}}:line;
  });
  const usedUids=new Set();
  const cleanInstances=data.instances.map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad instance');
    let uid=Math.trunc(Number(raw.uid));
    if(!Number.isFinite(uid)||uid<=0||usedUids.has(uid))uid=idx+1;
    while(usedUids.has(uid))uid++;
    usedUids.add(uid);
    // legacy adjustable-width factor: fold it into the geometry (holes stay round)
    const sx=Number(raw.sx)>0?clamp(Number(raw.sx),0.1,10):1,wide=p=>[p[0]*sx,...p.slice(1)];
    const curves=Array.isArray(raw.curves)?raw.curves.slice(0,200).map(cv=>{
      if(!Array.isArray(cv)||!cv.length||!Array.isArray(cv[0]))throw new Error('bad curve');
      return points(cv,2).map(wide);
    }):[];
    return{
      uid,srcId:safeId(raw.srcId),objId:objIds.get(Number(raw.objId))??null,
      outline:points(raw.outline,3).map(wide),holes:holes(raw.holes).map(wide),
      slots:slots(raw.slots).map(sl=>sl.map(wide)),curves,cuts:cutLines(raw.cuts),color:plateColorKey(raw.color),
      x:num(raw.x),y:num(raw.y),rot:deg(raw.rot),
      flip:!!raw.flip,thick:Number(raw.thick)===3?3:1.5,z:num(raw.z,0,-100,200),
      group:['前','後','側','其他'].includes(raw.group)?raw.group:'其他',
      visible:raw.visible!==false,
      isJig:!!raw.isJig,jigName:String(raw.jigName??'').slice(0,40),
      machiningNotes:Array.isArray(raw.machiningNotes)?raw.machiningNotes.slice(0,100).map(n=>({
        type:['chamfer','note'].includes(n&&n.type)?n.type:'note',
        x:num(n&&n.x)*sx,y:num(n&&n.y),text:String((n&&n.text)??'').slice(0,300)})):[]
    };
  });
  const cleanAux=Array.isArray(data.auxLines)?data.auxLines.slice(0,50).map((raw,idx)=>{
    const line=cleanLine(raw);
    return{id:idx+1,...line,
      datumIdx:raw.datumIdx===null||raw.datumIdx===undefined?null:Math.trunc(num(raw.datumIdx,0,0,10000)),
      tag:['R','L','T','B'].includes(raw.tag)?raw.tag:null};
  }):[];
  const cleanSpring=Array.isArray(data.springSlots)?data.springSlots.slice(0,50).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad spring slot');
    const datumIdx=raw.datumIdx===null||raw.datumIdx===undefined?null
      :Math.trunc(num(raw.datumIdx,0,0,10000));
    return{
      id:idx+1,shape:['trap','rect','round'].includes(raw.shape)?raw.shape:'trap',
      cx:num(raw.cx,10,-90,90),cy:num(raw.cy,0,-90,90),
      len:num(raw.len,9,0.5,80),len2:num(raw.len2,11,0.5,80),
      wid:num(raw.wid,6,0.5,40),radius:num(raw.radius,2,0,10),
      angle:num(raw.angle,0,-180,180),mirror:!!raw.mirror,datumIdx
    };
  }):[];
  const cleanCutouts=Array.isArray(data.cutouts)?data.cutouts.slice(0,50).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad cutout');
    return{id:idx+1,pts:points(raw.pts,3)};
  }):[];
  const cleanMarks=Array.isArray(data.machines)?data.machines.slice(0,100).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad mark');
    return{id:idx+1,type:raw.type==='chamfer'?'chamfer':'drill',
      x:num(raw.x,0,-90,90),y:num(raw.y,0,-90,90),
      dia:raw.type==='chamfer'?null:clamp(num(raw.dia,5,1,20),1,20)};
  }):[];
  const cleanRollers=Array.isArray(data.rollers)?data.rollers.slice(0,100).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad roller');
    return{id:idx+1,uid:Math.trunc(num(raw.uid,0,0,100000)),
      holeIdx:Math.trunc(num(raw.holeIdx,0,0,10000)),
      dia:ROLLER_SIZES.includes(Number(raw.dia))?Number(raw.dia):13};
  }).filter(r=>cleanInstances.some(i=>i.uid===r.uid&&i.holes[r.holeIdx])):[];
  const cleanMeasures=Array.isArray(data.measures)?data.measures.slice(0,100).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad measure');
    return{id:idx+1,pts:points(raw.pts,2).slice(0,3)};
  }):[];
  let cleanSet={name:'',pieces:[]};
  const setKeys=new Map(); // object key in the file -> new id of its first piece
  if(data.jigSet&&typeof data.jigSet==='object'&&Array.isArray(data.jigSet.pieces)){
    cleanSet={name:String(data.jigSet.name??'').slice(0,40),
      pieces:data.jigSet.pieces.slice(0,50).map((raw,idx)=>{
        if(!raw||typeof raw!=='object')throw new Error('bad piece');
        const o=raw.obj&&typeof raw.obj==='object'?raw.obj:null;
        if(o&&!setKeys.has(String(o.key)))setKeys.set(String(o.key),idx+1);
        return{id:idx+1,name:String(raw.name??'').slice(0,40),
          nameEn:String(raw.nameEn??'').slice(0,60),srcId:safeId(raw.srcId),
          outline:points(raw.outline,3),holes:holes(raw.holes),slots:slots(raw.slots),
          cuts:cutLines(raw.cuts),color:plateColorKey(raw.color),
          thick:[1.5,2,3,4,5].includes(Number(raw.thick))?Number(raw.thick):3,
          notes:Array.isArray(raw.notes)?raw.notes.slice(0,100).map(n=>({
            type:['chamfer','note'].includes(n&&n.type)?n.type:'note',
            x:num(n&&n.x),y:num(n&&n.y),text:String((n&&n.text)??'').slice(0,300)})):[],
          obj:o?{key:setKeys.get(String(o.key)),name:String(o.name??'').slice(0,40),objRot:deg(o.objRot),isJig:o.isJig!==false,thick:Number(o.thick)===3?3:1.5,
            x:num(o.x),y:num(o.y),z:num(o.z,0,-100,200),rot:deg(o.rot),flip:!!o.flip}:null,
          fileBase:/^[0-9A-Za-z_-]+$/.test(String(raw.fileBase??''))?String(raw.fileBase).slice(0,60):'jig-'+(idx+1)};
      })};
  }
  let cleanAuxForUid=cleanInstances.some(i=>i.uid===Math.trunc(Number(data.auxForUid)))
    ?Math.trunc(Number(data.auxForUid)):null;
  if(!cleanAuxForUid&&cleanSpring.length&&cleanInstances.length)
    cleanAuxForUid=cleanInstances[cleanInstances.length-1].uid;
  // pending lists only make sense for a known target plate; select the last item of each list
  const last=list=>list.length?list[list.length-1].id:null,pend=list=>cleanAuxForUid?list:[];
  const aux=pend(cleanAux),springs=pend(cleanSpring),cuts=pend(cleanCutouts),marks=pend(cleanMarks);
  return{instances:flattenBlocks(layerBlocks(cleanInstances)),selectedUid:Math.trunc(Number(data.selectedUid)),
    objects:cleanObjects.filter(o=>cleanInstances.some(i=>i.objId===o.id)),
    selectedObjId:objIds.get(Number(data.selectedObjId))??null,
    auxForUid:cleanAuxForUid,auxLines:aux,selectedAuxId:last(aux),
    springSlots:springs,selectedSpringId:last(springs),cutouts:cuts,selectedCutoutId:last(cuts),
    marks,selectedMarkId:last(marks),rollers:cleanRollers,selectedRollerId:last(cleanRollers),
    measures:cleanMeasures,selectedMeasureId:last(cleanMeasures),jigSet:cleanSet};
}

/* ---------- project file (.jig.json) ----------
   Formal project architecture. The file is downloaded to the user's device
   only. Legacy design JSON (app=jig-studio, version<=5) is auto-converted
   on open. */
export const PROJECT_SCHEMA_VERSION=1;
export function projectFileName(name){
  const base=String(name||'jig-project').trim().replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,'-')||'jig-project';
  return base+'.jig.json';
}
export function collectSourcePlates(){
  const ids=new Set();
  S.instances.forEach(i=>ids.add(String(i.srcId)));
  S.jigSet.pieces.forEach(p=>ids.add(String(p.srcId)));
  return Array.from(ids);
}
export function buildProjectObject(){
  const now=new Date().toISOString();
  if(!S.projectMeta.createdAt)S.projectMeta.createdAt=now;
  S.projectMeta.modifiedAt=now;
  return{
    schemaVersion:PROJECT_SCHEMA_VERSION,
    app:'Open Jig Studio',
    format:'jig-project',
    project:{
      name:S.projectMeta.name||t('exporters.004'),
      createdAt:S.projectMeta.createdAt,
      modifiedAt:S.projectMeta.modifiedAt,
      language:S.locale,
      notes:S.projectMeta.notes||'',
      sourcePlates:collectSourcePlates()
    },
    design:{
      ...Object.fromEntries(DESIGN_LISTS.flatMap(d=>[[d.file,S[d.key]],[d.selFile,S[d.sel]]])),
      jig:null, // always null; older versions of the app read this key
      auxForUid:S.auxForUid,jigSet:S.jigSet,tool:S.tool,cutMode:S.cutMode
    },
    settings:{
      stlThickness:$('#stlThick').value,
      frameOn:S.frameOn,snapOn:S.snapOn
    },
    notice:t('export.projectNotice')
  };
}
export function renderProjectMeta(){
  const el=$('#projectMeta');if(!el)return;
  const nameEl=$('#projectName'),notesEl=$('#projectNotes');
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=S.projectMeta.name||'';
  if(notesEl&&document.activeElement!==notesEl)notesEl.value=S.projectMeta.notes||'';
  const fmtTime=ts=>ts?String(ts).slice(0,16).replace('T',' '):t('exporters.001');
  el.textContent='schema v'+PROJECT_SCHEMA_VERSION+' · '
    +t('exporters.002')+fmtTime(S.projectMeta.createdAt)+' · '
    +t('exporters.003')+fmtTime(S.projectMeta.modifiedAt);
}
// Remove a trailing "copy" suffix in any UI language so repeated Save As does not stack them.
function stripCopySuffix(name){
  for(const l of LOCALES){const sfx=l.messages['exporters.005'];if(sfx&&name.endsWith(sfx))return name.slice(0,-sfx.length).trimEnd();}
  return name;
}
export function saveProject(saveAs){
  if(saveAs){
    const base=stripCopySuffix(S.projectMeta.name||t('exporters.004'));
    S.projectMeta.name=base+t('exporters.005');
    S.projectMeta.createdAt=null;
  }
  const obj=buildProjectObject();
  const filename=projectFileName(obj.project.name);
  download(filename,JSON.stringify(obj,null,1),'application/json');
  renderProjectMeta();
  toast(t('exporters.006', { 0: filename }));
}
export function applyProjectData(data,filename){
  // app field: new saves write "Open Jig Studio"; legacy "Jig Studio"
  // project files remain accepted (app value is not enforced).
  let design,meta={},settings={},converted=false,versionNote='';
  if(data&&data.format==='jig-project'){
    const v=Number(data.schemaVersion);
    if(!Number.isFinite(v)||v<1)throw new Error('bad schemaVersion');
    if(v>PROJECT_SCHEMA_VERSION)
      versionNote=t('exporters.007', { 0: v, 1: PROJECT_SCHEMA_VERSION });
    if(!data.design||typeof data.design!=='object')throw new Error('bad design');
    design=data.design;meta=data.project||{};settings=data.settings||{};
  }else if(data&&Array.isArray(data.instances)){
    // legacy design JSON (version<=5) auto-conversion
    design=data;converted=true;
    meta={name:String(filename||'').replace(/\.jig\.json$/i,'').replace(/\.json$/i,'')||t('exporters.008'),
      notes:t('exporters.009'),
      };
  }else{
    throw new Error('not a jig project');
  }
  const clean=sanitizeImportedDesign(design);
  pushHistory();
  assignDesignLists(clean);
  S.projectMeta={
    name:String(meta.name||t('exporters.004')).slice(0,60),
    createdAt:typeof meta.createdAt==='string'?meta.createdAt:null,
    modifiedAt:typeof meta.modifiedAt==='string'?meta.modifiedAt:null,
    notes:String(meta.notes||'').slice(0,500)
  };
  if(settings.stlThickness&&['plate','2','3','4','5'].includes(String(settings.stlThickness))){
    $('#stlThick').value=String(settings.stlThickness);
    syncStlThickness($('#stlThick'));
  }
  if(typeof settings.frameOn==='boolean'){S.frameOn=settings.frameOn;$('#frameToggle').classList.toggle('on',S.frameOn);}
  if(typeof settings.snapOn==='boolean'){S.snapOn=settings.snapOn;$('#snapToggle').classList.toggle('on',S.snapOn);}
  if(['design','free','holes'].includes(design.cutMode))setCutMode(design.cutMode);
  setTool(['move','cut','hole','layers','roller','ruler'].includes(design.tool)?design.tool:'cut');
  refresh();renderProjectMeta();
  // Follow the project's language for this session only; never overwrite the viewer's saved choice.
  if(meta.language&&!converted)setLocale(meta.language,{silent:true});
  toast(t('exporters.010', { 0: S.projectMeta.name, 1: S.instances.length })
    +(S.auxLines.length?t('exporters.011', { 0: S.auxLines.length }):'')
    +(S.springSlots.length?t('exporters.012', { 0: S.springSlots.length }):'')
    +(S.cutouts.length?t('exporters.013', { 0: S.cutouts.length }):'')
    +(S.jigSet.pieces.length?t('exporters.014', { 0: S.jigSet.pieces.length }):'')
    +(converted?t('exporters.015'):'')
    +versionNote);
}
export function openProjectFile(file){
  if(!file)return;
  file.text().then(txt=>{
    let data;
    try{data=JSON.parse(txt);}catch(err){toast(t('exporters.033',{0:t('chassisError.syntax',{0:jsonErrorLine(txt)})}),6000);return;}
    try{
      if(isChassisData(data))importChassis(data);else applyProjectData(data,file.name);
    }catch(err){
      toast(t('exporters.016'));
    }
  });
}
/* drag & drop project open */

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initExporters(){
  $('#stlThick').addEventListener('change',e=>syncStlThickness(e.target));
  $('#designStlThick').addEventListener('change',e=>syncStlThickness(e.target));
  const exportMenu=$('#exportMenu');
  $('#exportBtn').onclick=e=>{e.stopPropagation();exportMenu.classList.toggle('open');};
  document.addEventListener('click',e=>{if(!exportMenu.contains(e.target))exportMenu.classList.remove('open');});
  $$('#exportMenu [data-exp]').forEach(b=>b.onclick=()=>{
    exportMenu.classList.remove('open');
    const kind=b.dataset.exp;
    if(kind==='dxf-asm'){download('open-jig-studio-assembly.dxf',assemblyDXF(),'application/dxf');toast(t('exporters.029'));}
    if(kind==='dxf-nest')downloadNestDXF();
    if(kind==='png'){canvas.toBlob(bl=>{download('open-jig-studio-assembly.png',bl);toast(t('exporters.031'));});}
    if(kind==='json'){saveProject(false);}
    if(kind==='import'){$('#importFile').click();}
    if(kind==='stl-plate')exportSTL('plate');
  });
  $('#importFile').addEventListener('change',e=>{
    const f=e.target.files[0];
    if(f)openProjectFile(f);
    e.target.value='';
  });
  // project panel (left sidebar)
  $('#projectName').addEventListener('input',e=>{S.projectMeta.name=e.target.value.slice(0,60);});
  $('#projectNotes').addEventListener('input',e=>{S.projectMeta.notes=e.target.value.slice(0,500);});
  $('#saveProject').onclick=()=>saveProject(false);
  $('#saveProjectAs').onclick=()=>saveProject(true);
  $('#openProject').onclick=()=>$('#importFile').click();
  window.addEventListener('dragenter',e=>{
    if(S.modalOpen)return; // no project drops behind a modal dialog
    if(e.dataTransfer&&Array.from(e.dataTransfer.types||[]).includes('Files')){
      S.dragDepth++;$('#dropOverlay').classList.add('show');
    }
  });
  window.addEventListener('dragleave',()=>{
    S.dragDepth=Math.max(0,S.dragDepth-1);
    if(!S.dragDepth)$('#dropOverlay').classList.remove('show');
  });
  window.addEventListener('dragover',e=>{e.preventDefault();});
  window.addEventListener('drop',e=>{
    e.preventDefault();S.dragDepth=0;$('#dropOverlay').classList.remove('show');
    if(S.modalOpen)return;
    const file=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
    if(file)openProjectFile(file);
  });
}

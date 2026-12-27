// Open Jig Studio — STL export settings, file downloads and .jig.json project files (the STL solids are in stl-solid.js).
import { refresh, setSnap } from './canvas2d.js';
import { openedAsStep } from './chassis.js';
import { CHASSIS_LIMITS } from './chassis-data.js';
import { CHASSIS_DRILL, CLEAR } from './chassis-clear.js';
import { MAX_CURVE_NODES } from './curves.js';
import { offsetLoop, LOOP } from './geometry.js';
import { cleanBrakes } from './brake-shape.js';
import { setCutMode, setTool } from './guide-lines.js';
import { ROLLER_SIZES } from './fit-tools.js';
import { ROLLER_LIFT } from './fit-check.js';
import { cleanCorner, cleanFace } from './corner-specs.js';
import { showTab } from './layout.js';
import { openedAsTrack } from './track-editor.js';
import { pageDone } from './pages.js';
import { JIG_HOLD } from './jig-hold.js';
import { cleanPocket, isPocket, pocketThick } from './jig-pocket.js';
import { GL_SHOW } from './stl-solid.js';
import { LOCALES } from './locales/index.js';
import { listJoin, t } from './i18n.js';
import { flattenBlocks, layerBlocks } from './objects.js';
import { plateColorKey } from './plate-colors.js';
import { DRILL_PITCH, DRILL_RANGE } from './slots.js';
import { MOTION_SPEEDS, cleanCoils, cleanMotions } from './motion.js';
import { cleanScrews } from './screws.js';
import { cleanTable, tableFrom } from './spring-specs.js';
import { $, S, clamp, pushHistory, toast, DESIGN_LISTS, assignDesignLists, normDeg, plateThick, grpOf } from './state.js';
import { build3D } from './view3d.js';

/* ---------- STL export (printable jig) ---------- */
// inst: the plate to print, for "as plate". A pocket jig has a thickness of its own.
export function stlThickness(inst){
  if(isPocket(inst))return pocketThick(inst);
  const choice=$('#stlThick').value;
  if(choice==='plate')return inst.thick;
  return parseFloat(choice)||3;
}
// The gap set in the export dialog, or v: 0–gapMax mm in steps of 0.05, else the default.
export function jigGapValue(v=$('#jigGap').value){
  const n=typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;
  return Number.isFinite(n)?Math.round(clamp(n,0,JIG_HOLD.gapMax)*20)/20:JIG_HOLD.gap;
}
// The gap of the holding structure for inst, or null for none: only jigs get it, when it is on, and no template or pocket jig.
export function holdGap(inst){return inst.isJig&&!inst.template&&!inst.pocket&&$('#jigHold').checked?jigGapValue():null;}
/* What a holding structure (holdPlan()) has: its nut traps and drill guides, and why some M2 holes get
   no nut trap. Empty when it has neither and leaves nothing out. Not an error: the export goes ahead. */
export function holdNote(plan){
  const n=why=>plan.skipped.filter(s=>s.why===why).length,guides=(plan.guides||[]).length;
  const parts=[plan.nuts.length&&t('stlExport.holdNuts',{0:plan.nuts.length}),guides&&t('stlExport.holdGuides',{0:guides})].filter(Boolean);
  return[parts.length&&t('stlExport.holdHead',{0:listJoin(parts)}),n('thin')&&t('stlExport.holdThin'),
    n('edge')&&t('stlExport.holdEdge',{0:n('edge')}),n('nut')&&t('stlExport.holdNut',{0:n('nut')})]
    .filter(Boolean).join(t('punct.clauseSep'));
}
// What a template jig (templatePlan()) has: its drill guides for the chassis and the holes to screw it on by.
export function templateNote(plan,up){
  return[t(up?'template.up':'template.down'),plan.guides.length&&t('template.guides',{0:plan.guides.length}),t(plan.locate.length>1?'template.locate':'template.noLocate',{0:plan.locate.length})]
    .filter(Boolean).join(t('punct.clauseSep'));
}
// What a pocket jig (pocketPlan()) has: its drill guides, and those with too little material round them.
export function pocketNote(plan){
  return[t('pocket.head'),plan.guides.length&&t('pocket.guides',{0:plan.guides.length}),plan.loose.length&&t('pocket.loose',{0:plan.loose.length})].filter(Boolean).join(t('punct.clauseSep'));
}
export function download(name,content,type){
  const blob=content instanceof Blob?content:new Blob([content],{type:type||'text/plain'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
// lost: gets the names of the pocket jigs that are left out because their pocket is not valid.
export function sanitizeImportedDesign(data,lost=[],lostMotions=[]){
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
  // holes the drill tool made: entries that are not [x, y, r] numbers are left out, a missing list is empty
  const drilled=raw=>(Array.isArray(raw)?raw.slice(0,500):[]).filter(h=>Array.isArray(h)&&h.length>=3&&h.slice(0,3).every(v=>Number.isFinite(Number(v))))
    .map(h=>[clamp(Number(h[0]),-1000,1000),clamp(Number(h[1]),-1000,1000),clamp(Number(h[2]),0.1,20),...(Number(h[3])>0?[clamp(Number(h[3]),0.1,20)]:[])]);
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
  const objIds=new Map(),grpIds=new Map();
  const cleanGroups=Array.isArray(data.groups)?data.groups.slice(0,200).filter(raw=>raw&&typeof raw==='object').map((raw,idx)=>{
    if(!grpIds.has(Number(raw.id)))grpIds.set(Number(raw.id),idx+1);
    return{id:idx+1,name:String(raw.name??'').slice(0,40),rot:deg(raw.rot)};
  }):[],inGroup=raw=>{const id=raw.grpId==null?undefined:grpIds.get(Number(raw.grpId));return id?{grpId:id}:{};};
  const cleanObjects=Array.isArray(data.objects)?data.objects.slice(0,200).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad object');
    if(!objIds.has(Number(raw.id)))objIds.set(Number(raw.id),idx+1);
    return{id:idx+1,name:String(raw.name??'').slice(0,40),rot:deg(raw.rot),...inGroup(raw)};
  }):[];
  const cleanLine=raw=>{
    if(!raw||typeof raw!=='object')throw new Error('bad aux line');
    if(raw.kind==='loop'){ // pts as saved, or offset from base again
      const base=points(raw.base,3),inset=num(raw.inset,LOOP.inset,...LOOP.insetRange);
      const pts=Array.isArray(raw.pts)&&raw.pts.length>=3&&raw.pts.length<=3000?points(raw.pts,3):offsetLoop(base,inset);
      if(!pts)throw new Error('bad loop');
      const face=raw.src&&typeof raw.src==='object'?raw.src.face:null,clear=face==='clear'||face==='cad';
      const src=['top','bottom','clear','cad'].includes(face)
        &&typeof raw.src.z==='number'&&Number.isFinite(raw.src.z)&&Math.abs(raw.src.z)<=CHASSIS_LIMITS.xy
        ?{src:{face,z:Math.round(raw.src.z*100)/100, // the face it was taken at, only shown
          ...(clear?{side:raw.src.side==='over'?'over':'under',thick:num(raw.src.thick,1.5,0,20),gap:num(raw.src.gap,CLEAR.gap[0],CLEAR.gap[1],CLEAR.gap[2])}:{})}}:{};
      const voids=Array.isArray(raw.voids)&&raw.voids.length?raw.voids.slice(0,CLEAR.voids).map(v=>points(v,3)):[];
      if(voids.reduce((n,v)=>n+v.length,0)>CLEAR.points)throw new Error('bad voids');
      return{kind:'loop',base,inset,pts:pts.map(p=>[Math.round(p[0]*1e6)/1e6,Math.round(p[1]*1e6)/1e6]),removeSign:Number(raw.removeSign)<0?-1:1,mirror:false,...src,...(voids.length?{voids}:{})};
    }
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
  const templateKind=v=>v===1||v===-1?v:null; // anything else: the jig that holds the plate, as in older files
  const springSlot=(raw,idx)=>{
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
  };
  const cutout=(raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad cutout');
    return{id:idx+1,pts:points(raw.pts,3)};
  };
  const mark=(raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad mark');
    const at={x:num(raw.x,0,...DRILL_RANGE.x),y:num(raw.y,0,...DRILL_RANGE.y)};
    if(raw.type==='chamfer')return{id:idx+1,type:'chamfer',...at,dia:null};
    // files from before arrays have one hole per item
    return{id:idx+1,type:'drill',...at,dia:num(raw.dia,5,...DRILL_RANGE.dia),mirror:!!raw.mirror,
      cols:Math.round(num(raw.cols,1,...DRILL_RANGE.cols)),rows:Math.round(num(raw.rows,1,...DRILL_RANGE.rows)),
      px:num(raw.px,DRILL_PITCH[0],...DRILL_RANGE.px),py:num(raw.py,DRILL_PITCH[1],...DRILL_RANGE.py),
      ...(Number(raw.chassis)>0?{chassis:num(raw.chassis,CHASSIS_DRILL.d[0],CHASSIS_DRILL.d[1],CHASSIS_DRILL.d[2]),drill:Math.trunc(num(raw.drill,0,0,100000))}:{})}; // a hole of the chassis (clear3d.js)
  };
  const notes=(raw,sx=1)=>Array.isArray(raw)?raw.slice(0,100).map(n=>({
    type:['chamfer','note'].includes(n&&n.type)?n.type:'note',
    x:num(n&&n.x)*sx,y:num(n&&n.y),text:String((n&&n.text)??'').slice(0,300)})):[];
  /* The cut that fits the chassis and what was done since (diff.js). Anything wrong with it, and the plate is
     kept without it: as it is, only that cut can no longer be changed. */
  const diffStep=raw=>{
    const list=(v,max,one)=>{if(!Array.isArray(v)||v.length>max)throw new Error('bad step');return v.map(one);};
    if(raw.kind==='design')return{kind:'design',lines:list(raw.lines,50,(l,i)=>({id:i+1,...cleanLine(l)})),springs:list(raw.springs,50,springSlot),cutouts:list(raw.cutouts,50,cutout),marks:list(raw.marks,100,mark)};
    if(raw.kind==='edge')return{kind:'edge',lines:list(raw.lines,2,cleanLine),planes:list(raw.planes,2,q=>{
      if(!q||!Array.isArray(q.n)||![...q.n,q.d].every(Number.isFinite)||Math.abs(Math.hypot(...q.n)-1)>1e-6||q.n.length!==2)throw new Error('bad plane');return{n:q.n,d:q.d};})};
    if(raw.kind==='paste')return{kind:'paste',reverse:!!raw.reverse,items:list(raw.items,500,q=>q.line?{type:q.type==='edge'?'edge':'cut',line:cutLines([q.line])[0]}
      :q.hole?{type:'hole',hole:holes([q.hole])[0]}:{type:'slot',poly:points(q.poly,3)})};
    if(raw.kind==='delHole')return{kind:'delHole',at:holes([raw.at])[0]};
    if(raw.kind==='tongue')return{kind:'tongue',poly:points(raw.poly,3),off:!!raw.off};
    if(raw.kind==='delSlot')return{kind:'delSlot',poly:points(raw.poly,3)};
    throw new Error('bad step');
  };
  const cleanDiff=raw=>{
    if(!raw||typeof raw!=='object')return null;
    try{
      const f=raw.from,p=raw.params,line=cleanLine(raw.cut.line),b=['x0','y0','x1','y1'].map(k=>p.box[k]),nums=(...v)=>{if(!v.every(q=>Number.isFinite(q)&&Math.abs(q)<=1000))throw new Error('bad number');};
      nums(...b,...p.at,p.gap,p.min);
      if(line.kind!=='loop'||b[2]-b[0]<1||b[3]-b[1]<1||p.at.length!==2||!Array.isArray(raw.steps)||raw.steps.length>200||!Array.isArray(p.skip)||!Array.isArray(raw.cut.marks))throw new Error('bad cut');
      return{
        from:{outline:points(f.outline,3),holes:holes(f.holes),slots:slots(f.slots),curves:(f.curves||[]).slice(0,200).map(cv=>points(cv,2)),cuts:cutLines(f.cuts),
          drilled:drilled(f.drilled),isJig:!!f.isJig,template:templateKind(f.template),machiningNotes:notes(f.machiningNotes)},
        cut:{line:{id:1,...line},marks:raw.cut.marks.slice(0,100).map(mark)},
        params:{chassis:String(p.chassis??'').slice(0,60),name:String(p.name??'').slice(0,80),over:!!p.over,side:p.side==='over'?'over':'under',
          box:{x0:b[0],y0:b[1],x1:b[2],y1:b[3]},sym:!!p.sym,gap:clamp(p.gap,CLEAR.gap[1],CLEAR.gap[2]),min:clamp(p.min,CLEAR.width[1],CLEAR.width[2]),
          skip:p.skip.slice(0,40).map(v=>String(v).slice(0,40)),path:!!p.path,at:p.at.slice(),exact:!!p.exact},
        place:String(raw.place??'').slice(0,2000),steps:raw.steps.map(diffStep)};
    }catch(err){console.warn('the cut that fits the chassis cannot be changed any more',err);return null;}
  };
  // null: none; undefined: the plate has to go, it would be printed flat or wrong
  const pocketOf=(raw,name)=>{
    if(!raw.pocket)return null;
    try{if(raw.isJig===false||Number(raw.sx)>0&&Number(raw.sx)!==1)throw new Error('bad pocket');return cleanPocket(raw.pocket);}
    catch(err){console.warn('a pocket jig is left out',err);lost.push(String(name||raw.srcId||'').slice(0,40));return undefined;}
  };
  const usedUids=new Set();
  const cleanInstances=data.instances.map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad instance');
    const pocket=pocketOf(raw,raw.jigName);if(pocket===undefined)return null;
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
      uid,srcId:safeId(raw.srcId),objId:objIds.get(Number(raw.objId))??null,...objIds.has(Number(raw.objId))?{}:inGroup(raw),
      outline:points(raw.outline,3).map(wide),holes:holes(raw.holes).map(wide),drilled:drilled(raw.drilled).map(wide),
      slots:slots(raw.slots).map(sl=>sl.map(wide)),curves,cuts:cutLines(raw.cuts),color:plateColorKey(raw.color),
      x:num(raw.x),y:num(raw.y),rot:deg(raw.rot),
      flip:!!raw.flip,thick:plateThick(raw.thick),z:num(raw.z,0,-100,200),
      group:['前','後','側','其他'].includes(raw.group)?raw.group:'其他',
      visible:raw.visible!==false,
      isJig:!!raw.isJig||!!pocket,template:pocket?null:templateKind(raw.template),...pocket?{pocket}:{},jigName:String(raw.jigName??'').slice(0,40),
      machiningNotes:notes(raw.machiningNotes,sx),diff:sx===1&&!pocket?cleanDiff(raw.diff):null
    };
  }).filter(Boolean);
  const cleanAux=Array.isArray(data.auxLines)?data.auxLines.slice(0,50).map((raw,idx)=>{
    const line=cleanLine(raw);
    return{id:idx+1,...line,
      datumIdx:raw.datumIdx===null||raw.datumIdx===undefined?null:Math.trunc(num(raw.datumIdx,0,0,10000)),
      tag:['R','L','T','B'].includes(raw.tag)?raw.tag:null};
  }):[];
  const cleanSpring=Array.isArray(data.springSlots)?data.springSlots.slice(0,50).map(springSlot):[];
  const cleanCutouts=Array.isArray(data.cutouts)?data.cutouts.slice(0,50).map(cutout):[];
  const cleanMarks=Array.isArray(data.machines)?data.machines.slice(0,100).map(mark):[];
  const cleanRollers=Array.isArray(data.rollers)?data.rollers.slice(0,100).map((raw,idx)=>{
    if(!raw||typeof raw!=='object')throw new Error('bad roller');
    return{id:idx+1,uid:Math.trunc(num(raw.uid,0,0,100000)),
      holeIdx:Math.trunc(num(raw.holeIdx,0,0,10000)),
      dia:ROLLER_SIZES.includes(Number(raw.dia))?Number(raw.dia):13,...raw.side==='bottom'?{side:'bottom'}:{},...num(raw.lift,0,0,ROLLER_LIFT)?{lift:num(raw.lift,0,0,ROLLER_LIFT)}:{},...cleanFace(raw)};
  }).filter(r=>cleanInstances.some(i=>i.uid===r.uid&&i.holes[r.holeIdx])):[];
  const cleanChassisDrills=Array.isArray(data.chassisDrills)?data.chassisDrills.slice(0,CHASSIS_DRILL.max).map(raw=>{
    if(!raw||typeof raw!=='object')throw new Error('bad chassis hole');
    return{id:Math.trunc(num(raw.id,0,0,100000)),x:num(raw.x,0,-CHASSIS_LIMITS.xy,CHASSIS_LIMITS.xy),y:num(raw.y,0,-CHASSIS_LIMITS.xy,CHASSIS_LIMITS.xy),
      d:num(raw.d,CHASSIS_DRILL.d[0],CHASSIS_DRILL.d[1],CHASSIS_DRILL.d[2]),mirror:!!raw.mirror,chassis:String(raw.chassis??'').slice(0,60)};
  }).filter((d,i,all)=>d.id>0&&all.findIndex(o=>o.id===d.id)===i):[]; // the marks refer to them by id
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
        const pocket=pocketOf(raw,raw.name);if(pocket===undefined)return null;
        const o=raw.obj&&typeof raw.obj==='object'?raw.obj:null;
        if(o&&!setKeys.has(String(o.key)))setKeys.set(String(o.key),idx+1);
        const thick=pocket?pocketThick({pocket}):[1.5,2,3,4,5].includes(Number(raw.thick))?Number(raw.thick):3;
        // older files: a piece of an object as it sat there, a piece on its own a jig
        return{id:idx+1,name:String(raw.name??'').slice(0,40),
          nameEn:String(raw.nameEn??'').slice(0,60),srcId:safeId(raw.srcId),
          outline:points(raw.outline,3),holes:holes(raw.holes),slots:slots(raw.slots),
          cuts:cutLines(raw.cuts),drilled:drilled(raw.drilled),color:plateColorKey(raw.color),
          isJig:typeof raw.isJig==='boolean'?raw.isJig:o?o.isJig!==false:true,template:pocket?null:templateKind(raw.template),...pocket?{pocket}:{},
          flip:typeof raw.flip==='boolean'?raw.flip:!!(o&&o.flip),
          carbon:plateThick(raw.carbon??(o?o.thick:thick)),thick,
          notes:Array.isArray(raw.notes)?raw.notes.slice(0,100).map(n=>({
            type:['chamfer','note'].includes(n&&n.type)?n.type:'note',
            x:num(n&&n.x),y:num(n&&n.y),text:String((n&&n.text)??'').slice(0,300)})):[],
          obj:o?{key:setKeys.get(String(o.key)),name:String(o.name??'').slice(0,40),objRot:deg(o.objRot),isJig:o.isJig!==false,thick:plateThick(o.thick),
            x:num(o.x),y:num(o.y),z:num(o.z,0,-100,200),rot:deg(o.rot),flip:!!o.flip}:null,
          fileBase:/^[0-9A-Za-z_-]+$/.test(String(raw.fileBase??''))?String(raw.fileBase).slice(0,60):'jig-'+(idx+1)};
      }).filter(Boolean)};
  }
  const springTable=cleanTable(data.springTable)||tableFrom(S.springMine),cleanMoving=cleanMotions(data.motions,cleanInstances,objIds,springTable,lostMotions),lostCoils=[],cleanSprings=cleanCoils(data,cleanMoving,cleanInstances,springTable,lostCoils);
  lostMotions.push(...lostCoils.map(id=>t('motion.coilNo',{0:id})));
  const lostScrews=[],cleanedScrews=cleanScrews(data.screws,cleanInstances,lostScrews);lostMotions.push(...lostScrews.map(id=>t('screw.no',{0:id})));
  const lostBrakes=[],cleanedBrakes=cleanBrakes(data.brakes,cleanInstances,lostBrakes);lostMotions.push(...lostBrakes.map(id=>t('brake.no',{0:id})));
  let cleanAuxForUid=cleanInstances.some(i=>i.uid===Math.trunc(Number(data.auxForUid)))
    ?Math.trunc(Number(data.auxForUid)):null;
  if(!cleanAuxForUid&&cleanSpring.length&&cleanInstances.length)
    cleanAuxForUid=cleanInstances[cleanInstances.length-1].uid;
  // pending lists only make sense for a known target plate; select the last item of each list
  const last=list=>list.length?list[list.length-1].id:null,pend=list=>cleanAuxForUid?list:[];
  const aux=pend(cleanAux),springs=pend(cleanSpring),cuts=pend(cleanCutouts),marks=pend(cleanMarks);
  return{instances:flattenBlocks(layerBlocks(cleanInstances,cleanObjects)),selectedUid:Math.trunc(Number(data.selectedUid)),
    objects:cleanObjects.filter(o=>cleanInstances.some(i=>i.objId===o.id)),
    selectedObjId:objIds.get(Number(data.selectedObjId))??null,
    groups:cleanGroups.filter(g=>cleanInstances.some(i=>grpOf(i,cleanObjects)===g.id)),selectedGroupId:grpIds.get(Number(data.selectedGroupId??NaN))??null,
    auxForUid:cleanAuxForUid,auxLines:aux,selectedAuxId:last(aux),
    springSlots:springs,selectedSpringId:last(springs),cutouts:cuts,selectedCutoutId:last(cuts),
    marks,selectedMarkId:last(marks),rollers:cleanRollers,selectedRollerId:last(cleanRollers),
    chassisDrills:cleanChassisDrills,selectedChassisDrillId:last(cleanChassisDrills),
    measures:cleanMeasures,selectedMeasureId:last(cleanMeasures),
    motions:cleanMoving,selectedMotionId:last(cleanMoving),coils:cleanSprings,selectedCoilId:cleanSprings.some(q=>q.id===data.selectedCoilId)?data.selectedCoilId:null,brakes:cleanedBrakes,selectedBrakeId:null,screws:cleanedScrews,selectedScrewId:null,springTable,corner:cleanCorner(data.corner),jigSet:cleanSet};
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
// The design and the settings of a project file, as they are now; the draft keeps the same two.
export function designData(){
  return{
    ...Object.fromEntries(DESIGN_LISTS.flatMap(d=>[[d.file,S[d.key]],[d.selFile,S[d.sel]]])),
    ...(S.motions.length||S.coils.length||S.corner.flex.on?{springTable:S.springTable}:{}),corner:S.corner,
    jig:null, // always null; older versions of the app read this key
    auxForUid:S.auxForUid,jigSet:S.jigSet,tool:S.tool,cutMode:S.cutMode
  };
}
export function settingsData(){
  return{stlThickness:$('#stlThick').value,jigHold:$('#jigHold').checked,jigGap:jigGapValue(),frameOn:S.frameOn,snapOn:S.snapOn,glShow:S.glShow,glTree:S.glTree,glRollers:S.glRollers,glScrews:S.glScrews,glBox:S.glBox,glProps:S.glProps,loopFace:S.loopFace,motionSpeed:S.motionSpeed};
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
      language:S.locale, // for information: opening a project never changes the language of the page
      notes:S.projectMeta.notes||'',
      sourcePlates:collectSourcePlates()
    },
    design:designData(),
    settings:settingsData(),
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
// Put a saved design on the board. Throws before anything changes when the data is not usable.
// Returns a text on what was left out, or ''.
export function loadDesign(design,settings,meta,undoable=false){
  const lost=[],lostMotions=[],clean=sanitizeImportedDesign(design,lost,lostMotions);
  if(undoable)pushHistory();
  assignDesignLists(clean);
  S.projectMeta=meta;
  if(settings.stlThickness&&['plate','2','3','4','5'].includes(String(settings.stlThickness))){
    $('#stlThick').value=String(settings.stlThickness);
    if($('#glOverlay').classList.contains('open'))build3D();
  }
  // the holding structure: on, with the usual gap, unless the file says otherwise (older files do not)
  $('#jigHold').checked=typeof settings.jigHold==='boolean'?settings.jigHold:true;
  $('#jigGap').value=String(jigGapValue(settings.jigGap??null));
  $('#jigGap').disabled=!$('#jigHold').checked;
  S.glShow=GL_SHOW.includes(settings.glShow)?settings.glShow:'jig'; // what the 3D view shows; older files: the jigs
  S.glRollers=settings.glRollers!==false;S.glScrews=settings.glScrews!==false;S.glBox=settings.glBox!==false;S.glTree=settings.glTree!==false;S.glProps=settings.glProps!==false; // the panels of the 3D view
  S.loopFace=['full','top','bottom'].includes(settings.loopFace)?settings.loopFace:'full'; // what a new outline loop follows; older files: the whole height
  S.motionSpeed=MOTION_SPEEDS.includes(settings.motionSpeed)?settings.motionSpeed:0.1;
  if(typeof settings.frameOn==='boolean'){S.frameOn=settings.frameOn;$('#frameToggle').classList.toggle('on',S.frameOn);}
  if(typeof settings.snapOn==='boolean')setSnap(settings.snapOn);
  if(['design','free','holes'].includes(design.cutMode))setCutMode(design.cutMode);
  // 'layers' and 'hole' were tools of their own in older files
  if(design.tool==='hole'){setCutMode('design');showTab('#tabOpenings');}
  setTool(['move','cut','roller','brake','ruler','motion'].includes(design.tool)?design.tool:design.tool==='layers'?'move':'cut');
  refresh();
  return(lost.length?t('punct.clauseSep')+t('pocket.lost',{0:listJoin(lost)}):'')+(lostMotions.length?t('punct.clauseSep')+t('motion.lost',{0:listJoin([...new Set(lostMotions)])}):'');
}
// An empty board without name, notes or jig set. Undo brings the design back.
export function newProject(){
  pushHistory();
  assignDesignLists({});
  S.projectMeta={name:'',createdAt:null,modifiedAt:null,notes:''};
  refresh();pageDone('project');toast(t('project.newDone'));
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
  const lost=loadDesign(design,settings,{
    name:String(meta.name||t('exporters.004')).slice(0,60),
    createdAt:typeof meta.createdAt==='string'?meta.createdAt:null,
    modifiedAt:typeof meta.modifiedAt==='string'?meta.modifiedAt:null,
    notes:String(meta.notes||'').slice(0,500)
  },true);
  toast(t('exporters.010', { 0: S.projectMeta.name, 1: S.instances.length })
    +(S.auxLines.length?t('exporters.011', { 0: S.auxLines.length }):'')
    +(S.springSlots.length?t('exporters.012', { 0: S.springSlots.length }):'')
    +(S.cutouts.length?t('exporters.013', { 0: S.cutouts.length }):'')
    +(S.jigSet.pieces.length?t('exporters.014', { 0: S.jigSet.pieces.length }):'')
    +(converted?t('exporters.015'):'')
    +versionNote+lost,lost?8000:undefined);
}
// Line of the first character that breaks the JSON syntax. The error of JSON.parse often has no
// position, and its wording differs between browsers.
export function jsonErrorLine(txt){
  const STRING=/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const SCALAR=/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
  let i=0;
  const skip=()=>{while(i<txt.length&&' \t\r\n'.includes(txt[i]))i++;};
  const match=re=>{re.lastIndex=i;if(!re.test(txt))return false;i=re.lastIndex;return true;};
  const value=()=>{
    skip();
    const open=txt[i],close=open==='['?']':open==='{'?'}':null;
    if(!close)return match(STRING)||match(SCALAR);
    i++;skip();
    if(txt[i]===close){i++;return true;}
    for(;;){
      if(open==='{'){skip();if(!match(STRING))return false;skip();if(txt[i]!==':')return false;i++;}
      if(!value())return false;
      skip();
      if(txt[i]===close){i++;return true;}
      if(txt[i]!==',')return false;
      i++;
    }
  };
  if(value())skip(); // a complete value: the error is whatever follows it
  return txt.slice(0,i).split('\n').length;
}

export function openProjectFile(file){
  if(!file)return;
  file.text().then(txt=>{
    if(openedAsStep(txt,file.name))return;
    let data;
    try{data=JSON.parse(txt);}catch(err){toast(t('exporters.033',{0:t('project.syntax',{0:jsonErrorLine(txt)})}),6000);return;}
    if(openedAsTrack(data))return;
    try{
      applyProjectData(data,file.name);pageDone('project');
    }catch(err){
      toast(t('exporters.016'));
    }
  });
}
/* drag & drop project open */

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initExporters(){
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
  $('#newProject').onclick=newProject;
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

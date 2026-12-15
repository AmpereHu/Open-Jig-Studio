// Open Jig Studio — guide-line (aux line) jig design: cut/hole tools, datum lines, design preview drawing.
import { CV } from './app.js';
import { W2S, canvas, ctx, draw, drawPill, outlineScreenPath, platePath, refresh } from './canvas2d.js';
import { exportSTL } from './exporters.js';
import { circlePoly, cleanPoly, cloneJSON, cutHoles, holeInSlot, mergeOpening, pointInPolyInclusive, polyEdgeDist, polyInsidePoly, polyMinDist, polygonIntersectionLoops, polygonUnionLoops, replaceSlots, segmentsProperlyCross, OPENING_TOUCH } from './geometry.js';
import { createObject } from './objects.js';
import { bakePendingCutouts, bakePendingMarks, bakePendingSpring } from './slots.js';
import { $, $$, D2R, S, bboxOf, centroid, clamp, escapeHTML, fmt, invXform, isTypingTarget, pointInPoly, polyArea, pushHistory, sel, toast, worldOutline, xform, clearPendingDesign, noteHTML, statHTML, objectPlates, selObj, selectPlate } from './state.js';
import { listJoin, t } from './i18n.js';

/* ---------- tools: cut & hole ---------- */


 // datumHole={idx,x,y} local; holePick=[idx,idx]
export function setTool(tool){
  S.tool=tool;
  // these tools work on one plate: go from a whole object to its top visible plate
  if((tool==='cut'||tool==='hole')&&selObj()){
    const plates=objectPlates(S.selectedObjId),shown=plates.filter(i=>i.visible);
    selectPlate((shown.length?shown:plates).at(-1).uid);refresh();
  }
  $$('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===tool));
  $('#cutSec').classList.toggle('show',tool==='cut');
  $('#holeSec').classList.toggle('show',tool==='hole');
  const rs=$('#rollerSec');if(rs)rs.classList.toggle('show',tool==='roller');
  const ms=$('#rulerSec');if(ms)ms.classList.toggle('show',tool==='ruler');
  $$('#bottomNav button').forEach(b=>{
    if(['move','cut','hole','layers'].includes(b.dataset.nav))b.classList.toggle('on',b.dataset.nav===tool);
  });
  if(tool==='cut'){
    if(S.cutMode==='design')renderAuxUI();
    else{ensureRefLine();syncParamsFromRef();}
  }
  draw();
}
// Locale-dependent hint only; safe to call on language change (unlike setCutMode, which resets hole picks).
export function renderCutModeHint(){
  $('#cutModeHint').textContent=t(S.cutMode==='design'?'guide.041':S.cutMode==='holes'?'guide.042':'guide.043');
}
// Default name for a freshly cut jig, e.g. "My jig (Plate #15)".
export function defaultJigName(srcId){return t('exporters.025',{0:srcId});}
export function setCutMode(mode){
  S.cutMode=mode;
  $$('#cutModeSeg button').forEach(x=>x.classList.toggle('on',x.dataset.mode===mode));
  $('#designControls').style.display=mode==='design'?'block':'none';
  $('#refCutControls').style.display=mode==='design'?'none':'block';
  $('#holeOffsetWrap').style.display=mode==='holes'?'flex':'none';
  renderCutModeHint();
  if(mode==='holes')S.holePick=[];
  if(mode==='design')renderAuxUI();
  if(mode!=='design'){ensureRefLine();syncParamsFromRef();}
  syncDatumUI();draw();
}
function setHoleDia(d){
  S.holeDia=d;
  $$('#holeDia button').forEach(x=>x.classList.toggle('on',Math.abs(parseFloat(x.dataset.dia)-d)<1e-9));
  const el=$('#holeDiaCustom');if(el&&document.activeElement!==el)el.value=fmt(d,1);
  draw();
}
/* Reference-line cut: the user drags a line on the canvas (endpoints a->b,
   world mm). Removal side is removeSign relative to the line direction.
   Converted to a half-plane in plate local coords: remove where n·p > d. */
export function ensureRefLine(){
  const inst=sel();if(!inst)return;
  if(S.refLine&&S.refForUid===inst.uid)return;
  const bb=bboxOf(inst.outline);
  const lx=clamp(bb.w*0.3,8,32);
  S.refLine={a:xform(inst,[lx,-bb.h/2-14]),b:xform(inst,[lx,bb.h/2+14])};
  S.removeSign=1;S.refForUid=inst.uid;S.datumHole=null;S.holePick=[];
}
export function refPlane(inst){
  ensureRefLine();
  const a=invXform(inst,S.refLine.a),b=invXform(inst,S.refLine.b);
  let ux=b[0]-a[0],uy=b[1]-a[1];const L=Math.hypot(ux,uy)||1;ux/=L;uy/=L;
  const n=[uy*S.removeSign,-ux*S.removeSign];
  return{n,d:n[0]*a[0]+n[1]*a[1],aL:a,bL:b,u:[ux,uy]};
}
export function cutPlanes(){
  const inst=sel();if(!inst)return[];
  const pl=refPlane(inst);
  const planes=[{n:pl.n,d:pl.d}];
  if($('#cutSym').checked)planes.push({n:[-pl.n[0],-pl.n[1]],d:pl.d});
  return planes;
}
export function syncParamsFromRef(){
  const inst=sel();if(!inst||!S.refLine)return;
  const pl=refPlane(inst);
  const base={right:[1,0],left:[-1,0],top:[0,1],bottom:[0,-1]}[S.cutDir];
  const cross=base[0]*pl.n[1]-base[1]*pl.n[0],dot=base[0]*pl.n[0]+base[1]*pl.n[1];
  $('#cutDist').value=fmt(pl.d,2);
  $('#cutAngle').value=fmt(Math.atan2(cross,dot)/D2R,1);
  syncDatumUI();
}
export function syncRefFromParams(){
  const inst=sel();if(!inst)return;
  const dist=parseFloat($('#cutDist').value)||0;
  const ang=(parseFloat($('#cutAngle').value)||0)*D2R;
  const base={right:[1,0],left:[-1,0],top:[0,1],bottom:[0,-1]}[S.cutDir];
  const n=[base[0]*Math.cos(ang)-base[1]*Math.sin(ang),base[0]*Math.sin(ang)+base[1]*Math.cos(ang)];
  const u=[-n[1],n[0]]; // line direction; n0=[u.y,-u.x]=n so removeSign=+1
  const bb=bboxOf(inst.outline),L=Math.max(bb.w,bb.h)/2+16;
  const c=[n[0]*dist,n[1]*dist];
  S.refLine={a:xform(inst,[c[0]-u[0]*L,c[1]-u[1]*L]),b:xform(inst,[c[0]+u[0]*L,c[1]+u[1]*L])};
  S.removeSign=1;S.refForUid=inst.uid;
}
export function holeWorld(inst,idx){const h=inst.holes[idx];return h?xform(inst,[h[0],h[1]]):null;}
export function nearestHole(inst,worldPt,maxScreenPx){
  let best=null;
  inst.holes.forEach((h,idx)=>{
    const w=xform(inst,[h[0],h[1]]),sp=W2S(w),tp=W2S(worldPt);
    const d=Math.hypot(sp[0]-tp[0],sp[1]-tp[1]);
    if(d<=maxScreenPx&&(!best||d<best.d))best={idx,d,world:w,local:[h[0],h[1]]};
  });
  return best;
}
export function snapRefPoint(worldPt){
  const inst=sel();if(!inst)return{pt:worldPt,hole:null};
  const hit=nearestHole(inst,worldPt,22);
  if(hit)return{pt:hit.world,hole:hit};
  if(S.snapOn)return{pt:[Math.round(worldPt[0]*2)/2,Math.round(worldPt[1]*2)/2],hole:null};
  return{pt:worldPt,hole:null};
}
export function setDatum(hit){
  S.datumHole={idx:hit.idx,x:hit.local[0],y:hit.local[1]};
  syncDatumUI();
}
export function datumDistance(){
  const inst=sel();if(!inst||!S.datumHole)return null;
  const pl=refPlane(inst);
  return pl.n[0]*S.datumHole.x+pl.n[1]*S.datumHole.y-pl.d; // signed: + = datum in removal side
}
export function syncDatumUI(){
  const info=$('#datumInfo');if(!info)return;
  if(S.cutMode==='holes'&&S.holePick.length<2){
    info.textContent=t('guide.045')+S.holePick.length+t('guide.046');
  }else if(S.datumHole){
    const d=datumDistance();
    info.textContent=t('guide.047')+(S.datumHole.idx+1)+t('guide.048')+fmt(S.datumHole.x)+', '+fmt(S.datumHole.y)+t('punct.close')
      +(d===null?'':t('guide.049')+fmt(Math.abs(d),2)+' mm'+t('punct.open')+(d>0?t('guide.050'):t('guide.051'))+t('punct.close'));
    if(document.activeElement!==$('#datumDist'))$('#datumDist').value=d===null?'0':fmt(Math.abs(d),1);
  }else{
    info.textContent=t('guide.052');
  }
}
export function setDatumDistance(target){
  target=Math.max(0,Math.round(target*10)/10);
  const inst=sel();if(!inst)return;
  if(S.cutMode==='holes'&&S.holePick.length===2){
    $('#holeOffset').value=fmt(target,1);buildHoleLine();syncParamsFromRef();syncDatumUI();draw();return;
  }
  if(!S.datumHole){toast(t('guide.053'));return;}
  const pl=refPlane(inst);
  const cur=pl.n[0]*S.datumHole.x+pl.n[1]*S.datumHole.y-pl.d;
  const sign=cur>0?1:-1;
  const dNew=pl.n[0]*S.datumHole.x+pl.n[1]*S.datumHole.y-sign*target;
  const delta=dNew-pl.d;
  S.refLine={a:xform(inst,[pl.aL[0]+pl.n[0]*delta,pl.aL[1]+pl.n[1]*delta]),
           b:xform(inst,[pl.bL[0]+pl.n[0]*delta,pl.bL[1]+pl.n[1]*delta])};
  syncParamsFromRef();syncDatumUI();draw();
}
export function buildHoleLine(){
  const inst=sel();if(!inst||S.holePick.length!==2)return;
  const h1=inst.holes[S.holePick[0]],h2=inst.holes[S.holePick[1]];
  if(!h1||!h2)return;
  let ux=h2[0]-h1[0],uy=h2[1]-h1[1];const L=Math.hypot(ux,uy)||1;ux/=L;uy/=L;
  const n=[uy*S.removeSign,-ux*S.removeSign];
  const off=parseFloat($('#holeOffset').value)||0;
  const ext=20;
  S.refLine={
    a:xform(inst,[h1[0]-ux*ext+n[0]*off,h1[1]-uy*ext+n[1]*off]),
    b:xform(inst,[h2[0]+ux*ext+n[0]*off,h2[1]+uy*ext+n[1]*off])};
  S.refForUid=inst.uid;
  S.datumHole={idx:S.holePick[0],x:h1[0],y:h1[1]};
}
export function clipKeep(pts,plane){ // Sutherland–Hodgman, keep n·p <= d
  const out=[];
  for(let i=0;i<pts.length;i++){
    const cur=pts[i],nxt=pts[(i+1)%pts.length];
    const dc=plane.n[0]*cur[0]+plane.n[1]*cur[1]-plane.d;
    const dn=plane.n[0]*nxt[0]+plane.n[1]*nxt[1]-plane.d;
    if(dc<=0)out.push(cur);
    if((dc<0&&dn>0)||(dc>0&&dn<0)){
      const k=dc/(dc-dn);
      out.push([cur[0]+(nxt[0]-cur[0])*k,cur[1]+(nxt[1]-cur[1])*k]);
    }
  }
  return out;
}
export function drawToolPreview(){
  const inst=sel();if(!inst||!inst.visible)return;
  if(S.tool==='cut'&&S.cutMode==='design'){drawDesignPreview();}
  if(S.tool==='cut'&&S.cutMode!=='design'){
    const planes=cutPlanes();
    ctx.save();ctx.clip(platePath(inst),'evenodd');
    planes.forEach(pl=>{
      // removed region polygon (big quad beyond line), local -> screen
      const u=[-pl.n[1],pl.n[0]],L=220;
      const quad=[[pl.n[0]*pl.d+u[0]*L,pl.n[1]*pl.d+u[1]*L],
                  [pl.n[0]*pl.d-u[0]*L,pl.n[1]*pl.d-u[1]*L],
                  [pl.n[0]*(pl.d+L)-u[0]*L,pl.n[1]*(pl.d+L)-u[1]*L],
                  [pl.n[0]*(pl.d+L)+u[0]*L,pl.n[1]*(pl.d+L)+u[1]*L]]
        .map(p=>W2S(xform(inst,p)));
      ctx.fillStyle=CV.removeFill;
      ctx.beginPath();ctx.moveTo(quad[0][0],quad[0][1]);quad.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();ctx.fill();
      const a=W2S(xform(inst,[pl.n[0]*pl.d+t[0]*L,pl.n[1]*pl.d+t[1]*L]));
      const b=W2S(xform(inst,[pl.n[0]*pl.d-t[0]*L,pl.n[1]*pl.d-t[1]*L]));
      ctx.strokeStyle=CV.remove;ctx.lineWidth=2.2;ctx.setLineDash([8,4]);
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();ctx.setLineDash([]);
    });
    ctx.restore();
    // reference line + draggable handles + readouts
    ensureRefLine();
    const aS=W2S(S.refLine.a),bS=W2S(S.refLine.b);
    const dx=bS[0]-aS[0],dy=bS[1]-aS[1],LL=Math.hypot(dx,dy)||1;
    const ext=46,ex=dx/LL*ext,ey=dy/LL*ext;
    // scribe mark: thin solid line, faint extension
    ctx.strokeStyle=CV.removeFillStrong;ctx.lineWidth=1.2;
    ctx.beginPath();ctx.moveTo(aS[0]-ex,aS[1]-ey);ctx.lineTo(aS[0],aS[1]);
    ctx.moveTo(bS[0],bS[1]);ctx.lineTo(bS[0]+ex,bS[1]+ey);ctx.stroke();
    ctx.strokeStyle=CV.remove;ctx.lineWidth=1.7;
    ctx.beginPath();ctx.moveTo(aS[0],aS[1]);ctx.lineTo(bS[0],bS[1]);ctx.stroke();
    // symmetric mirror line
    if($('#cutSym').checked&&planes[1]){
      const pl=planes[1],u=[-pl.n[1],pl.n[0]];
      const p1=W2S(xform(inst,[pl.n[0]*pl.d+u[0]*160,pl.n[1]*pl.d+u[1]*160]));
      const p2=W2S(xform(inst,[pl.n[0]*pl.d-u[0]*160,pl.n[1]*pl.d-u[1]*160]));
      ctx.strokeStyle=CV.removeLine;ctx.lineWidth=2;ctx.setLineDash([9,5]);
      ctx.beginPath();ctx.moveTo(p1[0],p1[1]);ctx.lineTo(p2[0],p2[1]);ctx.stroke();ctx.setLineDash([]);
    }
    [['a',aS],['b',bS]].forEach(([k,p])=>{
      // endpoint scribe mark: crosshair ticks + drag handle ring
      ctx.strokeStyle=CV.remove;ctx.lineWidth=1.7;
      ctx.beginPath();
      ctx.moveTo(p[0]-13,p[1]);ctx.lineTo(p[0]+13,p[1]);
      ctx.moveTo(p[0],p[1]-13);ctx.lineTo(p[0],p[1]+13);ctx.stroke();
      ctx.beginPath();ctx.arc(p[0],p[1],11,0,Math.PI*2);
      ctx.fillStyle='rgba(255,255,255,.88)';ctx.fill();ctx.strokeStyle=CV.remove;ctx.lineWidth=2.2;ctx.stroke();
      ctx.fillStyle=CV.remove;ctx.font='900 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
      ctx.fillText(k.toUpperCase(),p[0],p[1]+4);
    });
    // datum / picked hole markers
    const markHole=(idx,label)=>{
      const w=holeWorld(inst,idx);if(!w)return;const p=W2S(w);
      ctx.beginPath();ctx.arc(p[0],p[1],13,0,Math.PI*2);
      ctx.strokeStyle=CV.sel;ctx.lineWidth=2.4;ctx.stroke();
      ctx.beginPath();ctx.moveTo(p[0]-17,p[1]);ctx.lineTo(p[0]+17,p[1]);
      ctx.moveTo(p[0],p[1]-17);ctx.lineTo(p[0],p[1]+17);
      ctx.strokeStyle=CV.selBox;ctx.lineWidth=1.4;ctx.stroke();
      ctx.fillStyle=CV.sel;ctx.font='900 11.5px "Noto Sans TC",sans-serif';ctx.textAlign='center';
      ctx.fillText(label,p[0],p[1]-20);
    };
    if(S.cutMode==='holes')S.holePick.forEach((idx,i)=>markHole(idx,t('guide.001')+(i+1)));
    else if(S.datumHole)markHole(S.datumHole.idx,t('guide.002'));
    const pl0=refPlane(inst);
    const mid=[(aS[0]+bS[0])/2,(aS[1]+bS[1])/2];
    // removal / keep side labels
    const nWorld=(()=>{const p=xform(inst,[pl0.aL[0]+pl0.n[0]*10,pl0.aL[1]+pl0.n[1]*10]);
      const q=W2S(p),vx=q[0]-aS[0],vy=q[1]-aS[1],l=Math.hypot(vx,vy)||1;return[vx/l,vy/l];})();
    ctx.font='900 12px "Noto Sans TC",sans-serif';ctx.textAlign='center';
    ctx.fillStyle=CV.remove;ctx.fillText(t('guide.003'),mid[0]+nWorld[0]*30,mid[1]+nWorld[1]*30+4);
    ctx.fillStyle=CV.keep;ctx.fillText(t('guide.004'),mid[0]-nWorld[0]*30,mid[1]-nWorld[1]*30+4);
    const angDeg=((Math.atan2(-(S.refLine.b[1]-S.refLine.a[1]),S.refLine.b[0]-S.refLine.a[0])/D2R)+180)%180;
    const dd=datumDistance();
    const label=t('guide.005')+fmt(angDeg,1)+'° · '+t('guide.006')+fmt(Math.abs(pl0.d),2)+' mm'
      +(dd===null?'':' · '+t('guide.007')+fmt(Math.abs(dd),2)+' mm');
    drawPill(label,mid[0],mid[1]-33,CV.labelBg,{font:'600 12px "IBM Plex Mono",monospace',pad:18,h:26,clamp:true});
  }
  if(S.tool==='hole'&&S.holeMode==='delete'){
    const tg=S.holeDelHover;
    if(tg){
      ctx.save();ctx.strokeStyle=CV.remove;ctx.lineWidth=2.6;ctx.fillStyle='rgba('+CV.removeRGB+',0.35)';
      ctx.beginPath();
      if(tg.kind==='hole'&&inst.holes[tg.idx]){
        const h=inst.holes[tg.idx],c=W2S(xform(inst,[h[0],h[1]]));
        ctx.arc(c[0],c[1],Math.max(h[2]*S.view.scale,4),0,Math.PI*2);
      }else if(tg.kind==='slot'&&inst.slots[tg.idx]){
        const sp=inst.slots[tg.idx].map(p=>W2S(xform(inst,p)));
        ctx.moveTo(sp[0][0],sp[0][1]);sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();
      }
      ctx.fill();ctx.stroke();ctx.restore();
    }
  }else if(S.tool==='hole'){
    const pending=pendingNewHoles(inst);
    const plan=planNewHoles(inst,pending.map(q=>q.hole));
    const invalid=pending.some(q=>!pointInPoly(q.hole[0],q.hole[1],inst.outline))||plan.errors.length>0;
    if(!invalid)plan.merged.forEach(poly=>{ // preview of the merged opening
      const sp=poly.map(p=>W2S(xform(inst,p)));
      ctx.save();ctx.strokeStyle=CV.sel;ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
      ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();ctx.stroke();
      ctx.restore();
    });
    pending.forEach(({offset:p})=>{
      const c=W2S([inst.x+p[0],inst.y+p[1]]);
      ctx.strokeStyle=invalid?CV.remove:CV.sel;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(c[0],c[1],S.holeDia/2*S.view.scale,0,Math.PI*2);ctx.stroke();
      ctx.beginPath();ctx.moveTo(c[0]-9,c[1]);ctx.lineTo(c[0]+9,c[1]);ctx.moveTo(c[0],c[1]-9);ctx.lineTo(c[0],c[1]+9);ctx.stroke();
    });
  }
}
function applyCut(){
  const inst=sel();if(!inst){toast(t('guide.054'));return;}
  const planes=cutPlanes();
  let outline=inst.outline;
  planes.forEach(pl=>{outline=clipKeep(outline,pl);});
  if(outline.length<3||Math.abs(polyArea(outline))<5){toast(t('guide.055'));return;}
  pushHistory();
  const removedHoles=inst.holes.filter(h=>planes.some(pl=>pl.n[0]*h[0]+pl.n[1]*h[1]>pl.d)).length;
  inst.outline=outline;
  inst.holes=inst.holes.filter(h=>!planes.some(pl=>pl.n[0]*h[0]+pl.n[1]*h[1]>pl.d));
  inst.slots=inst.slots.filter(s=>s.every(p=>!planes.some(pl=>pl.n[0]*p[0]+pl.n[1]*p[1]>pl.d)));
  inst.curves=(inst.curves||[]).filter(cv=>{const pts=Array.isArray(cv[0])?cv:[cv];return pts.every(p=>!planes.some(pl=>pl.n[0]*p[0]+pl.n[1]*p[1]>pl.d));});
  inst.isJig=true;if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  S.datumHole=null;S.holePick=[];syncDatumUI();
  refresh();
  toast(t('guide.056')+(removedHoles?t('guide.057')+removedHoles+t('guide.058'):'')+t('guide.059'));
}
// Reasons new holes cannot be placed: the rim crosses the outline, or the hole overlaps or
// touches another hole or a slot. Coincident or touching holes make the STL mesh non-manifold.
// Plan adding holes: a hole that overlaps existing holes or slots is merged with them into one
// opening (a slot polygon); the hole itself is still added, so it can serve as a datum.
export function planNewHoles(inst,newHoles){
  const errors=[],add=m=>{if(!errors.includes(m))errors.push(m);};
  const holes=inst.holes.slice(),slots=inst.slots.slice(),merged=[];
  newHoles.forEach(h=>{
    const wall=polyEdgeDist(h[0],h[1],inst.outline)-h[2];
    if(!pointInPolyInclusive(h[0],h[1],inst.outline,1e-7)||wall<-1e-6){add(t('slots.097'));return;}
    if(wall<OPENING_TOUCH){add(t('slots.107'));return;}
    if(holeInSlot(h,slots)||holes.some(e=>Math.hypot(h[0]-e[0],h[1]-e[1])+h[2]<=e[2]+1e-6)){add(t('guide.109'));return;}
    const m=mergeOpening(circlePoly(h[0],h[1],h[2]),holes,slots);
    if(m.touch)add(t('slots.102'));
    if(m.island)add(t('slots.103'));
    if(m.failed)add(t('slots.106'));
    // merging only holes that sit inside the new one needs no slot: the larger hole covers them
    const needsSlot=m.slots.length>0||m.holes.some(i=>Math.hypot(h[0]-holes[i][0],h[1]-holes[i][1])+holes[i][2]>h[2]+1e-6);
    if(needsSlot){
      if(!polyInsidePoly(m.poly,inst.outline))add(t('slots.097'));
      else if(polyMinDist(m.poly,inst.outline)<OPENING_TOUCH)add(t('slots.107'));
      replaceSlots(slots,m.slots.map(i=>slots[i]),m.poly);merged.push(m.poly);
    }
    holes.push(h);
  });
  return{errors,holes,slots,merged};
}
// Holes the new-hole tool would add. Offsets are world (screen) mm from the plate centre;
// `hole` is plate-local [x, y, r].
export const HOLE_ARRAY_MAX=20; // holes along each axis
export function pendingNewHoles(inst){
  const num=(id,lo,hi,def)=>{const v=parseFloat($(id).value);return Number.isFinite(v)?clamp(v,lo,hi):def;};
  const hx=num('#holeX',-500,500,0),hy=num('#holeY',-500,500,0);
  const cols=Math.round(num('#holeCols',1,HOLE_ARRAY_MAX,1)),rows=Math.round(num('#holeRows',1,HOLE_ARRAY_MAX,1));
  const px=num('#holePitchX',-200,200,0),py=num('#holePitchY',-200,200,0);
  // an array starts at the X/Y offset and steps by the (signed) pitches
  const pts=[];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++)pts.push([hx+c*px,hy+r*py]);
  if($('#holeSym').checked)pts.slice().forEach(p=>{
    if(!pts.some(q=>Math.abs(q[0]+p[0])<1e-6&&Math.abs(q[1]-p[1])<1e-6))pts.push([-p[0],p[1]]);
  });
  return pts.map(p=>{
    const l=invXform(inst,[inst.x+p[0],inst.y+p[1]]);
    return{offset:p,hole:[Math.round(l[0]*1000)/1000,Math.round(l[1]*1000)/1000,S.holeDia/2]};
  });
}
// Click / drag placement on the canvas: write the offset fields from a world point.
export function setHoleOffsetFromWorld(inst,wx,wy){
  const step=S.snapOn?0.5:0.1,q=v=>Math.round(v/step)*step;
  $('#holeX').value=fmt(q(wx-inst.x),1);$('#holeY').value=fmt(q(wy-inst.y),1);
  draw();
}
function applyNewHoles(){
  const inst=sel();if(!inst){toast(t('guide.060'));return;}
  const holes=pendingNewHoles(inst).map(q=>q.hole);
  if(holes.some(h=>!pointInPoly(h[0],h[1],inst.outline))){toast(t('guide.061'));return;}
  const plan=planNewHoles(inst,holes);
  if(plan.errors.length){toast(t('guide.106')+listJoin(plan.errors));return;}
  pushHistory();
  holes.forEach(h=>inst.holes.push(h)); // appended: existing hole indices stay valid
  inst.slots.splice(0,inst.slots.length,...plan.slots);
  refresh();
  toast(t('guide.062')+holes.length+t('guide.063')+fmt(S.holeDia,1)+t('guide.064')+(plan.merged.length?t('guide.110'):''));
}
// Delete mode: the hole (preferred, nearest centre) or slot under a world point.
export function holeDeleteTarget(inst,wx,wy){
  const l=invXform(inst,[wx,wy]),grab=8/S.view.scale;
  let best=null;
  inst.holes.forEach((h,idx)=>{
    const d=Math.hypot(l[0]-h[0],l[1]-h[1]);
    // a hole merged into an opening is picked only near its centre, so the opening stays clickable
    const reach=holeInSlot(h,inst.slots)?Math.min(h[2],grab):Math.max(h[2],grab);
    if(d<=reach&&(!best||d<best.d))best={kind:'hole',idx,d};
  });
  if(best)return{kind:best.kind,idx:best.idx};
  let slot=null;
  inst.slots.forEach((s,idx)=>{
    if(pointInPoly(l[0],l[1],s)){const a=Math.abs(polyArea(s));if(!slot||a<slot.a)slot={idx,a};}
  });
  return slot?{kind:'slot',idx:slot.idx}:null;
}
// Remove a hole and keep every reference to holes by index pointing at the same hole.
export function removeHole(inst,idx){
  inst.holes.splice(idx,1);
  const fix=v=>v===null||v===undefined?v:v===idx?null:v>idx?v-1:v;
  if(S.auxForUid===inst.uid){
    S.auxLines.forEach(l=>{l.datumIdx=fix(l.datumIdx);});
    S.springSlots.forEach(q=>{q.datumIdx=fix(q.datumIdx);});
  }
  if(S.refForUid===inst.uid){
    if(S.datumHole){const v=fix(S.datumHole.idx);S.datumHole=v===null?null:{...S.datumHole,idx:v};}
    S.holePick=S.holePick.map(fix).filter(v=>v!==null);
  }
  S.rollers=S.rollers.filter(r=>!(r.uid===inst.uid&&r.holeIdx===idx));
  S.rollers.forEach(r=>{if(r.uid===inst.uid)r.holeIdx=fix(r.holeIdx);});
  if(!S.rollers.some(r=>r.id===S.selectedRollerId))S.selectedRollerId=null;
}
export function deleteHoleTarget(inst,tg){
  pushHistory();
  let msg;
  if(tg.kind==='slot'){
    inst.slots.splice(tg.idx,1);msg=t('guide.112');
    // holes the opening had absorbed are cut again: warn if they now overlap each other
    const cut=cutHoles(inst.holes,inst.slots);
    if(cut.some((a,i)=>cut.some((b,j)=>j>i&&Math.hypot(a[0]-b[0],a[1]-b[1])<a[2]+b[2]+1e-6)))msg+=t('guide.113');
  }else{removeHole(inst,tg.idx);msg=t('guide.111',{0:tg.idx+1});}
  S.holeDelHover=null;
  refresh();toast(msg);
}

/* ---------- jig design: auxiliary lines define the cut boundary ----------
   The physical jig does not exist yet. Aux lines (plate-local mm) each define
   a keep half-plane; their intersection with the plate is the product, which
   is exported as STL and 3D-printed into the user's own jig. */
export function auxInst(){const i=sel();return i&&S.auxForUid===i.uid?i:null;}
export function selAux(){return auxInst()?S.auxLines.find(l=>l.id===S.selectedAuxId)||null:null;}
export function deleteAuxLine(id){
  const line=S.auxLines.find(l=>l.id===id);if(!line)return false;
  pushHistory();
  S.auxLines=S.auxLines.filter(l=>l.id!==id);
  if(S.selectedAuxId===id)S.selectedAuxId=S.auxLines.length?S.auxLines[S.auxLines.length-1].id:null;
  refresh();toast(t('guide.065'));
  return true;
}
/* Screen position of the selected line's keep/remove side labels.
   Single source of truth shared by drawing and hit-testing. */
export function auxSideLabelPos(inst,line){
  const pts=auxDisplayPts(line);
  const sp=pts.map(pt=>W2S(xform(inst,pt)));
  // beside the middle of the longest segment: next to a segment its two sides are the line's
  // two sides, which is not true beside the chord of a bent line
  let k=0;
  for(let i=1;i<pts.length-1;i++)if(Math.hypot(sp[i+1][0]-sp[i][0],sp[i+1][1]-sp[i][1])>Math.hypot(sp[k+1][0]-sp[k][0],sp[k+1][1]-sp[k][1]))k=i;
  const pl=segPlane(pts[k],pts[k+1],line.removeSign);
  const q=W2S(xform(inst,[pts[k][0]+pl.n[0]*10,pts[k][1]+pl.n[1]*10]));
  const vx=q[0]-sp[k][0],vy=q[1]-sp[k][1],l=Math.hypot(vx,vy)||1;
  const nW=[vx/l,vy/l];
  const cmid=[(sp[k][0]+sp[k+1][0])/2,(sp[k][1]+sp[k+1][1])/2];
  return{remove:[cmid[0]+nW[0]*34,cmid[1]+nW[1]*34],
         keep:[cmid[0]-nW[0]*34,cmid[1]-nW[1]*34]};
}
/* Clicking the remove-side label deletes that guide line. */
export function hitAuxRemoveLabel(x,y){
  const inst=auxInst(),line=selAux();
  if(!inst||!line)return null;
  const pos=auxSideLabelPos(inst,line).remove;
  return (Math.abs(x-pos[0])<=30&&Math.abs(y-pos[1])<=16)?line:null;
}
export function auxDisplayPts(line){
  return line.pts.map(p=>[p[0],p[1]]);
}
export function segPlane(a,b,sign){
  let ux=b[0]-a[0],uy=b[1]-a[1];const L=Math.hypot(ux,uy)||1;ux/=L;uy/=L;
  const n=[uy*sign,-ux*sign];
  return{n,d:n[0]*a[0]+n[1]*a[1],u:[ux,uy]};
}
/* Design cut. Each aux line, its first and last segments extended to infinity, splits the plane
   in two; it keeps one side (removeSign 1: the left of its direction) and "flip keep side" keeps
   exactly the other one, so a bent line can remove just the corner it encloses. A mirrored line
   that lies on one side of x=0 acts on that half of the plate and its mirror image on the other
   half, so flipping a symmetric end cut keeps both ends; a mirrored line that crosses x=0 keeps
   the intersection with its mirror. The kept region is the plate ∩ every line's region and can
   fall apart into several pieces; applying the cut turns each piece into its own jig. */
const CUT_MIN_PIECE_AREA=1; // mm²; thinner slivers count as removed
// The side of polyline pts within box (an axis-aligned rectangle containing every point), or
// null when the line, with its ends extended to the box, crosses itself.
export function auxSideRegion(pts,sign,box){
  const bb=bboxOf(box),x0=bb.x0,y0=bb.y0,x1=bb.x1,y1=bb.y1,W=x1-x0,H=y1-y0;
  const exit=(p,u)=>{ // where the ray p + t·u leaves the box
    let tt=Infinity;
    if(u[0]>1e-12)tt=Math.min(tt,(x1-p[0])/u[0]);else if(u[0]<-1e-12)tt=Math.min(tt,(x0-p[0])/u[0]);
    if(u[1]>1e-12)tt=Math.min(tt,(y1-p[1])/u[1]);else if(u[1]<-1e-12)tt=Math.min(tt,(y0-p[1])/u[1]);
    return[p[0]+u[0]*tt,p[1]+u[1]*tt];
  };
  const dir=(a,b)=>{const L=Math.hypot(b[0]-a[0],b[1]-a[1]);return[(b[0]-a[0])/L,(b[1]-a[1])/L];};
  const n=pts.length,u0=dir(pts[0],pts[1]),un=dir(pts[n-2],pts[n-1]);
  let path=[exit(pts[0],[-u0[0],-u0[1]]),...pts,exit(pts[n-1],un)];
  for(let i=0;i<path.length-1;i++)for(let j=i+2;j<path.length-1;j++)
    if(segmentsProperlyCross(path[i],path[i+1],path[j],path[j+1]))return null;
  if(sign<0)path=path.reverse(); // keep the right side = the left of the reversed line
  // close along the box boundary counter-clockwise from the path's end back to its start
  const per=q=>Math.abs(q[1]-y0)<1e-9?q[0]-x0:Math.abs(q[0]-x1)<1e-9?W+q[1]-y0
    :Math.abs(q[1]-y1)<1e-9?W+H+x1-q[0]:2*W+H+y1-q[1];
  const P=2*(W+H),corners=[[0,[x0,y0]],[W,[x1,y0]],[W+H,[x1,y1]],[2*W+H,[x0,y1]]];
  const from=per(path[path.length-1]),span=((per(path[0])-from)%P+P)%P;
  const walk=corners.map(([c,pt])=>[((c-from)%P+P)%P,pt]).filter(([d])=>d>1e-9&&d<span-1e-9)
    .sort((a,b)=>a[0]-b[0]).map(([,pt])=>pt);
  return cleanPoly(path.concat(walk));
}
export function auxKeepRegions(line,box){
  const pts=[];
  auxDisplayPts(line).forEach(p=>{if(!pts.length||Math.hypot(p[0]-pts[pts.length-1][0],p[1]-pts[pts.length-1][1])>1e-9)pts.push(p);});
  if(pts.length<2)return[box];
  let keep=auxSideRegion(pts,line.removeSign,box);
  if(!keep){ // the extended line crosses itself, so it has no clear sides: keep what every segment keeps
    keep=box;
    for(let i=0;i<pts.length-1;i++)keep=clipKeep(keep,segPlane(pts[i],pts[i+1],line.removeSign));
    if(keep.length<3)return[];
  }
  if(!line.mirror)return[keep];
  const mirror=P=>P.map(p=>[-p[0],p[1]]).reverse();
  const side=pts.every(p=>p[0]>=-1e-9)&&pts.some(p=>p[0]>1e-9)?1
    :pts.every(p=>p[0]<=1e-9)&&pts.some(p=>p[0]<-1e-9)?-1:0;
  if(!side)return polygonIntersectionLoops(keep,mirror(keep)); // line crosses x=0
  const bb=bboxOf(box);
  const half=side>0?[[0,bb.y0],[bb.x1,bb.y0],[bb.x1,bb.y1],[0,bb.y1]]:[[bb.x0,bb.y0],[0,bb.y0],[0,bb.y1],[bb.x0,bb.y1]];
  const own=polygonIntersectionLoops(keep,half);
  if(!own.length)return[];
  // join each half with its mirror image where they meet on the axis
  const both=polygonUnionLoops([...own,...own.map(mirror)]);
  return both.some(l=>polyArea(l)<0)?[...own,...own.map(mirror)]:both;
}
export function designCut(inst,lines){
  // a box symmetric about x=0 that holds the plate and every guide-line point
  const bb=bboxOf(inst.outline.concat(...lines.map(l=>auxDisplayPts(l))));
  const X=Math.max(Math.abs(bb.x0),Math.abs(bb.x1))+50;
  const box=[[-X,bb.y0-50],[X,bb.y0-50],[X,bb.y1+50],[-X,bb.y1+50]];
  let outlines=[cleanPoly(inst.outline)];
  lines.forEach(line=>{
    const regions=auxKeepRegions(line,box),next=[];
    outlines.forEach(o=>regions.forEach(r=>polygonIntersectionLoops(o,r).forEach(l=>next.push(l))));
    outlines=next;
  });
  const pieces=outlines.filter(o=>Math.abs(polyArea(o))>=CUT_MIN_PIECE_AREA)
    .map(o=>({outline:o,area:Math.abs(polyArea(o)),bbox:bboxOf(o),holes:[],holeIndices:[],slots:[],curves:[]}))
    .sort((a,b)=>(a.bbox.x0+a.bbox.x1)-(b.bbox.x0+b.bbox.x1)||(a.bbox.y0+a.bbox.y1)-(b.bbox.y0+b.bbox.y1));
  inst.holes.forEach((h,idx)=>{
    // a hole touching the new edge leaves no wall to mesh: it goes with the removed part
    const pc=pieces.find(q=>pointInPolyInclusive(h[0],h[1],q.outline,1e-7)&&polyEdgeDist(h[0],h[1],q.outline)>=h[2]+OPENING_TOUCH);
    if(pc){pc.holes.push(h);pc.holeIndices.push(idx);}
  });
  inst.slots.forEach(s=>{
    const pc=pieces.find(q=>polyInsidePoly(s,q.outline)&&polyMinDist(s,q.outline)>=OPENING_TOUCH);
    if(pc)pc.slots.push(s);
  });
  (inst.curves||[]).forEach(cv=>{
    const pts=Array.isArray(cv[0])?cv:[cv];
    const pc=pieces.find(q=>pts.every(p=>pointInPolyInclusive(p[0],p[1],q.outline,1e-7)));
    if(pc)pc.curves.push(cv);
  });
  const main=pieces.reduce((m,q)=>!m||q.area>m.area?q:m,null);
  const area=pieces.reduce((s,q)=>s+q.area,0),targetArea=Math.abs(polyArea(inst.outline));
  const keptHoles=pieces.flatMap(q=>q.holes),keptSlots=pieces.flatMap(q=>q.slots);
  return{pieces,outline:main?main.outline:[],bbox:main?main.bbox:null,area,targetArea,
    removedArea:Math.max(0,targetArea-area),
    keptHoleIndices:pieces.flatMap(q=>q.holeIndices),keptHoles,keptSlots,keptCurves:pieces.flatMap(q=>q.curves),
    removedHoles:inst.holes.length-keptHoles.length,removedSlots:inst.slots.length-keptSlots.length};
}
// The preview is read several times per frame; recompute only when its inputs change.
const designMemo={inst:null,key:'',result:null};
export function designPreview(){
  const inst=auxInst();
  if(!inst||!S.auxLines.length)return null;
  const key=JSON.stringify([S.auxLines,inst.outline,inst.holes,inst.slots,(inst.curves||[]).length]);
  if(designMemo.inst!==inst||designMemo.key!==key){
    designMemo.inst=inst;designMemo.key=key;designMemo.result=designCut(inst,S.auxLines);
  }
  return designMemo.result;
}
export function auxLineMeta(line){
  const inst=auxInst();
  const pts=auxDisplayPts(line);
  const pl=segPlane(pts[0],pts[1],line.removeSign);
  let angle=Math.atan2(pl.u[1],pl.u[0])/D2R;
  if(angle>90)angle-=180;if(angle<=-90)angle+=180;
  let datumDist=null,datumHolePos=null,datumSigned=null;
  if(inst&&line.datumIdx!==null&&line.datumIdx!==undefined&&inst.holes[line.datumIdx]){
    const h=inst.holes[line.datumIdx];
    datumHolePos=[h[0],h[1]];
    datumSigned=pl.n[0]*h[0]+pl.n[1]*h[1]-pl.d; // >0 datum on removal side
    datumDist=Math.abs(datumSigned);
  }
  /* Canonical signed offset: flip the plane normal so it points right/up.
     canonD > 0 = line sits right/above plate centre, < 0 = left/below.
     (Raw plane.d sign depends on the removal-side normal direction, which
     is why a line 36mm right of centre could show d = -36.) */
  const flip=(pl.n[0]<-1e-9)||(Math.abs(pl.n[0])<=1e-9&&pl.n[1]<0);
  const canonN=flip?[-pl.n[0],-pl.n[1]]:pl.n.slice();
  const canonD=flip?-pl.d:pl.d;
  const foot=[canonN[0]*canonD,canonN[1]*canonD]; // closest point on line to centre
  return{plane:pl,angle,distCenter:Math.abs(pl.d),canonN,canonD,foot,datumDist,datumSigned,datumHolePos};
}
/* Point the pending design (guide lines, springs, cutouts, machining marks) at the selected plate,
   discarding a design that belonged to another plate. Discarding is undoable: pass historyPushed
   when the caller already took the snapshot for this action, otherwise one is taken here. */
export function ensureAuxTarget(historyPushed){
  const inst=sel();if(!inst)return null;
  if(S.auxForUid!==inst.uid){
    if(S.auxLines.length||S.springSlots.length||S.cutouts.length||S.marks.length){
      if(!historyPushed)pushHistory();
      toast(t('guide.066'));
    }
    clearPendingDesign(inst.uid);
  }
  return inst;
}
export function addAuxPreset(kind){
  if(!sel()){toast(t('guide.067'));return;}
  pushHistory();
  const inst=ensureAuxTarget(true);
  const bb=bboxOf(inst.outline),off=(S.auxLines.length%3)*6;
  let pts,sign;
  if(kind==='v'){
    const x=Math.round((bb.w*0.35-off)*10)/10;
    pts=[[x,bb.y0-6],[x,bb.y1+6]];sign=1;
  }else if(kind==='h'){
    const y=Math.round((bb.y0+bb.h*0.72-off*0.4)*10)/10;
    pts=[[bb.x0-6,y],[bb.x1+6,y]];sign=-1;
  }else{
    const cx=(bb.x0+bb.x1)/2;
    pts=[[bb.x0+8,bb.y1+4],[cx,bb.y1-4],[bb.x1-8,bb.y1+4]];sign=-1;
  }
  const line={id:S.auxSeq++,kind:kind==='poly'?'poly':'line',pts,removeSign:sign,
    mirror:false,datumIdx:null,tag:null};
  S.auxLines.push(line);S.selectedAuxId=line.id;
  refresh();
  toast(t('canvas.021')+S.auxLines.length+t('guide.068'));
}

/* Plain-language description of a guide line for canvas label + panel card. */
export function auxDescribe(line){
  const m=auxLineMeta(line);
  const ang=m.angle,absAng=Math.abs(ang);
  const vertical=absAng>80,horizontal=absAng<10;
  const type=line.kind==='poly'?t('guide.008')
    :vertical?t('guide.009')
    :horizontal?t('guide.010')
    :t('guide.011');
  let pos;
  if(line.kind==='poly')pos=t('guide.012', { 0: line.pts.length });
  else if(vertical){
    const x=m.foot[0];
    pos=Math.abs(x)<0.05?t('guide.013')
      :x>0?t('guide.014', { 0: fmt(x,1) })
           :t('guide.015', { 0: fmt(-x,1) });
  }else if(horizontal){
    const y=m.foot[1];
    pos=Math.abs(y)<0.05?t('guide.013')
      :y>0?t('guide.016', { 0: fmt(y,1) })
           :t('guide.017', { 0: fmt(-y,1) });
  }else{
    pos=t('guide.018', { 0: fmt(m.distCenter,1) });
  }
  const bend=auxBendKeep(line);
  let keep;
  if(bend)keep=t(bend>0?'guide.114':'guide.115');
  else{
    // keep side = opposite the removal normal of the longest segment; dominant axis word
    const pts=auxDisplayPts(line);let k=0;
    for(let i=1;i<pts.length-1;i++)if(Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1])>Math.hypot(pts[k+1][0]-pts[k][0],pts[k+1][1]-pts[k][1]))k=i;
    const pl=segPlane(pts[k],pts[k+1],line.removeSign),kn=[-pl.n[0],-pl.n[1]];
    const keepWord=Math.abs(kn[0])>=Math.abs(kn[1])
      ?(kn[0]>=0?t('guide.019'):t('guide.020'))
      :(kn[1]>=0?t('guide.021'):t('guide.022'));
    keep=t('guide.023', { 0: keepWord });
  }
  const angleTxt=line.kind==='poly'?'—':fmt(ang,1)+'°'+(vertical?t('guide.024'):horizontal?t('guide.025'):t('guide.026'));
  const datum=m.datumHolePos
    ?t('guide.027', { 0: (line.datumIdx+1), 1: fmt(m.datumHolePos[0]), 2: fmt(m.datumHolePos[1]) })
     +t('guide.028', { 0: fmt(m.datumDist,2), 1: t(m.datumSigned>0?'guide.sideRemove':'guide.sideKeep') })
    :null;
  const canvas=type+(line.kind==='poly'?'':' · '+pos)+(line.mirror?t('guide.029'):'');
  return{meta:m,type,pos,keep,angleTxt,datum,canvas};
}
/* A polyline that always bends the same way, by less than a half turn in all, encloses the
   region on its inner side: 1 when it keeps only that region, -1 when it removes only that
   region, 0 for a straight or zigzag line. */
export function auxBendKeep(line){
  if(line.kind!=='poly')return 0;
  const pts=auxDisplayPts(line);let sign=0,turn=0;
  for(let i=1;i<pts.length-1;i++){
    const a=[pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]],b=[pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1]];
    const ang=Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1]);
    if(Math.abs(ang)<1e-6)continue;
    if(sign&&Math.sign(ang)!==sign)return 0;
    sign=Math.sign(ang);turn+=ang;
  }
  if(!sign||Math.abs(turn)>=Math.PI-1e-6)return 0;
  return sign===line.removeSign?1:-1; // removeSign 1 keeps the left side, where a left bend encloses
}
export function renderAuxUI(){
  const list=$('#auxList'),stats=$('#designStats');
  if(!list||!stats)return;
  const inst=sel(),target=auxInst(),line=selAux();
  const nameEl=$('#jigName');
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=inst?(inst.jigName||''):'';
  $('#exportDesignStl').disabled=!inst;
  if(!inst){
    list.innerHTML=noteHTML(t('guide.069'));
    stats.innerHTML='';$('#auxEdit').style.display='none';
    $('#applyDesignCut').disabled=true;return;
  }
  if(!target){
    list.innerHTML=noteHTML(t('guide.070',{0:escapeHTML(inst.srcId)}));
    stats.innerHTML='';$('#auxEdit').style.display='none';
    $('#applyDesignCut').disabled=true;return;
  }
  if(!S.auxLines.length){
    list.innerHTML=noteHTML(t('guide.071'));
  }else{
    list.innerHTML=S.auxLines.map((l,i)=>{
      const d=auxDescribe(l);
      return '<button class="aux-row aux-card'+(l.id===S.selectedAuxId?' sel':'')+'" data-aux="'+l.id+'">'
        +'<span class="aux-head"><span class="aid">L'+(i+1)+'</span>'
        +'<span class="aux-type">'+escapeHTML(d.type)+'</span>'
        +'<span class="aux-badge">'+(l.id===S.selectedAuxId?t('guide.030'):t('guide.031'))+'</span></span>'
        +'<dl class="aux-rows">'
        +'<dt>'+t('guide.032')+'</dt><dd>'+escapeHTML(d.pos)+'</dd>'
        +'<dt>'+t('guide.033')+'</dt><dd>'+escapeHTML(d.angleTxt)+'</dd>'
        +'<dt>'+t('guide.034')+'</dt><dd>'+escapeHTML(d.keep)+'</dd>'
        +(l.mirror?'<dt>'+t('guide.035')+'</dt><dd>'+t('guide.036')+'</dd>':'')
        +(d.datum?'<dt>'+t('guide.002')+'</dt><dd>'+escapeHTML(d.datum)+'</dd>':'')
        +'</dl></button>';
    }).join('');
    $$('#auxList [data-aux]').forEach(b=>b.onclick=()=>{
      S.selectedAuxId=parseInt(b.dataset.aux);renderAuxUI();draw();
    });
  }
  $('#auxEdit').style.display=line?'block':'none';
  if(line){
    const m=auxLineMeta(line);
    const setVal=(id,v)=>{const el=$(id);if(el&&document.activeElement!==el)el.value=v;};
    setVal('#auxDist',fmt(m.canonD,2));
    setVal('#auxAngle',fmt(m.angle,1));
    setVal('#auxDatumDist',m.datumDist===null?'0':fmt(m.datumDist,2));
    $('#auxDatumInfo').textContent=m.datumHolePos
      ?t('guide.037')+auxDescribe(line).datum
      :t('guide.038');
    const mir=$('#auxMirror');
    mir.textContent=t('guide.072')+(line.mirror?t('guide.073'):t('guide.074'));
    mir.classList.toggle('on',!!line.mirror);
    $('#auxAddNode').disabled=line.kind!=='poly';
  }
  const p=designPreview();
  if(!p){
    const bb=bboxOf(inst.outline);
    stats.innerHTML=statHTML(t('guide.075'),fmt(bb.w,1)+' × '+fmt(bb.h,1)+' mm')
      +statHTML(t('guide.076'),inst.isJig?t('guide.077'):t('guide.078'));
    $('#applyDesignCut').disabled=true;
    return;
  }
  const valid=p.pieces.length>0&&p.area>=5;
  const sizes=p.pieces.map(q=>fmt(q.bbox.w,1)+' × '+fmt(q.bbox.h,1)).join(' / ');
  stats.innerHTML=
    statHTML(t('guide.079'),p.pieces.length?sizes+' mm'+(p.pieces.length>1?t('guide.107',{0:p.pieces.length}):''):t('guide.080'))
    +statHTML(t('guide.081'),fmt(p.removedArea,0)+' mm²')
    +statHTML(t('guide.082'),p.removedHoles+t('guide.083')+p.removedSlots+' '+t('guide.084'))
    +statHTML(t('guide.085'),S.auxLines.length+t('guide.086')+(S.auxLines.some(l=>l.mirror)?t('guide.087'):''))
    +(valid?'':statHTML(t('guide.116'),t('guide.088'),'jig-stat warn-stat',' style="grid-column:1/-1"'));
  $('#applyDesignCut').disabled=!valid;
}
export function translateAuxLine(line,dx,dy){
  line.pts=line.pts.map(p=>[Math.round((p[0]+dx)*1000)/1000,Math.round((p[1]+dy)*1000)/1000]);
}
export function setAuxDatumDistance(targetDist){
  const line=selAux(),inst=auxInst();
  if(!line||!inst)return;
  const m=auxLineMeta(line);
  if(!m.datumHolePos){toast(t('guide.053'));return;}
  targetDist=Math.max(0,Math.round(targetDist*10)/10);
  const pl=m.plane,h=m.datumHolePos;
  const cur=pl.n[0]*h[0]+pl.n[1]*h[1]-pl.d;
  const sign=cur>0?1:-1;
  const dNew=pl.n[0]*h[0]+pl.n[1]*h[1]-sign*targetDist;
  pushHistory();
  translateAuxLine(line,pl.n[0]*(dNew-pl.d),pl.n[1]*(dNew-pl.d));
  refresh();
}
function onAuxAngleChange(e){
  const line=selAux();if(!line)return;
  const v=parseFloat(e.target.value);if(isNaN(v)){renderAuxUI();return;}
  const cur=auxLineMeta(line).angle;
  const delta=(v-cur)*D2R,c=centroid(line.pts);
  const cos=Math.cos(delta),sin=Math.sin(delta);
  pushHistory();
  line.pts=line.pts.map(p=>{
    const dx=p[0]-c[0],dy=p[1]-c[1];
    return[Math.round((c[0]+dx*cos-dy*sin)*1000)/1000,Math.round((c[1]+dx*sin+dy*cos)*1000)/1000];
  });
  refresh();
}
// Move a split-off piece's local origin to its own centre without moving it in the world,
// so rotating or flipping it turns it in place instead of around the original plate centre.
function recenterPiece(j,pose,c){
  const w=xform(pose,c),sh=p=>[p[0]-c[0],p[1]-c[1]];
  j.outline=j.outline.map(sh);
  j.holes=j.holes.map(h=>[h[0]-c[0],h[1]-c[1],h[2]]);
  j.slots=j.slots.map(sl=>sl.map(sh));
  j.curves=j.curves.map(cv=>Array.isArray(cv[0])?cv.map(sh):sh(cv));
  j.machiningNotes.forEach(nt=>{
    nt.x-=c[0];nt.y-=c[1];
    if(nt.type==='chamfer')nt.text=t('slots.100')+fmt(nt.x,1)+', '+fmt(nt.y,1)+t('slots.101');
  });
  j.x=w[0];j.y=w[1];
}
export function applyDesignCut(){
  const inst=auxInst();
  if(!inst||!S.auxLines.length){toast(t('guide.093'));return null;}
  const p=designPreview();
  if(!p||!p.pieces.length||p.area<5){toast(t('guide.094'));return null;}
  pushHistory();
  const pieces=p.pieces.map(q=>({...q,holes:q.holes.slice(),slots:q.slots.slice()}));
  const pieceAt=(x,y)=>pieces.find(q=>pointInPolyInclusive(x,y,q.outline,1e-7))||pieces[0];
  const eff={outline:p.outline,pieces:pieces.map(q=>q.outline),slots:p.keptSlots.slice(),holes:p.keptHoles.slice()};
  const addSlot=(poly,merged)=>{
    replaceSlots(eff.slots,merged,poly);
    pieces.forEach(q=>{q.slots=q.slots.filter(sl=>!merged.includes(sl));});
    pieceAt(...centroid(poly)).slots.push(poly);
  };
  let springBaked=0,springLeft=0,cutoutBaked=0,cutoutLeft=0,markBaked=0,markLeft=0;
  if(S.springSlots.length){
    const r=bakePendingSpring(inst,eff,addSlot);
    springBaked=r.baked;springLeft=r.left;
  }
  if(S.cutouts.length){
    const r=bakePendingCutouts(inst,eff,addSlot);
    cutoutBaked=r.baked;cutoutLeft=r.left;
  }
  if(S.marks.length){
    const r=bakePendingMarks(inst,eff,hole=>{eff.holes.push(hole);pieceAt(hole[0],hole[1]).holes.push(hole);});
    markBaked=r.baked;markLeft=r.left;
  }
  const baseName=inst.jigName||defaultJigName(inst.srcId);
  const notes=inst.machiningNotes||[];
  const template=cloneJSON(inst);
  const jigs=pieces.map((q,k)=>{
    const j=k===0?inst:{...cloneJSON(template),uid:S.uidSeq++};
    j.outline=q.outline;j.holes=q.holes;j.slots=q.slots;j.curves=q.curves;
    j.machiningNotes=cloneJSON(notes.filter(nt=>pieceAt(nt.x,nt.y)===q));
    j.isJig=true;j.jigName=pieces.length>1?baseName+'-'+(k+1):baseName;
    if(pieces.length>1)recenterPiece(j,template,[(q.bbox.x0+q.bbox.x1)/2,(q.bbox.y0+q.bbox.y1)/2]);
    return j;
  });
  S.instances.splice(S.instances.indexOf(inst)+1,0,...jigs.slice(1));
  // the pieces of one cut stay together: in the plate's object, or in a new one
  const grouped=pieces.length>1&&(inst.objId??null)===null?createObject(jigs,baseName):null;
  S.auxLines=[];S.selectedAuxId=null;
  refresh();
  toast(t('guide.095')+fmt(p.bbox.w,1)+' × '+fmt(p.bbox.h,1)+t('guide.096')
    +(pieces.length>1?t('guide.108',{0:pieces.length}):'')
    +(grouped?t('object.026',{0:grouped.name}):'')
    +(springBaked?t('guide.097')+springBaked+t('guide.098'):'')
    +(cutoutBaked?t('guide.099')+cutoutBaked+t('guide.100'):'')
    +(markBaked?t('guide.101')+markBaked+t('guide.100'):'')
    +(springLeft?t('punct.clauseSep')+springLeft+t('guide.102'):'')
    +(cutoutLeft?t('punct.clauseSep')+cutoutLeft+t('guide.103'):'')
    +(markLeft?t('punct.clauseSep')+markLeft+t('guide.104'):'')
    +t('guide.105'));
  return p;
}

/* ---------- spring slots : internal windows in the jig ----------
   Pending spring slots live in plate-local mm (target = auxForUid). They are
   previewed red/pink, then baked into inst.slots so 2D, 3D, DXF and STL all
   cut them out as real internal openings. */

export function drawAuxLines(full){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const drawSegs=(pts,mirror)=>{
    const ext=full?16:8;
    const sp=pts.map(p=>W2S(xform(inst,p)));
    const extend=(a,b,dir)=>{
      const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1;
      return[a[0]+dx/L*ext*dir,a[1]+dy/L*ext*dir];
    };
    ctx.beginPath();
    const first=extend(sp[0],sp[1],-1);
    ctx.moveTo(first[0],first[1]);
    sp.forEach(p=>ctx.lineTo(p[0],p[1]));
    const last=extend(sp[sp.length-1],sp[sp.length-2],-1);
    ctx.lineTo(last[0],last[1]);
    ctx.stroke();
    return sp;
  };
  S.auxLines.forEach((line,idx)=>{
    const selected=line.id===S.selectedAuxId;
    const pts=auxDisplayPts(line);
    ctx.save();
    ctx.strokeStyle=selected?CV.removeInk:CV.removeLine;
    ctx.lineWidth=selected?3:2.1;
    ctx.setLineDash([9,5]);
    if(!full)ctx.globalAlpha=0.55;
    const sp=drawSegs(pts,false);
    if(line.mirror){
      ctx.globalAlpha*=0.55;
      drawSegs(pts.map(p=>[-p[0],p[1]]),true);
      ctx.globalAlpha=full?1:0.55;
    }
    ctx.setLineDash([]);
    // vertices / endpoints
    sp.forEach(p=>{
      ctx.beginPath();ctx.arc(p[0],p[1],selected?10:7.5,0,Math.PI*2);
      ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();
      ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.1;ctx.stroke();
      ctx.beginPath();ctx.moveTo(p[0]-5,p[1]);ctx.lineTo(p[0]+5,p[1]);
      ctx.moveTo(p[0],p[1]-5);ctx.lineTo(p[0],p[1]+5);ctx.stroke();
    });
    if(full){
      const m=auxLineMeta(line);
      const mid=[(sp[0][0]+sp[1][0])/2,(sp[0][1]+sp[1][1])/2];
      const label='L'+(idx+1)+' '+auxDescribe(line).canvas;
      drawPill(label,mid[0],mid[1]-24,CV.removeInk,{clamp:true});
      if(selected){
        // keep / remove side labels along the removal normal.
        // The remove label is a clickable pill: clicking it deletes this guide line.
        const lp=auxSideLabelPos(inst,line);
        const sans='900 12px "Noto Sans TC",sans-serif';
        drawPill(t('guide.039'),lp.remove[0],lp.remove[1],CV.removeInk,{font:sans,h:22});
        ctx.font=sans;ctx.textAlign='center';ctx.fillStyle=CV.keep;ctx.fillText(t('guide.004'),lp.keep[0],lp.keep[1]+4);
        if(m.datumHolePos){
          const hp=W2S(xform(inst,m.datumHolePos));
          ctx.beginPath();ctx.arc(hp[0],hp[1],13,0,Math.PI*2);
          ctx.strokeStyle=CV.sel;ctx.lineWidth=2.4;ctx.stroke();
          ctx.fillStyle=CV.sel;ctx.font='900 11.5px "Noto Sans TC",sans-serif';
          ctx.fillText(t('guide.002'),hp[0],hp[1]-20);
        }
      }
    }
    ctx.restore();
  });
  // in-progress new line
  if(S.drag&&S.drag.type==='aux-new'){
    const a=W2S(xform(inst,S.drag.start)),b=W2S(xform(inst,S.drag.cur));
    ctx.save();
    ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.4;ctx.setLineDash([8,4]);
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    ctx.setLineDash([]);
    [a,b].forEach(p=>{
      ctx.beginPath();ctx.arc(p[0],p[1],9,0,Math.PI*2);
      ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();
      ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.1;ctx.stroke();
    });
    ctx.restore();
  }
}
export function drawDesignPreview(){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const p=designPreview();
  if(p){
    const alpha=0.34;
    const kept=p.pieces.map(q=>q.outline.map(pt=>W2S(xform(inst,pt))));
    ctx.save();
    ctx.clip(platePath(inst),'evenodd');
    const path=outlineScreenPath(inst); // plate minus every kept piece = removal area
    kept.forEach(k=>{path.moveTo(k[0][0],k[0][1]);k.slice(1).forEach(pt=>path.lineTo(pt[0],pt[1]));path.closePath();});
    ctx.fillStyle='rgba('+CV.removeRGB+','+alpha.toFixed(3)+')';
    ctx.fill(path,'evenodd');
    ctx.restore();
    // kept boundaries
    ctx.save();
    ctx.strokeStyle=CV.keep;ctx.lineWidth=2.2;
    ctx.beginPath();
    kept.forEach(k=>{ctx.moveTo(k[0][0],k[0][1]);k.slice(1).forEach(pt=>ctx.lineTo(pt[0],pt[1]));ctx.closePath();});
    ctx.stroke();
    ctx.restore();
    if(p.removedArea>1){
      const bb=bboxOf(worldOutline(inst));
      const tp=W2S([(bb.x0+bb.x1)/2,bb.y1]);
      ctx.font='900 12px "Noto Sans TC",sans-serif';ctx.textAlign='center';
      ctx.fillStyle=CV.removeInk;
      ctx.fillText(t('guide.040'),tp[0],Math.max(18,tp[1]-34));
    }
  }
  drawAuxLines(true);
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initGuideLines(){
  $$('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
  $$('#cutDir button').forEach(b=>b.onclick=()=>{S.cutDir=b.dataset.dir;$$('#cutDir button').forEach(x=>x.classList.toggle('on',x===b));syncRefFromParams();draw();});
  $('#keepSideBtn').onclick=()=>{S.removeSign*=-1;if(S.cutMode==='holes'&&S.holePick.length===2)buildHoleLine();syncParamsFromRef();draw();toast(t('guide.044'));};
  $('#resetRefBtn').onclick=()=>{S.refForUid=null;ensureRefLine();syncParamsFromRef();draw();};
  $$('#cutModeSeg button').forEach(b=>b.onclick=()=>setCutMode(b.dataset.mode));
  $('#datumMinus').onclick=()=>setDatumDistance((parseFloat($('#datumDist').value)||0)-0.1);
  $('#datumPlus').onclick=()=>setDatumDistance((parseFloat($('#datumDist').value)||0)+0.1);
  $('#datumDist').addEventListener('change',e=>setDatumDistance(parseFloat(e.target.value)||0));
  $('#holeOffset').addEventListener('input',()=>{if(S.holePick.length===2)buildHoleLine();syncDatumUI();draw();});
  ['cutDist','cutAngle'].forEach(id=>document.getElementById(id).addEventListener('input',()=>{syncRefFromParams();draw();}));
  $$('#holeDia button').forEach(b=>b.onclick=()=>setHoleDia(parseFloat(b.dataset.dia)));
  $('#holeDiaCustom').addEventListener('input',e=>{
    const d=parseFloat(e.target.value);
    if(Number.isFinite(d)&&d>=0.5&&d<=20)setHoleDia(Math.round(d*100)/100);
  });
  $('#holeDiaCustom').addEventListener('change',e=>{e.target.value=fmt(S.holeDia,1);});
  ['#holeCols','#holeRows','#holePitchX','#holePitchY','#holeX','#holeY','#holeSym'].forEach(id=>$(id).addEventListener('input',()=>draw()));
  $$('#holeModeSeg button').forEach(b=>b.onclick=()=>{
    S.holeMode=b.dataset.holeMode;S.holeDelHover=null;
    $$('#holeModeSeg button').forEach(x=>x.classList.toggle('on',x===b));
    $('#holeAddPane').style.display=S.holeMode==='add'?'':'none';
    $('#holeDelPane').style.display=S.holeMode==='delete'?'':'none';
    draw();
  });
  ['cutDist','cutAngle','cutSym','holeX','holeY','holeSym'].forEach(id=>{
    document.getElementById(id).addEventListener('input',draw);
    document.getElementById(id).addEventListener('change',draw);
  });
  $('#applyCut').onclick=applyCut;
  $('#applyHole').onclick=applyNewHoles;
  $('#addAuxV').onclick=()=>addAuxPreset('v');
  $('#addAuxH').onclick=()=>addAuxPreset('h');
  $('#addAuxPoly').onclick=()=>addAuxPreset('poly');
  $('#auxDatumMinus').onclick=()=>setAuxDatumDistance((parseFloat($('#auxDatumDist').value)||0)-0.1);
  $('#auxDatumPlus').onclick=()=>setAuxDatumDistance((parseFloat($('#auxDatumDist').value)||0)+0.1);
  $('#auxDatumDist').addEventListener('change',e=>setAuxDatumDistance(parseFloat(e.target.value)||0));
  $('#auxDist').addEventListener('change',e=>{
    const line=selAux();if(!line)return;
    const v=parseFloat(e.target.value);if(isNaN(v)){renderAuxUI();return;}
    const m=auxLineMeta(line);
    pushHistory();translateAuxLine(line,m.canonN[0]*(v-m.canonD),m.canonN[1]*(v-m.canonD));refresh();
  });
  $('#auxAngle').addEventListener('change',onAuxAngleChange);
  $('#auxFlipSide').onclick=()=>{
    const line=selAux();if(!line)return;
    pushHistory();line.removeSign*=-1;refresh();toast(t('guide.044'));
  };
  $('#auxMirror').onclick=()=>{
    const line=selAux();if(!line)return;
    pushHistory();line.mirror=!line.mirror;refresh();
    toast(line.mirror?t('guide.089'):t('guide.090'));
  };
  $('#auxDelete').onclick=()=>{const line=selAux();if(line)deleteAuxLine(line.id);};
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace')return;
    if(S.discOpen||isTypingTarget(e.target))return;
    if(S.tool!=='cut'||S.cutMode!=='design')return;
    const line=auxInst()&&selAux();if(!line)return; // only while its plate is selected and the line is shown
    e.preventDefault();deleteAuxLine(line.id);
  });
  $('#auxAddNode').onclick=()=>{
    const line=selAux();if(!line||line.kind!=='poly')return;
    if(line.pts.length>=12){toast(t('guide.091'));return;}
    const last=line.pts[line.pts.length-1],c=centroid(line.pts);
    pushHistory();
    line.pts.push([last[0]+8,last[1]+(last[1]>=c[1]?-5:5)]);
    refresh();toast(t('guide.092'));
  };
  $('#jigName').addEventListener('input',e=>{
    const inst=sel();if(inst)inst.jigName=e.target.value.slice(0,40);
  });
  $('#jigName').addEventListener('change',()=>refresh());
  $('#applyDesignCut').onclick=()=>applyDesignCut(false);
  $('#exportDesignStl').onclick=()=>exportSTL('plate');
}

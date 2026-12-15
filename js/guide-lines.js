// Open Jig Studio — guide-line (aux line) jig design: cut/hole tools, datum lines, design preview drawing.
import { CV } from './app.js';
import { W2S, canvas, ctx, draw, outlineScreenPath, platePath, refresh } from './canvas2d.js';
import { exportSTL } from './exporters.js';
import { pointInPolyInclusive, pointSegDist, polyInsidePoly, polyMinDist } from './geometry.js';
import { bakePendingCutouts, bakePendingMachines, bakePendingSpring } from './slots.js';
import { $, $$, D2R, S, bboxOf, centroid, clamp, escapeHTML, fmt, invXform, isTypingTarget, pointInPoly, polyArea, pushHistory, sel, toast, worldOutline, xform } from './state.js';
import { listJoin, t } from './i18n.js';

/* ---------- tools: cut & hole ---------- */


 // datumHole={idx,x,y} local; holePick=[idx,idx]
export function setTool(t){
  S.tool=t;
  $$('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===t));
  $('#cutSec').classList.toggle('show',t==='cut');
  $('#holeSec').classList.toggle('show',t==='hole');
  const rs=$('#rollerSec');if(rs)rs.classList.toggle('show',t==='roller');
  const ms=$('#rulerSec');if(ms)ms.classList.toggle('show',t==='ruler');
  $$('#bottomNav button').forEach(b=>{
    if(['move','cut','hole','layers'].includes(b.dataset.nav))b.classList.toggle('on',b.dataset.nav===t);
  });
  if(t==='cut'){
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
$$('#holeDia button').forEach(b=>b.onclick=()=>{S.holeDia=parseFloat(b.dataset.dia);$$('#holeDia button').forEach(x=>x.classList.toggle('on',x===b));draw();});
['cutDist','cutAngle','cutSym','holeX','holeY','holeSym'].forEach(id=>{
  document.getElementById(id).addEventListener('input',draw);
  document.getElementById(id).addEventListener('change',draw);
});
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
      const t=dc/(dc-dn);
      out.push([cur[0]+(nxt[0]-cur[0])*t,cur[1]+(nxt[1]-cur[1])*t]);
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
      const t=[-pl.n[1],pl.n[0]],L=220;
      const quad=[[pl.n[0]*pl.d+t[0]*L,pl.n[1]*pl.d+t[1]*L],
                  [pl.n[0]*pl.d-t[0]*L,pl.n[1]*pl.d-t[1]*L],
                  [pl.n[0]*(pl.d+L)-t[0]*L,pl.n[1]*(pl.d+L)-t[1]*L],
                  [pl.n[0]*(pl.d+L)+t[0]*L,pl.n[1]*(pl.d+L)+t[1]*L]]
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
      const pl=planes[1],t=[-pl.n[1],pl.n[0]];
      const p1=W2S(xform(inst,[pl.n[0]*pl.d+t[0]*160,pl.n[1]*pl.d+t[1]*160]));
      const p2=W2S(xform(inst,[pl.n[0]*pl.d-t[0]*160,pl.n[1]*pl.d-t[1]*160]));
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
    ctx.font='600 12px "IBM Plex Mono",monospace';
    const tw=ctx.measureText(label).width+18;
    const lx=clamp(mid[0]-tw/2,6,Math.max(6,canvas.clientWidth-tw-6));
    const ly=clamp(mid[1]-46,6,Math.max(6,canvas.clientHeight-34));
    ctx.fillStyle=CV.labelBg;
    ctx.beginPath();ctx.roundRect(lx,ly,tw,26,13);ctx.fill();
    ctx.fillStyle='#fff';ctx.fillText(label,lx+tw/2,ly+17);
  }
  if(S.tool==='hole'){
    const pending=pendingNewHoles(inst);
    const invalid=pending.some(q=>!pointInPoly(q.hole[0],q.hole[1],inst.outline))
      ||holeAddErrors(inst,pending.map(q=>q.hole)).length>0;
    pending.forEach(({offset:p})=>{
      const c=W2S([inst.x+p[0],inst.y+p[1]]);
      ctx.strokeStyle=invalid?CV.remove:CV.sel;ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(c[0],c[1],S.holeDia/2*S.view.scale,0,Math.PI*2);ctx.stroke();
      ctx.beginPath();ctx.moveTo(c[0]-9,c[1]);ctx.lineTo(c[0]+9,c[1]);ctx.moveTo(c[0],c[1]-9);ctx.lineTo(c[0],c[1]+9);ctx.stroke();
    });
  }
}
$('#applyCut').onclick=()=>{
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
};
// Reasons new holes cannot be placed: the rim crosses the outline, or the hole overlaps or
// touches another hole or a slot. Coincident or touching holes make the STL mesh non-manifold.
export function holeAddErrors(inst,newHoles){
  const errors=[],add=m=>{if(!errors.includes(m))errors.push(m);};
  const edgeDist=(h,poly)=>{let d=Infinity;for(let k=0;k<poly.length;k++)d=Math.min(d,pointSegDist(h[0],h[1],poly[k],poly[(k+1)%poly.length]));return d;};
  newHoles.forEach((h,i)=>{
    if(edgeDist(h,inst.outline)<h[2]+1e-6)add(t('slots.097'));
    inst.holes.concat(newHoles.slice(0,i)).forEach(e=>{
      if(Math.hypot(h[0]-e[0],h[1]-e[1])<h[2]+e[2]+1e-6)add(t('slots.049'));
    });
    (inst.slots||[]).forEach(s=>{
      if(pointInPoly(h[0],h[1],s)||edgeDist(h,s)<h[2]+1e-6)add(t('slots.047'));
    });
  });
  return errors;
}
// Holes the new-hole tool would add. Offsets are world (screen) mm from the plate centre;
// `hole` is plate-local [x, y, r].
export function pendingNewHoles(inst){
  const hx=parseFloat($('#holeX').value)||0,hy=parseFloat($('#holeY').value)||0;
  const pts=[[hx,hy]];if($('#holeSym').checked&&hx!==0)pts.push([-hx,hy]);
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
$('#applyHole').onclick=()=>{
  const inst=sel();if(!inst){toast(t('guide.060'));return;}
  const holes=pendingNewHoles(inst).map(q=>q.hole);
  if(holes.some(h=>!pointInPoly(h[0],h[1],inst.outline))){toast(t('guide.061'));return;}
  const errors=holeAddErrors(inst,holes);
  if(errors.length){toast(t('guide.106')+listJoin(errors));return;}
  pushHistory();
  holes.forEach(h=>inst.holes.push(h));
  refresh();
  toast(t('guide.062')+holes.length+t('guide.063')+S.holeDia+t('guide.064'));
};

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
  const pl=segPlane(pts[0],pts[1],line.removeSign);
  const q=W2S(xform(inst,[pts[0][0]+pl.n[0]*10,pts[0][1]+pl.n[1]*10]));
  const vx=q[0]-sp[0][0],vy=q[1]-sp[0][1],l=Math.hypot(vx,vy)||1;
  const nW=[vx/l,vy/l];
  const cmid=[(sp[0][0]+sp[sp.length-1][0])/2,(sp[0][1]+sp[sp.length-1][1])/2];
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
export function auxLinePlanes(line){
  const pts=auxDisplayPts(line),planes=[];
  for(let i=0;i<pts.length-1;i++)planes.push(segPlane(pts[i],pts[i+1],line.removeSign));
  if(line.mirror){
    // mirror across plate centre line x=0: keep -nx*x + ny*y <= d
    planes.slice().forEach(pl=>planes.push({n:[-pl.n[0],pl.n[1]],d:pl.d,u:[-pl.u[0],pl.u[1]],mirror:true}));
  }
  return planes;
}
export function auxPlanes(){return S.auxLines.flatMap(l=>auxLinePlanes(l));}
export function keptByPlanes(inst,planes){
  let outline=inst.outline;
  planes.forEach(pl=>{outline=clipKeep(outline,pl);});
  const keptHoleIndices=[],keptHoles=[];
  if(outline.length>=3){
    inst.holes.forEach((h,idx)=>{
      let edgeDist=Infinity;
      for(let i=0;i<outline.length;i++)edgeDist=Math.min(edgeDist,pointSegDist(h[0],h[1],outline[i],outline[(i+1)%outline.length]));
      if(pointInPolyInclusive(h[0],h[1],outline,1e-7)&&edgeDist>=h[2]-1e-6){
        keptHoleIndices.push(idx);keptHoles.push(h);
      }
    });
  }
  const keptSlots=outline.length>=3?inst.slots.filter(s=>polyInsidePoly(s,outline)&&polyMinDist(s,outline)>1e-4):[];
  const keptCurves=outline.length>=3?(inst.curves||[]).filter(cv=>{
    const pts=Array.isArray(cv[0])?cv:[cv];
    return pts.every(p=>pointInPolyInclusive(p[0],p[1],outline,1e-7));
  }):[];
  const area=outline.length>=3?Math.abs(polyArea(outline)):0;
  const targetArea=Math.abs(polyArea(inst.outline));
  return{outline,bbox:outline.length>=3?bboxOf(outline):null,area,targetArea,
    removedArea:Math.max(0,targetArea-area),keptHoleIndices,keptHoles,keptSlots,keptCurves,
    removedHoles:inst.holes.length-keptHoles.length,
    removedSlots:inst.slots.length-keptSlots.length};
}
export function designPreview(){
  const inst=auxInst();
  if(!inst||!S.auxLines.length)return null;
  return keptByPlanes(inst,auxPlanes());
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
export function ensureAuxTarget(){
  const inst=sel();if(!inst)return null;
  if(S.auxForUid!==inst.uid){
    if(S.auxLines.length||S.springSlots.length||S.cutouts.length||S.machines.length)toast(t('guide.066'));
    S.auxLines=[];S.selectedAuxId=null;S.springSlots=[];S.selectedSpringId=null;S.cutouts=[];S.selectedCutoutId=null;S.machines=[];S.selectedMachineId=null;S.cutoutPicking=false;S.cutoutDraft=[];S.auxForUid=inst.uid;
  }
  return inst;
}
export function addAuxPreset(kind){
  const inst=ensureAuxTarget();
  if(!inst){toast(t('guide.067'));return;}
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
  pushHistory();
  const line={id:S.auxSeq++,kind:kind==='poly'?'poly':'line',pts,removeSign:sign,
    mirror:false,datumIdx:null,tag:null};
  S.auxLines.push(line);S.selectedAuxId=line.id;
  refresh();
  toast(t('canvas.021')+S.auxLines.length+t('guide.068'));
}
$('#addAuxV').onclick=()=>addAuxPreset('v');
$('#addAuxH').onclick=()=>addAuxPreset('h');
$('#addAuxPoly').onclick=()=>addAuxPreset('poly');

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
  // keep side = opposite the removal normal; dominant axis word
  const kn=[-m.plane.n[0],-m.plane.n[1]];
  const keepWord=Math.abs(kn[0])>=Math.abs(kn[1])
    ?(kn[0]>=0?t('guide.019'):t('guide.020'))
    :(kn[1]>=0?t('guide.021'):t('guide.022'));
  const keep=t('guide.023', { 0: keepWord });
  const angleTxt=line.kind==='poly'?'—':fmt(ang,1)+'°'+(vertical?t('guide.024'):horizontal?t('guide.025'):t('guide.026'));
  const datum=m.datumHolePos
    ?t('guide.027', { 0: (line.datumIdx+1), 1: fmt(m.datumHolePos[0]), 2: fmt(m.datumHolePos[1]) })
     +t('guide.028', { 0: fmt(m.datumDist,2), 1: t(m.datumSigned>0?'guide.sideRemove':'guide.sideKeep') })
    :null;
  const canvas=type+(line.kind==='poly'?'':' · '+pos)+(line.mirror?t('guide.029'):'');
  return{meta:m,type,pos,keep,angleTxt,datum,canvas};
}
export function renderAuxUI(){
  const list=$('#auxList'),stats=$('#designStats');
  if(!list||!stats)return;
  const inst=sel(),target=auxInst(),line=selAux();
  const nameEl=$('#jigName');
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=inst?(inst.jigName||''):'';
  $('#exportDesignStl').disabled=!inst;
  if(!inst){
    list.innerHTML=t('guide.069');
    stats.innerHTML='';$('#auxEdit').style.display='none';
    $('#applyDesignCut').disabled=true;return;
  }
  if(!target){
    list.innerHTML=t('guide.070')+escapeHTML(inst.srcId)+t('punct.period')+'</p>';
    stats.innerHTML='';$('#auxEdit').style.display='none';
    $('#applyDesignCut').disabled=true;return;
  }
  if(!S.auxLines.length){
    list.innerHTML=t('guide.071');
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
    stats.innerHTML=t('guide.075')+fmt(bb.w,1)+' × '+fmt(bb.h,1)+' mm</div></div>'
      +t('guide.076')+(inst.isJig?t('guide.077'):t('guide.078'))+'</div></div>';
    $('#applyDesignCut').disabled=true;
    return;
  }
  const valid=p.outline.length>=3&&p.area>=5;
  stats.innerHTML=
    t('guide.079')+(p.bbox?fmt(p.bbox.w,1)+' × '+fmt(p.bbox.h,1)+' mm':t('guide.080'))+'</div></div>'
    +t('guide.081')+fmt(p.removedArea,0)+' mm²</div></div>'
    +t('guide.082')+p.removedHoles+t('guide.083')+p.removedSlots+t('guide.084')
    +t('guide.085')+S.auxLines.length+t('guide.086')+(S.auxLines.some(l=>l.mirror)?t('guide.087'):'')+'</div></div>'
    +(valid?'':t('guide.088'));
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
$('#auxDatumMinus').onclick=()=>setAuxDatumDistance((parseFloat($('#auxDatumDist').value)||0)-0.1);
$('#auxDatumPlus').onclick=()=>setAuxDatumDistance((parseFloat($('#auxDatumDist').value)||0)+0.1);
$('#auxDatumDist').addEventListener('change',e=>setAuxDatumDistance(parseFloat(e.target.value)||0));
$('#auxDist').addEventListener('change',e=>{
  const line=selAux();if(!line)return;
  const v=parseFloat(e.target.value);if(isNaN(v)){renderAuxUI();return;}
  const m=auxLineMeta(line);
  pushHistory();translateAuxLine(line,m.canonN[0]*(v-m.canonD),m.canonN[1]*(v-m.canonD));refresh();
});
$('#auxAngle').addEventListener('change',e=>{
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
});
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
  const line=selAux();if(!line)return;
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
export function applyDesignCut(){
  const inst=auxInst();
  if(!inst||!S.auxLines.length){toast(t('guide.093'));return null;}
  const p=designPreview();
  if(!p||p.outline.length<3||p.area<5){toast(t('guide.094'));return null;}
  pushHistory();
  let springBaked=0,springLeft=0,cutoutBaked=0,cutoutLeft=0,machineBaked=0,machineLeft=0;
  if(S.springSlots.length){
    const r=bakePendingSpring(inst,{outline:p.outline,slots:p.keptSlots,holes:p.keptHoles},
      poly=>p.keptSlots.push(poly));
    springBaked=r.baked;springLeft=r.left;
  }
  if(S.cutouts.length){
    const r=bakePendingCutouts(inst,{outline:p.outline,slots:p.keptSlots,holes:p.keptHoles},
      poly=>p.keptSlots.push(poly));
    cutoutBaked=r.baked;cutoutLeft=r.left;
  }
  if(S.machines.length){
    const r=bakePendingMachines(inst,{outline:p.outline,slots:p.keptSlots,holes:p.keptHoles},
      hole=>p.keptHoles.push(hole));
    machineBaked=r.baked;machineLeft=r.left;
  }
  inst.outline=p.outline;inst.holes=p.keptHoles;inst.slots=p.keptSlots;inst.curves=p.keptCurves;
  inst.isJig=true;
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  S.auxLines=[];S.selectedAuxId=null;
  refresh();
  toast(t('guide.095')+fmt(p.bbox.w,1)+' × '+fmt(p.bbox.h,1)+t('guide.096')
    +(springBaked?t('guide.097')+springBaked+t('guide.098'):'')
    +(cutoutBaked?t('guide.099')+cutoutBaked+t('guide.100'):'')
    +(machineBaked?t('guide.101')+machineBaked+t('guide.100'):'')
    +(springLeft?t('punct.clauseSep')+springLeft+t('guide.102'):'')
    +(cutoutLeft?t('punct.clauseSep')+cutoutLeft+t('guide.103'):'')
    +(machineLeft?t('punct.clauseSep')+machineLeft+t('guide.104'):'')
    +t('guide.105'));
  return p;
}
$('#applyDesignCut').onclick=()=>applyDesignCut(false);
$('#exportDesignStl').onclick=()=>exportSTL('plate');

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
      ctx.font='700 11.5px "IBM Plex Mono",monospace';ctx.textAlign='center';
      const tw=ctx.measureText(label).width+16;
      const lx=clamp(mid[0],tw/2+4,Math.max(tw/2+4,canvas.clientWidth-tw/2-4));
      const ly=clamp(mid[1]-24,14,Math.max(14,canvas.clientHeight-14));
      ctx.fillStyle=CV.removeInk;
      ctx.beginPath();ctx.roundRect(lx-tw/2,ly-10,tw,20,10);ctx.fill();
      ctx.fillStyle='#fff';ctx.fillText(label,lx,ly+4);
      if(selected){
        // keep / remove side labels along the removal normal.
        // The remove label is a clickable pill: clicking it deletes this guide line.
        const lp=auxSideLabelPos(inst,line);
        ctx.font='900 12px "Noto Sans TC",sans-serif';
        const rTxt=t('guide.039'),rW=ctx.measureText(rTxt).width+16;
        ctx.fillStyle=CV.removeInk;
        ctx.beginPath();ctx.roundRect(lp.remove[0]-rW/2,lp.remove[1]-11,rW,22,11);ctx.fill();
        ctx.fillStyle='#fff';ctx.fillText(rTxt,lp.remove[0],lp.remove[1]+4);
        ctx.fillStyle=CV.keep;ctx.fillText(t('guide.004'),lp.keep[0],lp.keep[1]+4);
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
  if(p&&p.outline.length>=3){
    const alpha=0.34;
    ctx.save();
    ctx.clip(platePath(inst),'evenodd');
    const path=outlineScreenPath(inst);
    const kept=p.outline.map(pt=>W2S(xform(inst,pt)));
    path.moveTo(kept[0][0],kept[0][1]);kept.slice(1).forEach(pt=>path.lineTo(pt[0],pt[1]));path.closePath();
    ctx.fillStyle='rgba('+CV.removeRGB+','+alpha.toFixed(3)+')';
    ctx.fill(path,'evenodd');
    ctx.restore();
    // kept boundary
    ctx.save();
    ctx.strokeStyle=CV.keep;ctx.lineWidth=2.2;
    ctx.beginPath();
    ctx.moveTo(kept[0][0],kept[0][1]);kept.slice(1).forEach(pt=>ctx.lineTo(pt[0],pt[1]));ctx.closePath();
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

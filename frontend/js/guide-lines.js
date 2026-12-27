// Open Jig Studio — guide-line (aux line) jig design: cut tool, deleting holes, datum lines, design preview drawing.
import { CV } from './app.js';
import { S2W, W2S, canvas, ctx, draw, drawItemPill, drawLivePill, drawPill, outlineScreenPath, platePath, refresh } from './canvas2d.js';
import { openingsDone, recordStep } from './diff.js';
import { arcGeom, arcWithRadius, curveHandles, curveNode, cutPaths, endDirs, fromAxisFrame, insertNode, lineAnchors, linePath, moveLine, removeNode, toAxisFrame, MAX_CURVE_NODES } from './curves.js';
import { circlePoly, cleanPoly, cloneJSON, pointSegDist, cutHoles, drilledHoles, holeInSlot, loopCut, loopVoids, mergeOpening, offsetLoops, pointInPolyInclusive, polyEdgeDist, polyInsidePoly, polyMinDist, polygonDifferenceLoops, polygonIntersectionLoops, polygonUnionLoops, regionLoops, replaceSlots, simplifyPath, auxSideRegion, LOOP, OPENING_TOUCH } from './geometry.js';
import { chassisHasModel, chassisShown, chassisSnap, chassisToWorld, chassisTrims } from './chassis.js';
import { SECTION, cutRange, faceHeights, sectionAt } from './chassis-cut.js';
import { dropLinkedDrills } from './clear3d.js';
import { closePanels, showTab, syncItemPane, syncNav, syncPanelFoot } from './layout.js';
import { pageDone } from './pages.js';
import { renderToolBar } from './tool-bar.js';
import { createObject, renderLayers } from './objects.js';
import { outlinePane3D, syncOutline3D } from './outline3d.js';
import { isPocket } from './jig-pocket.js';
import { templateFace } from './jig-template.js';
import { endCopy } from './plate-items.js';
import { applyOpenings, bakeInto, effOutline, keepLeft, openingFits, openingsText, pendingDesign, pendingOpenings, syncCutoutBar } from './slots.js';
import { $, $$, COMPACT, D2R, S, bboxOf, centroid, clamp, escapeHTML, fmt, invXform, isTypingTarget, pointInPoly, polyArea, pushHistory, sel, toast, worldOutline, xform, clearPendingDesign, noteHTML, statHTML, objectPlates, selObj, selectPlate, pickedPlates } from './state.js';
import { listJoin, t } from './i18n.js';
import { renderMotion2D } from './motion2d.js';
import { askText } from './motion-panel.js';
import { syncCoilPanes } from './coils.js';
import { brakesToPieces, renderBrakes2D } from './brakes.js';

/* ---------- tools ---------- */


 // datumHole={idx,x,y} local; holePick=[idx,idx]
const TOOL_SECTIONS={cut:'#cutSec',roller:'#rollerSec',brake:'#brakeSec',ruler:'#rulerSec',motion:'#motionSec'};
export function setTool(tool){
  S.tool=tool;S.itemHover=S.motionAsk=S.motionHover=null;endCopy();setHoleDeleting(false);
  // designing works on one plate: go from a whole object or group to its top visible plate
  if(tool==='cut'&&!sel()&&pickedPlates().length){
    const plates=pickedPlates(),shown=plates.filter(i=>i.visible);
    selectPlate((shown.length?shown:plates).at(-1).uid);refresh();
  }
  $$('[data-tool]').forEach(b=>{const on=b.dataset.tool===tool;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  Object.entries(TOOL_SECTIONS).forEach(([name,id])=>$(id).classList.toggle('show',name===tool));
  $('#selSection').open=tool==='move'; // the other tools have their own fields; the plate stays one click away
  syncNav();syncPanelFoot();
  if(tool==='cut'){
    if(S.cutMode==='design')renderAuxUI();
    else{ensureRefLine();syncParamsFromRef();}
  }
  renderMotion2D();renderBrakes2D();syncCoilPanes();syncPen();syncCutoutBar();renderToolHint();renderToolBar();renderLayers();draw();
}
/* ---------- tool feedback: canvas hint and one-shot highlights ---------- */
// What to do next on the canvas with the current tool; empty when the empty-board message says it.
function toolHintText(){
  if(!S.instances.length)return '';
  if(S.tool==='cut'&&!sel())return t('toolHint.pickPlate');
  if(S.tool==='cut'){
    if(S.holeDeleting)return t('toolHint.holeDelete');
    if(S.cutMode==='design')return t('toolHint.cutDesign');
    return S.cutMode==='holes'?t('toolHint.cutHoles'):t('toolHint.cutFree');
  }
  if(S.tool==='move'&&sel())return t('toolHint.items');
  if(S.tool==='roller')return t('toolHint.roller');
  if(S.tool==='brake')return t('toolHint.brake');
  if(S.tool==='ruler')return t('toolHint.ruler');
  if(S.tool==='motion')return t(S.motionAsk?askText(S.motionAsk):'toolHint.motion');
  return t('toolHint.move');
}
export function renderToolHint(){
  $('#toolHint').style.display=S.penDraft||S.cutoutPicking||S.pick?'none':''; // the bar of what is being done takes over
  $('#toolHintName').textContent=$('[data-tool="'+S.tool+'"] span').textContent;
  const hint=$('#toolHint'),text=toolHintText(),step=text+S.measureDraft.length;
  $('#toolHintText').textContent=text;
  if(hint.dataset.step===step)return;
  hint.dataset.step=step;
  // on a compact screen the hint fades away (see .tool-hint in app.css): the next step shows it again
  hint.style.animation='none';void hint.offsetWidth;hint.style.animation='';
}
// Show the user that the tool changed. Only for clicks: setTool() alone (opening a project) stays still.
export function announceTool(tool){
  $('#editBody').scrollTop=0;
  if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
  const shown=$(TOOL_SECTIONS[tool]||'#selSection'),btn=$('[data-tool="'+tool+'"]');
  shown.animate([{opacity:0,transform:'translateY(-8px)'},{opacity:1,transform:'none'}],{duration:220,easing:'ease-out'});
  btn.animate([{boxShadow:'0 0 0 0 var(--accent)'},{boxShadow:'0 0 0 4px var(--accent)',offset:.35},{boxShadow:'0 0 0 4px transparent'}],{duration:600,easing:'ease-out'});
  $('#toolHint').animate([{transform:'scale(.9)',opacity:.3},{transform:'scale(1.07)',opacity:1,offset:.55},{transform:'none'}],{duration:300,easing:'ease-out'});
}
// Locale-dependent hint only; safe to call on language change (unlike setCutMode, which resets hole picks).
export function renderCutModeHint(){
  if(S.cutMode==='design')return;
  $('#cutModeName').textContent=t(S.cutMode==='holes'?'html.095':'html.094');
  $('#cutModeHint').textContent=t(S.cutMode==='holes'?'guide.042':'guide.043');
}
// Default name for a freshly cut jig, e.g. "My jig (Plate #15)".
export function defaultJigName(srcId){return t('exporters.025',{0:srcId});}
export function setCutMode(mode){
  S.cutMode=mode;setHoleDeleting(false);
  $('#designTabs').hidden=mode!=='design';
  if(mode!=='design'){showTab('#tabLines');pageDone('add');} // the reference line is drawn in this pane
  $('#designControls').style.display=mode==='design'?'':'none';
  $('#refCutControls').style.display=mode==='design'?'none':'';
  $('#holeOffsetWrap').style.display=mode==='holes'?'flex':'none';
  renderCutModeHint();
  if(mode==='holes')S.holePick=[];
  if(mode==='design')renderAuxUI();
  if(mode!=='design'){ensureRefLine();syncParamsFromRef();}
  syncPen();syncCutoutBar();syncPanelFoot();renderToolHint();renderToolBar();syncDatumUI();draw();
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
  if(S.tool==='cut'&&S.cutMode==='design'){drawDesignPreview();drawNewLine(inst);drawLoopPreview(inst);}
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
      const a=W2S(xform(inst,[pl.n[0]*pl.d+u[0]*L,pl.n[1]*pl.d+u[1]*L]));
      const b=W2S(xform(inst,[pl.n[0]*pl.d-u[0]*L,pl.n[1]*pl.d-u[1]*L]));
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
    if(!COMPACT.matches){ // there the red tint has to do
      ctx.fillStyle=CV.remove;ctx.fillText(t('guide.003'),mid[0]+nWorld[0]*30,mid[1]+nWorld[1]*30+4);
      ctx.fillStyle=CV.keep;ctx.fillText(t('guide.004'),mid[0]-nWorld[0]*30,mid[1]-nWorld[1]*30+4);
    }
    const angDeg=((Math.atan2(-(S.refLine.b[1]-S.refLine.a[1]),S.refLine.b[0]-S.refLine.a[0])/D2R)+180)%180;
    const dd=datumDistance();
    const label=t('guide.005')+fmt(angDeg,1)+'° · '+t('guide.006')+fmt(Math.abs(pl0.d),2)+' mm'
      +(dd===null?'':' · '+t('guide.007')+fmt(Math.abs(dd),2)+' mm');
    if(COMPACT.matches){ // the panel has the rest
      if(S.drag&&S.drag.type.startsWith('ref')&&!S.drag.slop)
        drawLivePill(inst,fmt(angDeg,1)+'° · '+fmt(Math.abs(dd===null?pl0.d:dd),2)+' mm',mid[0],CV.labelBg);
    }else drawPill(label,mid[0],mid[1]-33,CV.labelBg,{font:'600 12px "IBM Plex Mono",monospace',pad:18,h:26,clamp:true});
  }
  if(S.holeDeleting){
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
  }
}
/* What cutting a plate along the planes {n, d} leaves of it: {plate, a copy; holeIndices: the old index of each
   hole that is left}, or null when that is nothing. lines: the same cuts as guide lines, for the record. */
export function cutByPlanes(was,planes,lines){
  let outline=was.outline;
  planes.forEach(pl=>{outline=clipKeep(outline,pl);});
  if(outline.length<3||Math.abs(polyArea(outline))<5)return null;
  const inst=cloneJSON(was);
  const holeIndices=inst.holes.map((_,i)=>i).filter(i=>{const h=inst.holes[i];return !planes.some(pl=>pl.n[0]*h[0]+pl.n[1]*h[1]>pl.d);});
  inst.outline=outline;
  inst.holes=holeIndices.map(i=>inst.holes[i]);
  inst.slots=inst.slots.filter(s=>s.every(p=>!planes.some(pl=>pl.n[0]*p[0]+pl.n[1]*p[1]>pl.d)));
  inst.curves=(inst.curves||[]).filter(cv=>{const pts=Array.isArray(cv[0])?cv:[cv];return pts.every(p=>!planes.some(pl=>pl.n[0]*p[0]+pl.n[1]*p[1]>pl.d));});
  if(inst.drilled)inst.drilled=drilledHoles(inst.holes,inst.slots,inst.drilled);
  inst.cuts=boundingCuts([...(inst.cuts||[]),...lines],inst.outline);
  inst.isJig=true;
  return{plate:inst,holeIndices};
}
function applyCut(){
  const inst=sel();if(!inst){toast(t('guide.054'));return;}
  if(isPocket(inst)){toast(t('pocket.fixed'));return;}
  const planes=cutPlanes(),{aL,bL}=refPlane(inst),sign=S.removeSign;
  const lines=[[aL,bL,sign],[[-aL[0],aL[1]],[-bL[0],bL[1]],-sign]].slice(0,planes.length)
    .map(([a,b,removeSign])=>({kind:'line',pts:[a,b],removeSign,mirror:false}));
  const got=cutByPlanes(inst,planes,lines);
  if(!got){toast(t('guide.055'));return;}
  const removedHoles=inst.holes.length-got.holeIndices.length;
  pushHistory();
  Object.assign(inst,got.plate);recordStep(inst,{kind:'edge',planes,lines});moveRollers(inst.uid,[{uid:inst.uid,holeIndices:got.holeIndices}]);
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  S.datumHole=null;S.holePick=[];syncDatumUI();
  refresh();
  toast(t('guide.056')+(removedHoles?t('guide.057')+removedHoles+t('guide.058'):'')+t('guide.059'));
}
/* Plan adding holes to a plate, or to the pieces of a design cut (see springEffective). A hole that
   overlaps existing holes or slots is merged with them into one opening (a slot polygon); the hole
   itself is still added, so it can serve as a datum. merged lists these openings in order, each with
   the slots it replaces, which can include an earlier one of the list. errors: why holes cannot be
   placed, e.g. the rim crosses the outline, or only touches another opening, which cannot be meshed. */
export function planNewHoles(inst,newHoles){
  const errors=[],add=m=>{if(!errors.includes(m))errors.push(m);};
  const holes=inst.holes.slice(),slots=inst.slots.slice(),merged=[];
  newHoles.forEach(h=>{
    const outline=effOutline(inst,h[0],h[1]),wall=polyEdgeDist(h[0],h[1],outline)-h[2];
    if(!pointInPolyInclusive(h[0],h[1],outline,1e-7)||wall<-1e-6){add(t('slots.097'));return;}
    if(wall<OPENING_TOUCH){add(t('slots.107'));return;}
    if(holeInSlot(h,slots)||holes.some(e=>Math.hypot(h[0]-e[0],h[1]-e[1])+h[2]<=e[2]+1e-6)){add(t('guide.109'));return;}
    // nothing close by, as for most holes of an array: no need to work out a merged opening
    const reach=h[2]+0.1;
    if(!holes.some(e=>Math.hypot(h[0]-e[0],h[1]-e[1])<reach+e[2])
      &&!slots.some(s=>pointInPoly(h[0],h[1],s)||polyEdgeDist(h[0],h[1],s)<reach)){holes.push(h);return;}
    const m=mergeOpening(circlePoly(h[0],h[1],h[2]),holes,slots);
    if(m.touch)add(t('slots.102'));
    if(m.island)add(t('slots.103'));
    if(m.failed)add(t('slots.106'));
    // merging only holes that sit inside the new one needs no slot: the larger hole covers them
    const needsSlot=m.slots.length>0||m.holes.some(i=>Math.hypot(h[0]-holes[i][0],h[1]-holes[i][1])+holes[i][2]>h[2]+1e-6);
    if(needsSlot){
      if(!polyInsidePoly(m.poly,outline))add(t('slots.097'));
      else if(polyMinDist(m.poly,outline)<OPENING_TOUCH)add(t('slots.107'));
      const replaced=m.slots.map(i=>slots[i]);
      replaceSlots(slots,replaced,m.poly);merged.push({poly:m.poly,slots:replaced});
    }
    holes.push(h);
  });
  return{errors,holes,slots,merged};
}
/* ---------- deleting holes and slots ----------
   A mode of the design tool, switched on in the openings tab. Another tool, tab or kind of cut ends
   it, and so does adding an opening. */
export function setHoleDeleting(on){
  if(on===S.holeDeleting)return;
  S.holeDeleting=on;S.holeDelHover=null;
  const btn=$('#holeDelete');btn.classList.toggle('on',on);btn.setAttribute('aria-pressed',String(on));
  renderToolHint();renderToolBar();draw();
  if(on)pageDone('add');
}
// The hole (preferred, nearest centre) or slot under a world point.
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
  if(inst.drilled)inst.drilled=drilledHoles(inst.holes,inst.slots,inst.drilled); // a drilled one goes from the list too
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
    recordStep(inst,{kind:'delSlot',poly:inst.slots[tg.idx]});
    inst.slots.splice(tg.idx,1);msg=t('guide.112');
    // holes the opening had absorbed are cut again: warn if they now overlap each other
    const cut=cutHoles(inst.holes,inst.slots);
    if(cut.some((a,i)=>cut.some((b,j)=>j>i&&Math.hypot(a[0]-b[0],a[1]-b[1])<a[2]+b[2]+1e-6)))msg+=t('guide.113');
  }else{recordStep(inst,{kind:'delHole',at:inst.holes[tg.idx]});removeHole(inst,tg.idx);msg=t('guide.111',{0:tg.idx+1});}
  S.holeDelHover=null;
  refresh();toast(msg);
}

/* ---------- jig design: auxiliary lines define the cut boundary ----------
   The physical jig does not exist yet. Aux lines (plate-local mm) each define
   a keep half-plane; their intersection with the plate is the product, which
   is exported as STL and 3D-printed into the user's own jig. */
export function auxInst(){const i=sel();return i&&S.auxForUid===i.uid?i:null;}
export function selAux(){return auxInst()?S.auxLines.find(l=>l.id===S.selectedAuxId)||null:null;}
// A loop made to fit the chassis (js/clear3d.js), by the preview or by the CAD backend.
export function fitsChassis(line){return!!line.src&&(line.src.face==='clear'||line.src.face==='cad');}
export function deleteAuxLine(id){
  const line=S.auxLines.find(l=>l.id===id);if(!line)return false;
  pushHistory();
  S.auxLines=S.auxLines.filter(l=>l.id!==id);
  if(fitsChassis(line))dropLinkedDrills(); // they came with it
  if(S.selectedAuxId===id)S.selectedAuxId=S.auxLines.length?S.auxLines[S.auxLines.length-1].id:null;
  refresh();toast(t('guide.065'));
  return true;
}
/* Screen position of the selected line's keep/remove side labels.
   Single source of truth shared by drawing and hit-testing. */
export function auxSideLabelPos(inst,line){
  const{p,u}=lineAnchors(line)[0],n=[u[1]*line.removeSign,-u[0]*line.removeSign];
  const c=W2S(xform(inst,p)),q=W2S(xform(inst,[p[0]+n[0]*10,p[1]+n[1]*10]));
  const l=Math.hypot(q[0]-c[0],q[1]-c[1])||1,dx=(q[0]-c[0])/l*34,dy=(q[1]-c[1])/l*34;
  return{remove:[c[0]+dx,c[1]+dy],keep:[c[0]-dx,c[1]-dy]};
}
/* Clicking the remove-side label deletes that guide line. */
export function hitAuxRemoveLabel(x,y){
  const inst=auxInst(),line=selAux();
  if(!inst||!line||S.penDraft||COMPACT.matches)return null; // a compact screen does not show it
  const pos=auxSideLabelPos(inst,line).remove;
  if(Math.abs(x-pos[0])>30||Math.abs(y-pos[1])>16)return null;
  return hitAuxPoint(x,y,12)?null:line; // a point or handle under the label is grabbed instead
}
// The line as drawn and cut: curves and rounded corners as short segments.
export function auxDisplayPts(line){return linePath(line);}
// Curves and arcs have no single position or angle, unlike lines and polylines.
export function auxIsCurve(line){return line.kind==='curve'||line.kind==='arc';}
// Index of the picked point of the selected polyline or curve, or null.
export function selAuxNode(){
  const line=selAux(),n=S.auxNode;
  return line&&(line.kind==='poly'||line.kind==='curve')&&n&&n.id===line.id&&n.idx<line.pts.length?n.idx:null;
}
// Handles shown for the picked point of a curve: [{which, p: plate-local tip}].
function auxHandleTips(line,idx){
  if(!line||line.kind!=='curve'||idx===null)return[];
  const h=curveHandles(line)[idx],p=line.pts[idx],tips=[];
  if(idx>0)tips.push({which:'in',p:[p[0]+h.in[0],p[1]+h.in[1]]});
  if(idx<line.pts.length-1)tips.push({which:'out',p:[p[0]+h.out[0],p[1]+h.out[1]]});
  return tips;
}
// Nearest draggable point {line, idx, handle: 'in' | 'out' | null} within max px, or null.
export function hitAuxPoint(x,y,max=24){
  const inst=auxInst();if(!inst)return null;
  let best=null;
  const offer=(line,idx,handle,p,reach)=>{
    const s=W2S(xform(inst,p)),d=Math.hypot(x-s[0],y-s[1]);
    if(d<=reach&&(!best||d<best.d))best={line,idx,handle,d};
  };
  const line=selAux(),idx=selAuxNode();
  auxHandleTips(line,idx).forEach(h=>offer(line,idx,h.which,h.p,Math.min(max,18)));
  S.auxLines.forEach(l=>{if(l.kind!=='loop')l.pts.forEach((p,i)=>offer(l,i,null,p,max));}); // an outline loop has none to drag
  return best;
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
/* Regions of box the line keeps, or null when a curved line has no clear sides: extended past its
   ends it crosses itself, or it starts and ends at the same point. */
export function auxKeepRegions(line,box){
  if(line.mirror&&line.axis){ // work in the frame of its own axis, in a box that covers this one
    const bb=bboxOf(box.map(p=>toAxisFrame(line,p))),X=Math.max(Math.abs(bb.x0),Math.abs(bb.x1));
    const own=auxKeepRegions({...moveLine({...line,mirror:false},p=>toAxisFrame(line,p),false),mirror:true},
      [[-X,bb.y0],[X,bb.y0],[X,bb.y1],[-X,bb.y1]]);
    return own&&own.map(loop=>loop.map(p=>fromAxisFrame(line,p)));
  }
  const pts=[],curved=auxIsCurve(line)||line.radius>0;
  auxDisplayPts(line).forEach(p=>{if(!pts.length||Math.hypot(p[0]-pts[pts.length-1][0],p[1]-pts[pts.length-1][1])>1e-9)pts.push(p);});
  const last=pts[pts.length-1];
  if(curved&&Math.hypot(last[0]-pts[0][0],last[1]-pts[0][1])<1e-3)return null;
  if(pts.length<2)return[box];
  let keep=auxSideRegion(pts,line.removeSign,box,curved?endDirs(line):null);
  if(!keep&&curved)return null;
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
// A box symmetric about x=0 that holds the plate and every guide-line point.
function auxBox(inst,lines){
  const bb=bboxOf(inst.outline.concat(...lines.map(l=>auxDisplayPts(l))));
  const X=Math.max(Math.abs(bb.x0),Math.abs(bb.x1))+50;
  return[[-X,bb.y0-50],[X,bb.y0-50],[X,bb.y1+50],[-X,bb.y1+50]];
}
// The removeSign with which the line keeps the side holding the middle of the plate.
function centreKeepSign(inst,line){
  const bb=bboxOf(inst.outline),pts=auxDisplayPts(line);
  const left=auxSideRegion(pts,1,auxBox(inst,[line]),endDirs(line));
  return !left||pointInPoly((bb.x0+bb.x1)/2,(bb.y0+bb.y1)/2,left)?1:-1;
}
// invalid: ids of the lines that could not be applied (see auxKeepRegions); the rest still cut.
/* reverse: keep exactly what the lines together would remove. That differs from flipping every line:
   two lines that each cut off one end would then have no kept side in common. ring: what is left has
   the kept part missing from its middle, which an outline cannot describe. */
export function designCut(inst,lines,reverse=false){
  const box=auxBox(inst,lines),invalid=[],plate=cleanPoly(inst.outline),loops=lines.filter(l=>l.kind==='loop');
  let outlines=[reverse?box:plate];
  lines.forEach(line=>{
    if(line.kind==='loop')return;
    const regions=auxKeepRegions(line,box),next=[];
    if(!regions){invalid.push(line.id);return;}
    outlines.forEach(o=>regions.forEach(r=>polygonIntersectionLoops(o,r).forEach(l=>next.push(l))));
    outlines=next;
  });
  /* Outline loops last: what is inside an odd number of the outlines so far (they can have islands
     now) and inside the loop, or outside it. Keeping the outside of a loop that lies within the plate
     would leave a ring: that loop cannot be applied. */
  loops.forEach(line=>{
    if(cleanPoly(line.pts||[]).length<3){invalid.push(line.id);return;}
    const next=loopCut(outlines,line.pts,line.removeSign);
    if(!reverse&&next.some(o=>polyArea(o)<=-CUT_MIN_PIECE_AREA)){invalid.push(line.id);return;}
    outlines=next;
  });
  // the openings inside a loop: those within what is left are cut as openings, the others change its outline
  const openings=[];
  if(!reverse)loops.filter(l=>l.removeSign>0&&l.voids&&!invalid.includes(l.id)).forEach(line=>loopVoids(line).forEach(v=>{
    if(outlines.some(o=>polyInsidePoly(v,o)&&polyMinDist(v,o)>=OPENING_TOUCH)){openings.push({v,id:line.id});return;}
    const next=loopCut(outlines,v,-1);
    if(next.some(o=>polyArea(o)<0))invalid.push(line.id);else outlines=next;
  }));
  if(reverse)outlines=loops.length?regionLoops([plate,...outlines],([inPlate,...rest])=>inPlate&&rest.filter(Boolean).length%2===0)
    :polygonDifferenceLoops(plate,outlines);
  const ring=reverse&&outlines.some(o=>polyArea(o)<=-CUT_MIN_PIECE_AREA);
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
  const removedSlots=inst.slots.length-pieces.reduce((n,q)=>n+q.slots.length,0),voids=[];
  openings.forEach(({v,id})=>{
    const pc=pieces.find(q=>polyInsidePoly(v,q.outline));if(!pc)return;
    const m=mergeOpening(v,pc.holes,pc.slots);
    if(m.touch||m.failed||!polyInsidePoly(m.poly,pc.outline)){invalid.push(id);return;}
    replaceSlots(pc.slots,m.slots.map(i=>pc.slots[i]),m.poly);voids.push(m.poly);
  });
  const main=pieces.reduce((m,q)=>!m||q.area>m.area?q:m,null);
  const area=pieces.reduce((s,q)=>s+q.area,0),targetArea=Math.abs(polyArea(inst.outline));
  const keptHoles=pieces.flatMap(q=>q.holes),keptSlots=pieces.flatMap(q=>q.slots);
  return{pieces,invalid,ring,voids,outline:main?main.outline:[],bbox:main?main.bbox:null,area,targetArea,
    removedArea:Math.max(0,targetArea-area),
    keptHoleIndices:pieces.flatMap(q=>q.holeIndices),keptHoles,keptSlots,keptCurves:pieces.flatMap(q=>q.curves),
    removedHoles:inst.holes.length-keptHoles.length,removedSlots};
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
/* Point of the path nearest to h: {d, toH: unit vector from it to h, removed: h is on the removal side}.
   At a corner the side is told by the two segments together. */
function nearestOnPath(pts,h,sign){
  let best=null;
  for(let i=0;i<pts.length-1;i++){
    const a=pts[i],b=pts[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy;if(!L2)continue;
    const k=clamp(((h[0]-a[0])*dx+(h[1]-a[1])*dy)/L2,0,1),p=[a[0]+dx*k,a[1]+dy*k],d=Math.hypot(h[0]-p[0],h[1]-p[1]);
    if(!best||d<best.d)best={d,p,i,k};
  }
  if(!best)return null;
  const normal=i=>i>=0&&i<pts.length-1?segPlane(pts[i],pts[i+1],sign).n:[0,0];
  const a=normal(best.i),b=best.k===0?normal(best.i-1):best.k===1?normal(best.i+1):[0,0],n=[a[0]+b[0],a[1]+b[1]];
  const v=[h[0]-best.p[0],h[1]-best.p[1]],removed=v[0]*n[0]+v[1]*n[1]>0;
  return{d:best.d,removed,toH:best.d>1e-9?[v[0]/best.d,v[1]/best.d]:[-a[0],-a[1]]};
}
export function auxLineMeta(line){
  const inst=auxInst();
  const pts=line.pts;
  const pl=segPlane(pts[0],pts[1],line.removeSign);
  let angle=Math.atan2(pl.u[1],pl.u[0])/D2R;
  if(angle>90)angle-=180;if(angle<=-90)angle+=180;
  let datumDist=null,datumHolePos=null,datumSigned=null;
  if(inst&&line.datumIdx!==null&&line.datumIdx!==undefined&&inst.holes[line.datumIdx]){
    const h=inst.holes[line.datumIdx];
    datumHolePos=[h[0],h[1]];
    const near=auxIsCurve(line)?nearestOnPath(auxDisplayPts(line),h,line.removeSign):null;
    // >0 datum on removal side
    datumSigned=near?(near.removed?near.d:-near.d):pl.n[0]*h[0]+pl.n[1]*h[1]-pl.d;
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
// Where the vertical line at x enters the plate from above, and the width of material there.
function topEdgeAt(outline,x){
  const ys=[];
  outline.forEach((a,i)=>{
    const b=outline[(i+1)%outline.length];
    if((a[0]>x)!==(b[0]>x))ys.push(a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]));
  });
  ys.sort((a,b)=>b-a);
  return ys.length>1?{y:ys[0],depth:ys[0]-ys[1]}:null;
}
export function addAuxPreset(kind){
  if(!sel()){toast(t('guide.067'));return;}
  pushHistory();
  const inst=ensureAuxTarget(true);
  const bb=bboxOf(inst.outline),off=(S.auxLines.length%3)*6;
  const cx=(bb.x0+bb.x1)/2,top=topEdgeAt(inst.outline,cx)||{y:bb.y1,depth:bb.h};
  const low=Math.round((top.y-clamp(top.depth*0.4,1.5,8))*10)/10,high=bb.y1+4; // curves dip into the middle of the top edge
  let pts,sign;
  if(kind==='v'){
    const x=Math.round((bb.w*0.35-off)*10)/10;
    pts=[[x,bb.y0-6],[x,bb.y1+6]];sign=1;
  }else if(kind==='h'){
    const y=Math.round((bb.y0+bb.h*0.72-off*0.4)*10)/10;
    pts=[[bb.x0-6,y],[bb.x1+6,y]];sign=-1;
  }else if(kind==='curve'){
    pts=[[bb.x0+8,high],[cx,low],[bb.x1-8,high]];sign=-1;
  }else if(kind==='arc'){
    const w=Math.max(14,(high-low)*1.2); // wider than deep: less than a half circle
    pts=[[cx-w,high],[cx,low],[cx+w,high]];sign=-1;
  }else{
    pts=[[bb.x0+8,bb.y1+4],[cx,bb.y1-4],[bb.x1-8,bb.y1+4]];sign=-1;
  }
  const line={id:S.auxSeq++,kind:kind==='v'||kind==='h'?'line':kind,pts,removeSign:sign,
    mirror:false,datumIdx:null,tag:null};
  if(kind==='curve')line.nodes=pts.map(()=>curveNode());
  S.auxLines.push(line);S.selectedAuxId=line.id;S.auxNode={id:line.id,idx:1};
  refresh();
  toast(t('canvas.021')+S.auxLines.length+t(kind==='curve'?'guide.131':kind==='arc'?'guide.132':'guide.068'));
}

/* ---------- outline loops: a guide line taken from the chassis outline ---------- */
// The ring (world mm) that overlaps the plate most, with the same in plate coordinates: {area, ring, local},
// or null when none of them lies over the plate.
function pickLoopRing(inst,rings){
  let best=null;
  for(const ring of rings){
    if(!ring||ring.length<3)continue;
    const local=ring.map(p=>invXform(inst,p)),area=polygonIntersectionLoops(inst.outline,local).reduce((s,l)=>s+polyArea(l),0);
    if(area>1e-6&&(!best||area>best.area))best={area,ring,local};
  }
  return best;
}
/* The loop can follow the section of the chassis at the top or the bottom face (S.loopFace) instead of the
   outline of the whole height. Its height comes from the chassis holes under the plate (faceHeights) and
   can be typed over; S.loopZ keeps it while the plate, the face and both places stay as they are. */
const loopWait={timer:0}; // the section preview waits SECTION.wait ms after the last change
function loopKey(inst){
  const{x,y,rot}=S.chassisPos;
  return[inst.uid,S.loopFace,inst.x,inst.y,inst.rot,inst.flip?1:0,x,y,rot].join('|');
}
// The faces of the chassis over or under the plate, from the holes under it (faceHeights()).
export function chassisFaces(inst){
  const base=S.chassisBase,outline=worldOutline(inst);
  const idx=base.data.holes.map((h,i)=>{const[x,y]=chassisToWorld(h);return pointInPolyInclusive(x,y,outline)?i:-1;}).filter(i=>i>=0);
  return faceHeights(base,idx);
}
// {key, part, z (mm, chassis z), count (holes it comes from; 0: the whole chassis), auto}, or null when the
// loop follows the outline of the whole height.
export function loopHeight(inst){
  if(S.loopFace==='full'||!inst||!chassisShown()||!chassisHasModel())return null;
  const key=loopKey(inst);
  // the outline too: cutting keeps the first piece's uid and place but not its shape
  if(S.loopZ&&S.loopZ.key===key&&S.loopZ.part===S.chassisPart&&S.loopZ.outline===inst.outline)return S.loopZ;
  const f=chassisFaces(inst),z=S.loopFace==='top'?f.top-SECTION.inset:f.bottom+SECTION.inset;
  S.loopZ={key,part:S.chassisPart,outline:inst.outline,z:Math.round(z*100)/100,count:f.count,model:!!f.model,auto:true};
  return S.loopZ;
}
// The rings (world mm) of the section at that height, or null.
function loopSection(h){
  const rings=sectionAt(S.chassisBase,chassisTrims(),h.z);
  return rings&&rings.map(r=>r.map(chassisToWorld));
}
const previewKey=(inst,h)=>loopKey(inst)+'|'+h.z;
// Is the row of the face on screen: the outline pane of the 3D view, or the Lines pane of the design tool,
// not folded away by the stylesheet?
function loopRowShown(){
  if(outlinePane3D())return true;
  const row=$('#loopSource');
  return S.tool==='cut'&&S.cutMode==='design'&&!$('#paneLines').hidden&&row.style.display!=='none'&&row.offsetParent!==null;
}
// The height of the preview wanted now, or null: the preview shows while choosing, so not with the row out of
// sight and not once the plate has a loop taken at this face and height.
function loopPreviewHeight(inst){
  const h=loopHeight(inst);
  if(!h||!loopRowShown())return null;
  return S.auxLines.some(l=>l.kind==='loop'&&l.src&&l.src.face===S.loopFace&&l.src.z===h.z)?null:h;
}
// The rings (world mm) of the section, or null with a warning when it fails.
function loopSectionSafe(h){
  try{return loopSection(h);}catch(err){console.warn('section failed',err);return null;}
}
// Works out the preview SECTION.wait ms after the last change, unless it is there already.
function queueLoopPreview(inst,h){
  const p=S.loopPreview,key=previewKey(inst,h);
  if(p&&p.key===key&&p.part===S.chassisPart&&p.outline===inst.outline)return;
  clearTimeout(loopWait.timer);
  loopWait.timer=setTimeout(()=>{
    const now=sel(),at=now&&loopPreviewHeight(now);
    if(!at||previewKey(now,at)!==key)return; // moved on meanwhile, or out of sight
    const rings=loopSectionSafe(at),best=rings&&pickLoopRing(now,rings);
    S.loopPreview={key,part:S.chassisPart,outline:now.outline,rings,pick:best&&best.ring};
    draw();syncOutline3D();
  },SECTION.wait);
}
/* What the 3D view shows while choosing: {h: the section height or null for the whole height, rings (world
   mm; none until the preview is worked out), pick: the ring a loop would follow}, or null once the plate
   has a loop taken there. */
export function loopRings3D(inst){
  if(!loopPossible(inst))return null;
  if(S.loopFace!=='full'){
    const h=loopPreviewHeight(inst),p=S.loopPreview;if(!h)return null;
    return p&&p.part===S.chassisPart&&p.outline===inst.outline&&p.key===previewKey(inst,h)?{h,rings:p.rings,pick:p.pick}:{h,rings:null,pick:null};
  }
  if(auxInst()===inst&&S.auxLines.some(l=>l.kind==='loop'&&!l.src))return null;
  const rings=[S.chassis.outline,...(S.chassis.rest||[])],best=pickLoopRing(inst,rings);
  return{h:null,rings,pick:best&&best.ring};
}
// Every ring of the section, the one the loop would follow in bold; nothing for a preview of something else.
function drawLoopPreview(inst){
  const p=S.loopPreview;
  if(!p||!p.rings)return;
  const h=loopPreviewHeight(inst);
  if(!h||p.part!==S.chassisPart||p.outline!==inst.outline||p.key!==previewKey(inst,h))return;
  ctx.save();ctx.strokeStyle=CV.sel;
  for(const ring of p.rings){
    ctx.lineWidth=ring===p.pick?2:1.2;ctx.beginPath();
    ring.forEach((q,i)=>{const c=W2S(q);if(i)ctx.lineTo(c[0],c[1]);else ctx.moveTo(c[0],c[1]);});
    ctx.closePath();ctx.stroke();
  }
  ctx.restore();
}
// The row under ＋ 底盤外形: the face, its height and where that height comes from.
function renderLoopSource(inst){
  const show=S.tool==='cut'&&S.cutMode==='design'&&chassisHasModel()&&loopPossible(inst);
  $('#loopSource').style.display=show?'':'none';
  $$('#loopFace button').forEach(b=>{const on=b.dataset.face===S.loopFace;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  const h=show||outlinePane3D()&&loopPossible(inst)?loopHeight(inst):null;
  $('#loopZWrap').style.display=$('#loopZNote').style.display=h?'':'none';
  if(h){
    const el=$('#loopZ');if(document.activeElement!==el)el.value=fmt(h.z,2);
    $('#loopZNote').textContent=t(!h.auto?'guide.loopZTyped':h.model?'guide.loopZModel':h.count?'guide.loopZHoles':'guide.loopZAll',{0:h.count,1:SECTION.inset});
  }
  const want=h&&loopPreviewHeight(inst);
  if(want){queueLoopPreview(inst,want);return;}
  clearTimeout(loopWait.timer);S.loopPreview=null;
}
// The panel tabs changed: the preview follows the Lines pane.
export function syncLoopPreview(){
  const inst=sel();
  if(inst)renderLoopSource(inst);
  draw();
}
export function setLoopFace(face){S.loopFace=face;refresh();} // refresh() also keeps the setting in the draft
// A height typed for the selected plate, kept within the model.
export function setLoopZ(v){
  const h=loopHeight(sel());if(!h)return;
  if(!Number.isFinite(v)){$('#loopZ').value=fmt(h.z,2);return;} // the field keeps focus after Enter
  const[lo,hi]=cutRange(S.chassisBase.parts,{dir:'z',tilt:0});
  S.loopZ={...h,z:Math.round(clamp(v,lo,hi)*100)/100,auto:false};
  $('#loopZ').value=fmt(S.loopZ.z,2);
  renderAuxUI();draw();syncOutline3D();
}
/* The cheap test behind the button, run on every render: the chassis is shown and the bounding box of
   one of its rings meets that of the plate (world mm). addAuxLoop() and pickLoopRing() decide for real, on click. */
export function loopPossible(inst){
  if(!inst||!chassisShown()||!S.chassis.outline||S.chassis.outline.length<3)return false;
  const pb=bboxOf(worldOutline(inst));
  return[S.chassis.outline,...(S.chassis.rest||[])].some(ring=>{
    if(!ring||ring.length<3)return false;
    const b=bboxOf(ring);
    return b.x0<=pb.x1&&b.x1>=pb.x0&&b.y0<=pb.y1&&b.y1>=pb.y0;
  });
}
/* The loop of a plate moved inwards by inset: where narrow necks make it fall apart, the piece that overlaps
   the plate most. {pts, lost: another piece lay over the plate too, by more than LOOP_CRUMB mm²}, or null. */
const LOOP_CRUMB=5;
function insetLoop(inst,base,inset){
  const found=offsetLoops(base,inset)
    .map(pts=>({pts,over:polygonIntersectionLoops(inst.outline,pts).reduce((s,l)=>s+polyArea(l),0)}))
    .filter(p=>p.over>1e-6).sort((a,b)=>b.over-a.over);
  return found.length?{pts:loopRound(found[0].pts),lost:found.length>1&&found[1].over>LOOP_CRUMB}:null;
}
const loopRound=pts=>pts.map(p=>[Math.round(p[0]*1e6)/1e6,Math.round(p[1]*1e6)/1e6]);
export function addAuxLoop(){
  const inst=sel();
  if(!inst){toast(t('guide.loopNone'));return;}
  const h=loopHeight(inst),p=S.loopPreview;
  let rings;
  if(h){
    if(p&&p.part===S.chassisPart&&p.outline===inst.outline&&p.key===previewKey(inst,h))rings=p.rings;
    else try{rings=loopSection(h);}catch(err){console.warn('section failed',err);toast(t('guide.loopFail'));return;}
    if(!rings){toast(t('guide.loopNoSection'));return;}
  }else rings=chassisShown()?[S.chassis.outline,...(S.chassis.rest||[])]:[];
  const best=pickLoopRing(inst,rings);
  if(!best){toast(t('guide.loopNone'));return;}
  let base=loopRound(simplifyPath(best.local,LOOP.simplify));
  if(polyArea(base)<0)base=base.reverse();
  const loop=insetLoop(inst,base,LOOP.inset);
  if(!loop){toast(t('guide.loopThin',{0:fmt(LOOP.inset,1)}));return;}
  pushHistory();ensureAuxTarget(true);
  const line={id:S.auxSeq++,kind:'loop',base,inset:LOOP.inset,pts:loop.pts,removeSign:1,mirror:false,datumIdx:null,tag:null};
  if(h)line.src={face:S.loopFace,z:h.z}; // only shown: the loop is its points
  S.auxLines.push(line);S.selectedAuxId=line.id;S.auxNode=null;
  showTab('#tabLines');refresh();toast(t('canvas.021')+S.auxLines.length+t('guide.loopAdded')+(loop.lost?t('punct.clauseSep')+t('guide.loopLost'):''));
}
// A new inset for the selected loop; one that does not leave a single loop keeps the old one.
export function setLoopInset(v){
  const line=selAux();if(!line||line.kind!=='loop')return;
  if(!Number.isFinite(v)){renderAuxUI();return;}
  const inset=Math.round(clamp(v,...LOOP.insetRange)*100)/100,loop=insetLoop(auxInst(),line.base,inset);
  if(!loop){toast(t('guide.loopBad'));renderAuxUI();return;}
  pushHistory();line.inset=inset;line.pts=loop.pts;refresh();if(loop.lost)toast(t('guide.loopLost'));
}
// The selected guide line keeps the other side.
export function flipAuxSide(){
  const line=selAux();if(!line)return;
  pushHistory();line.removeSign*=-1;refresh();toast(t('guide.044'));
}
/* Where a point of a guide line goes (world point w, plate inst): on a hole of the plate within 22 px,
   else, with the chassis shown and snapping on, on a chassis hole, a corner or a side of the chassis
   outline (marked like a snap of a plate onto a hole), else on the 0.5 mm grid when snapping is on.
   Returns {pt: plate coordinates, datum: index of the hole or null}. */
export function snapGuide(inst,w){
  const hole=nearestHole(inst,w,22);
  S.snapPoint=null;
  if(hole)return{pt:hole.local.slice(),datum:hole.idx};
  const on=S.snapOn?chassisSnap(w,22):null;
  if(on){S.snapPoint=on;return{pt:invXform(inst,on),datum:null};}
  const lp=invXform(inst,w);
  return{pt:S.snapOn?[Math.round(lp[0]*2)/2,Math.round(lp[1]*2)/2]:lp,datum:null};
}

/* Plain-language description of a guide line for canvas label + panel card. */
export function auxDescribe(line){
  const m=auxLineMeta(line);
  if(line.kind==='loop'){
    const type=t(fitsChassis(line)?'clear.type':'guide.loopType'),inset=t(line.inset<0?'guide.loopOut':'guide.loopIn',{0:fmt(Math.abs(line.inset),2)});
    const from=line.src?fitsChassis(line)?t(line.src.face==='cad'?'cad.src':'clear.src',{0:fmt(line.src.gap,2)}):t(line.src.face==='top'?'guide.loopSrcTop':'guide.loopSrcBottom',{0:fmt(line.src.z,2)}):'';
    const pos=from?from+' · '+inset:inset;
    return{meta:m,type,pos,keep:t(line.removeSign>0?'guide.loopKeepIn':'guide.loopKeepOut'),angleTxt:'—',datum:null,canvas:type+' · '+pos};
  }
  const ang=m.angle,absAng=Math.abs(ang);
  const vertical=absAng>80,horizontal=absAng<10;
  const curve=auxIsCurve(line),arc=line.kind==='arc'?arcGeom(line.pts):null;
  const type=line.kind==='poly'?t('guide.008')
    :curve?t(line.kind==='arc'?'guide.121':'guide.120')
    :vertical?t('guide.009')
    :horizontal?t('guide.010')
    :t('guide.011');
  let pos;
  if(line.kind==='poly')pos=t('guide.012', { 0: line.pts.length })+(line.radius>0?t('guide.123',{0:fmt(line.radius,1)}):'');
  else if(line.kind==='curve')pos=t('guide.012', { 0: line.pts.length });
  else if(line.kind==='arc')pos=arc?t('guide.122',{0:fmt(arc.r,1)}):t('guide.139');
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
  if(bend)keep=curve?t(bend>0?'guide.117':'guide.118'):t(bend>0?'guide.114':'guide.115');
  else{
    // keep side = opposite the removal normal of the longest segment (of a curve: of the line
    // joining its ends); dominant axis word
    const pts=curve?[line.pts[0],line.pts[line.pts.length-1]]:line.pts;let k=0;
    for(let i=1;i<pts.length-1;i++)if(Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1])>Math.hypot(pts[k+1][0]-pts[k][0],pts[k+1][1]-pts[k][1]))k=i;
    const pl=segPlane(pts[k],pts[k+1],line.removeSign),kn=[-pl.n[0],-pl.n[1]];
    const keepWord=Math.abs(kn[0])>=Math.abs(kn[1])
      ?(kn[0]>=0?t('guide.019'):t('guide.020'))
      :(kn[1]>=0?t('guide.021'):t('guide.022'));
    keep=t('guide.023', { 0: keepWord });
  }
  const angleTxt=line.kind!=='line'?'—':fmt(ang,1)+'°'+(vertical?t('guide.024'):horizontal?t('guide.025'):t('guide.026'));
  const datum=m.datumHolePos
    ?t('guide.027', { 0: (line.datumIdx+1), 1: fmt(m.datumHolePos[0]), 2: fmt(m.datumHolePos[1]) })
     +t(curve?'guide.119':'guide.028', { 0: fmt(m.datumDist,2), 1: t(m.datumSigned>0?'guide.sideRemove':'guide.sideKeep') })
    :null;
  const canvas=type+(line.kind==='poly'||line.kind==='curve'?'':' · '+pos)+(line.mirror?t('guide.029'):'');
  return{meta:m,type,pos,keep,angleTxt,datum,canvas};
}
/* A polyline or curve that always bends the same way, by less than a half turn in all, encloses the
   region on its inner side: 1 when it keeps only that region, -1 when it removes only that
   region, 0 for a straight or zigzag line. */
export function auxBendKeep(line){
  if(line.kind==='line')return 0;
  const pts=auxIsCurve(line)?auxDisplayPts(line):line.pts;let sign=0,turn=0;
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
  syncPen();renderToolBar();
  const list=$('#auxList'),stats=$('#designStats');
  const inst=sel(),target=auxInst(),line=selAux();
  const nameEl=$('#jigName');
  $('#addAuxLoop').disabled=!loopPossible(inst);
  renderLoopSource(inst);
  if(document.activeElement!==nameEl)nameEl.value=inst?(inst.jigName||''):'';
  nameEl.disabled=!inst;
  $('#auxEdit').style.display=line?'':'none';
  stats.innerHTML='';
  syncItemPane('#designControls',target?S.auxLines.length:0);
  if(!target||!S.auxLines.length){
    const other=inst&&!target&&S.auxLines.length;
    list.innerHTML=noteHTML(!inst?t('guide.069'):other?t('guide.070',{0:escapeHTML(inst.srcId)}):t('guide.071'));
    return;
  }else{
    list.innerHTML=S.auxLines.map((l,i)=>{
      const d=auxDescribe(l);
      return '<button class="aux-row'+(l.id===S.selectedAuxId?' sel focus':'')+'" data-aux="'+l.id+'" aria-pressed="'+(l.id===S.selectedAuxId)+'">'
        +'<span class="aid">L'+(i+1)+'</span><span class="ameta"><b>'+escapeHTML(d.type)+'</b>'+t('punct.sep')+escapeHTML(d.pos)
        +t('punct.sep')+escapeHTML(d.keep)+(l.mirror?t('punct.sep')+t('guide.035'):'')+'</span></button>';
    }).join('');
    $$('#auxList [data-aux]').forEach(b=>b.onclick=()=>{
      S.selectedAuxId=parseInt(b.dataset.aux);renderAuxUI();draw();
    });
  }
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
    const idx=selAuxNode(),show=(id,on)=>{$(id).style.display=on?'':'none';};
    show('#auxDatumWrap',m.datumDist!==null);
    const arc=line.kind==='arc',bendable=line.kind==='poly'||line.kind==='curve',loop=line.kind==='loop';
    show('#auxPosFields',!auxIsCurve(line)&&!loop);
    show('#auxInsetWrap',loop);show('#auxMirror',!loop);
    if(loop){setVal('#auxInset',fmt(line.inset,2));$('#auxDatumInfo').textContent=t('guide.loopNote');}
    show('#auxRadiusWrap',arc||line.kind==='poly');
    $('#auxRadiusLabel').textContent=t(arc?'guide.125':'guide.124');
    const g=arc?arcGeom(line.pts):null;
    setVal('#auxRadius',arc?(g?fmt(g.r,2):''):fmt(line.radius||0,1));
    $('#auxDatumLabel').textContent=t(auxIsCurve(line)?'guide.128':'html.102');
    show('#auxNodeTools',bendable);show('#auxNodeType',line.kind==='curve');
    $('#auxNodeType').disabled=idx===null;
    $('#auxNodeType').textContent=t(line.kind==='curve'&&idx!==null&&line.nodes[idx].corner?'guide.127':'guide.126');
    $('#auxDelNode').disabled=idx===null||line.pts.length<=2;
  }
  const p=designPreview();if(!p)return;
  const fact=(label,value)=>statHTML(label,value,'fact');
  stats.innerHTML=
    fact(t('guide.079'),p.pieces.length?p.pieces.map(q=>fmt(q.bbox.w,1)+' × '+fmt(q.bbox.h,1)).join(' / ')+' mm'+(p.pieces.length>1?t('guide.107',{0:p.pieces.length}):''):t('guide.080'))
    +fact(t('guide.081'),fmt(p.removedArea,0)+' mm²')
    +fact(t('guide.082'),p.removedHoles+t('guide.083')+p.removedSlots+' '+t('guide.084'));
}
// Why the plate cannot be cut along the guide lines; empty when it can.
export function designProblem(p){
  if(isPocket(auxInst()))return t('pocket.fixed');
  const loop=id=>(S.auxLines.find(l=>l.id===id)||{}).kind==='loop',rings=p.invalid.filter(loop),rest=p.invalid.filter(id=>!loop(id));
  return rest.length?t('guide.129',{0:auxNames(rest)}):rings.length?t('guide.loopRing',{0:auxNames(rings)})
    :!p.pieces.length||p.area<5?t('guide.088'):'';
}
// What belongs to the pending design as a whole: the numbers on the tabs and the button that applies
// all of it. The next step is the highlighted one: apply, and once that is done, export.
export function renderDesignFoot(){
  const inst=sel(),target=auxInst(),lines=target?S.auxLines.length:0,openings=target?pendingOpenings():0;
  const count=(id,n)=>{$(id).textContent=n||'';};
  count('#linesCount',lines);count('#openingsCount',openings);count('#setCount',S.jigSet.pieces.length);
  const problem=lines?designProblem(designPreview()):'',ready=lines?!problem:openings>0&&openingFits(inst);
  const btn=$('#applyDesign'),stl=$('#exportDesignStl'),note=$('#applyNote');
  btn.textContent=t(!openings?'design.cut':lines?'design.cutWith':'design.apply',{0:openings});
  btn.disabled=!ready;stl.disabled=!S.instances.length;
  const done=!!inst&&inst.isJig&&!lines&&!openings;
  btn.classList.toggle('primary',!done);stl.classList.toggle('primary',done);
  const said=problem||(lines&&target.diff&&designPreview().pieces.length>1?t('diff.willSplit'):'');
  note.textContent=said;note.hidden=!said;note.classList.toggle('bad',!!problem);
}
// Labels (L1, L2 …) of the guide lines with these ids.
function auxNames(ids){return listJoin(ids.map(id=>'L'+(S.auxLines.findIndex(l=>l.id===id)+1)));}
// Every point moves by exactly the same offset (only float noise is rounded off): rounding them one
// by one would change the radius of an arc.
export function shiftAuxPts(pts,dx,dy){
  return pts.map(p=>[Math.round((p[0]+dx)*1e6)/1e6,Math.round((p[1]+dy)*1e6)/1e6]);
}
export function translateAuxLine(line,dx,dy){
  line.pts=shiftAuxPts(line.pts,Math.round(dx*1000)/1000,Math.round(dy*1000)/1000);
}
export function setAuxDatumDistance(targetDist){
  const line=selAux(),inst=auxInst();
  if(!line||!inst)return;
  const m=auxLineMeta(line);
  if(!m.datumHolePos){toast(t('guide.053'));return;}
  targetDist=Math.max(0,Math.round(targetDist*10)/10);
  if(auxIsCurve(line)){
    // move the curve straight towards (or away from) the hole; another part of it can then be the
    // nearest one, so repeat. A curve wrapped around the hole may have no such position.
    const trial={...line},gap=()=>nearestOnPath(auxDisplayPts(trial),m.datumHolePos,line.removeSign);
    let near=gap();
    for(let k=0;near&&k<40&&Math.abs(near.d-targetDist)>0.002;k++){
      const move=near.d-targetDist;
      trial.pts=shiftAuxPts(trial.pts,near.toH[0]*move,near.toH[1]*move);near=gap();
    }
    if(!near||Math.abs(near.d-targetDist)>0.01){toast(t('guide.130'));renderAuxUI();return;}
    pushHistory();line.pts=trial.pts;refresh();return;
  }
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
  j.drilled=j.drilled.map(h=>[h[0]-c[0],h[1]-c[1],...h.slice(2)]);
  j.slots=j.slots.map(sl=>sl.map(sh));
  j.curves=j.curves.map(cv=>Array.isArray(cv[0])?cv.map(sh):sh(cv));
  j.cuts=j.cuts.map(line=>moveLine(line,sh,false));
  j.machiningNotes.forEach(nt=>{
    nt.x-=c[0];nt.y-=c[1];
    if(nt.type==='chamfer')nt.text=t('slots.100')+fmt(nt.x,1)+', '+fmt(nt.y,1)+t('slots.101');
  });
  j.x=w[0];j.y=w[1];
}
// The lines that still form part of the outline: a later cut can remove the whole edge an earlier one made.
export function boundingCuts(lines,outline){return lines.filter(line=>lineOnOutline(line,outline));}
export function lineOnOutline(line,outline){
  const paths=cutPaths(line,1000);
  const on=(x,y)=>paths.some(path=>path.some((p,i)=>i&&pointSegDist(x,y,path[i-1],p)<0.02));
  return outline.some((a,i)=>{
    const b=outline[(i+1)%outline.length],at=k=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
    return Math.hypot(b[0]-a[0],b[1]-a[1])>1e-6&&on(...at(0.3))&&on(...at(0.7));
  });
}
/* Rollers refer to holes by index: after a cut they follow the hole to its piece, or go with the
   removed part. parts: {uid, holeIndices: old index of each hole that is left}. */
function moveRollers(uid,parts){
  S.rollers=S.rollers.filter(r=>{
    if(r.uid!==uid)return true;
    const part=parts.find(q=>q.holeIndices.includes(r.holeIdx));if(!part)return false;
    r.uid=part.uid;r.holeIdx=part.holeIndices.indexOf(r.holeIdx);return true;
  });
  if(!S.rollers.some(r=>r.id===S.selectedRollerId))S.selectedRollerId=null;
}
/* The plates that the pieces {outline, holes, slots, curves, bbox, drilled} of a cut along lines make: copies
   that still have the uid of the plate, which stays as it is. Each keeps the drilled holes it still has, of the
   plate's and of its own drilled (holes drilled with the cut, if any). */
export function jigPieces(inst,pieces,lines){
  const pieceAt=(x,y)=>pieces.find(q=>pointInPolyInclusive(x,y,q.outline,1e-7))||pieces[0];
  const baseName=inst.jigName||defaultJigName(inst.srcId),notes=inst.machiningNotes||[];
  const cuts=[...(inst.cuts||[]),...lines.map(({id,datumIdx,tag,...line})=>cloneJSON(line))];
  const clear=lines.find(l=>fitsChassis(l)&&l.removeSign>0); // made to fit the chassis: a template
  return pieces.map((q,k)=>{
    const j=cloneJSON(inst);
    j.outline=q.outline;j.holes=q.holes;j.slots=q.slots;j.curves=q.curves;
    j.drilled=drilledHoles(q.holes,q.slots,[...(inst.drilled||[]),...(q.drilled||[])]);
    j.cuts=cloneJSON(boundingCuts(cuts,q.outline));
    j.machiningNotes=cloneJSON(notes.filter(nt=>pieceAt(nt.x,nt.y)===q));
    if(clear)j.template=templateFace(clear.src.side!=='over',j.flip);
    j.isJig=true;j.jigName=pieces.length>1?baseName+'-'+(k+1):baseName;
    if(pieces.length>1)j.diff=null; // each has its own origin now: the cut that fits the chassis is final
    if(pieces.length>1)recenterPiece(j,inst,[(q.bbox.x0+q.bbox.x1)/2,(q.bbox.y0+q.bbox.y1)/2]);
    return j;
  });
}
/* Put the plates of a cut in the place of the plate, which becomes the first of them; the others follow it. They
   stay together, in the object of the plate or in a new one, which is returned. */
function placeJigs(inst,made,pieces){
  const was={...inst},baseName=inst.jigName||defaultJigName(inst.srcId),jigs=made.map((j,k)=>k?{...j,uid:S.uidSeq++}:Object.assign(inst,j));
  moveRollers(inst.uid,jigs.map((j,k)=>({uid:j.uid,holeIndices:pieces[k].holeIndices})));
  brakesToPieces(was,jigs);S.instances.splice(S.instances.indexOf(inst)+1,0,...jigs.slice(1));
  return pieces.length>1&&(inst.objId??null)===null?createObject(jigs,baseName):null;
}
export function splitIntoJigs(inst,pieces,lines){return placeJigs(inst,jigPieces(inst,pieces,lines),pieces);}
/* What cutting a plate along lines makes of it, with the openings of pend in it: {jigs: jigPieces(), pieces, done:
   bakeInto()}. Neither the plate nor S changes. cut: designCut() of the same lines, when it is there already. */
export function cutPlate(plate,lines,pend,cut=designCut(plate,lines)){
  const inst=cloneJSON(plate),pieces=cut.pieces.map(q=>({...q,holes:q.holes.slice(),slots:q.slots.slice()}));
  const pieceAt=(x,y)=>pieces.find(q=>pointInPolyInclusive(x,y,q.outline,1e-7))||pieces[0];
  const eff={outline:cut.outline,pieces:pieces.map(q=>q.outline),slots:cut.keptSlots.slice(),holes:cut.keptHoles.slice()};
  const addSlot=(poly,merged)=>{
    replaceSlots(eff.slots,merged,poly);
    pieces.forEach(q=>{q.slots=q.slots.filter(sl=>!merged.includes(sl));});
    pieceAt(...poly[0]).slots.push(poly); // the middle of a merged opening can lie outside of it, a corner cannot
  };
  const done=bakeInto(inst,pend,eff,addSlot,hole=>{eff.holes.push(hole);pieceAt(hole[0],hole[1]).holes.push(hole);},
    hole=>{const q=pieceAt(hole[0],hole[1]);(q.drilled??=[]).push(hole);});
  return{pieces,done,jigs:jigPieces(inst,pieces,lines)};
}
export function applyDesignCut(){
  const inst=auxInst();
  if(!inst||!S.auxLines.length){toast(t('guide.093'));return null;}
  const p=designPreview();
  const problem=designProblem(p);
  if(problem){toast(problem);return null;}
  pushHistory();
  const{pieces,done,jigs}=cutPlate(inst,S.auxLines,pendingDesign(),p);
  recordStep(jigs[0],{kind:'design',lines:S.auxLines,...openingsDone(pendingDesign(),done.left)});
  const openings=openingsText(keepLeft(done)),grouped=placeJigs(inst,jigs,pieces);
  S.auxLines=[];S.selectedAuxId=null;
  refresh();
  toast(t('guide.095')+fmt(p.bbox.w,1)+' × '+fmt(p.bbox.h,1)+t('guide.096')
    +(pieces.length>1?t('guide.108',{0:pieces.length}):'')
    +(grouped?t('object.026',{0:grouped.name}):'')
    +(openings?t('punct.clauseSep')+openings:'')
    +t('guide.105'));
  return p;
}

/* ---------- spring slots : internal windows in the jig ----------
   Pending spring slots live in plate-local mm (target = auxForUid). They are
   previewed red/pink, then baked into inst.slots so 2D, 3D and STL all
   cut them out as real internal openings. */

// Bezier handles of one point of a curve: a thin line to a small knob at each tip.
function drawHandles(line,idx,toS){
  auxHandleTips(line,idx).forEach(h=>{
    const a=toS(line.pts[idx]),b=toS(h.p);
    ctx.strokeStyle=CV.removeInk;ctx.lineWidth=1.4;
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    ctx.beginPath();ctx.arc(b[0],b[1],5.5,0,Math.PI*2);
    ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();ctx.stroke();
  });
}
export function drawAuxLines(full){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const toS=p=>W2S(xform(inst,p));
  const ext=(full?16:8)/S.view.scale; // both ends continue a little, as the cut does
  const drawPath=(line,sx)=>{
    const pts=auxDisplayPts(line),[u0,u1]=endDirs(line),a=pts[0],b=pts[pts.length-1];
    ctx.beginPath();
    [[a[0]-u0[0]*ext,a[1]-u0[1]*ext],...pts,[b[0]+u1[0]*ext,b[1]+u1[1]*ext]].forEach((p,i)=>{
      const q=toS([p[0]*sx,p[1]]);if(i)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);
    });
    ctx.stroke();
  };
  S.auxLines.forEach((line,idx)=>{
    const selected=line.id===S.selectedAuxId;
    ctx.save();
    ctx.strokeStyle=selected?CV.removeInk:CV.removeLine;
    ctx.lineWidth=selected?3:2.1;
    ctx.setLineDash([9,5]);
    if(!full)ctx.globalAlpha=0.55;
    drawPath(line,1);
    if(line.mirror){
      ctx.globalAlpha*=0.55;
      drawPath(line,-1);
      ctx.globalAlpha=full?1:0.55;
    }
    ctx.setLineDash([]);
    const picked=full&&selected?selAuxNode():null;
    drawHandles(line,picked,toS);
    // the points to drag (an outline loop has none)
    if(line.kind!=='loop')line.pts.forEach((pt,i)=>{
      const p=toS(pt),on=i===picked;
      ctx.beginPath();ctx.arc(p[0],p[1],selected?10:7.5,0,Math.PI*2);
      ctx.fillStyle=on?CV.removeInk:'rgba(255,255,255,.92)';ctx.fill();
      ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.1;ctx.stroke();
      ctx.strokeStyle=on?'#fff':CV.removeInk;
      ctx.beginPath();ctx.moveTo(p[0]-5,p[1]);ctx.lineTo(p[0]+5,p[1]);
      ctx.moveTo(p[0],p[1]-5);ctx.lineTo(p[0],p[1]+5);ctx.stroke();
    });
    if(full){
      const m=auxLineMeta(line);
      const mid=toS(lineAnchors(line)[1].p),text=auxDescribe(line).canvas;
      // compact: above the upper end, which is mostly outside the plate
      const ends=[line.pts[0],line.pts[line.pts.length-1]].map(toS).sort((a,b)=>a[1]-b[1]);
      const at=COMPACT.matches?[ends[0][0],ends[0][1]-21]:[mid[0],mid[1]-24];
      drawItemPill(inst,'aux',line.id,{name:'L'+(idx+1),text,live:text},at[0],at[1],CV.removeInk);
      if(selected){
        // keep / remove side labels along the removal normal.
        // The remove label is a clickable pill: clicking it deletes this guide line.
        // Not on a compact screen: they cover the plate, the colours show the sides and the panel deletes.
        if(!COMPACT.matches){
          const lp=auxSideLabelPos(inst,line);
          const sans='900 12px "Noto Sans TC",sans-serif';
          drawPill(t('guide.039'),lp.remove[0],lp.remove[1],CV.removeInk,{font:sans,h:22});
          ctx.font=sans;ctx.textAlign='center';ctx.fillStyle=CV.keep;ctx.fillText(t('guide.004'),lp.keep[0],lp.keep[1]+4);
        }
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
}
// The guide line being dragged out; the plate becomes the target of the design once it is drawn.
function drawNewLine(inst){
  if(!S.drag||S.drag.type!=='aux-new')return;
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
export function drawDesignPreview(){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const p=designPreview();
  if(p){
    const alpha=0.34;
    const kept=[...p.pieces.map(q=>q.outline),...p.voids].map(o=>o.map(pt=>W2S(xform(inst,pt)))); // an opening in a piece is removed again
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
    if(p.removedArea>1&&!COMPACT.matches){
      const bb=bboxOf(worldOutline(inst));
      const tp=W2S([(bb.x0+bb.x1)/2,bb.y1]);
      ctx.font='900 12px "Noto Sans TC",sans-serif';ctx.textAlign='center';
      ctx.fillStyle=CV.removeInk;
      ctx.fillText(t('guide.040'),tp[0],Math.max(18,tp[1]-34));
    }
  }
  drawAuxLines(true);
}

/* ---------- pen: draw a curve point by point ----------
   S.penDraft = {uid, pts, nodes, datums, hover}, plate-local mm. A click adds a corner point, a press
   and drag a smooth one with mirrored handles. Points are added on release, so the first finger of a
   pinch adds none. The draft is not part of the design (nor of undo) until it is finished. */
export function penActive(){
  const d=S.penDraft,inst=sel();
  return !!d&&!!inst&&d.uid===inst.uid&&S.tool==='cut'&&S.cutMode==='design'&&!S.cutoutPicking;
}
// Drop a draft whose tool, mode or plate was left, and show the pen bar only while drawing.
export function syncPen(){
  if(S.penDraft&&!penActive())S.penDraft=null;
  const d=S.penDraft,bar=$('#penBar');if(!bar)return;
  bar.style.display=d?'':'none';
  if(!d)return;
  $('#penInfo').textContent=t('guide.135',{0:d.pts.length});
  $('#penFinish').disabled=d.pts.length<2;
  $('#penBack').disabled=!d.pts.length;
}
function startPen(){
  const inst=sel();
  if(!inst){toast(t('guide.067'));return;}
  if(S.penDraft)return;
  S.cutoutPicking=false;S.cutoutDraft=[];S.pick=S.paste=null;
  S.penDraft={uid:inst.uid,pts:[],nodes:[],datums:[],hover:null};
  closePanels();refresh();toast(t('guide.134'));
}
function finishPen(){
  const d=S.penDraft;
  if(d.pts.length<2){toast(t('guide.136'));return;}
  S.penDraft=null;S.snapPoint=null;
  pushHistory();
  const inst=ensureAuxTarget(true);
  const line={id:S.auxSeq++,kind:'curve',pts:d.pts,nodes:d.nodes,removeSign:1,
    mirror:false,datumIdx:d.datums.find(i=>i!==null)??null,tag:null};
  line.removeSign=centreKeepSign(inst,line);
  S.auxLines.push(line);S.selectedAuxId=line.id;S.auxNode=null;
  refresh();toast(t('canvas.021')+S.auxLines.length+t('guide.131'));
}
function cancelPen(){S.penDraft=null;S.snapPoint=null;refresh();toast(t('guide.137'));}
// Take back the last point; false when there is none.
export function penStepBack(){
  const d=S.penDraft;if(!d||!d.pts.length)return false;
  d.pts.pop();d.nodes.pop();d.datums.pop();refresh();return true;
}
function penSnap(x,y){
  const sn=snapGuide(sel(),S2W(x,y));
  return{pt:sn.pt.map(v=>Math.round(v*100)/100),datum:sn.datum};
}
export function penPress(x,y){
  const sn=penSnap(x,y);
  S.penDraft.hover=null;
  S.drag={type:'pen',x,y,pt:sn.pt,datum:sn.datum,handle:null};
  draw();
}
export function penDrag(x,y){
  const g=S.drag;
  if(!g.handle&&Math.hypot(x-g.x,y-g.y)<6)return; // still a click
  const p=invXform(sel(),S2W(x,y));
  g.handle=[p[0]-g.pt[0],p[1]-g.pt[1]].map(v=>Math.round(v*100)/100);
  draw();
}
export function penRelease(){
  const d=S.penDraft,g=S.drag,n=d.pts.length;
  const node=g.handle?{corner:false,in:g.handle.map(v=>-v),out:g.handle}:curveNode(true);
  const last=n?W2S(xform(sel(),d.pts[n-1])):null,at=W2S(xform(sel(),g.pt));
  if(last&&Math.hypot(last[0]-at[0],last[1]-at[1])<=8){ // on the last point: finish, or pull new handles out of it
    if(g.handle)d.nodes[n-1]=node;
    else if(n>1){finishPen();return;}
  }else if(n>=MAX_CURVE_NODES)toast(t('guide.091',{0:MAX_CURVE_NODES}));
  else{d.pts.push(g.pt);d.nodes.push(node);d.datums.push(g.datum);}
  refresh();
}
export function penHover(x,y){S.penDraft.hover=x===null?null:penSnap(x,y).pt;draw();}
export function drawPenDraft(){
  if(!penActive())return;
  const inst=sel(),d=S.penDraft,g=S.drag&&S.drag.type==='pen'?S.drag:null,toS=p=>W2S(xform(inst,p));
  const line={kind:'curve',pts:d.pts.slice(),nodes:d.nodes.slice()};
  if(g){line.pts.push(g.pt);line.nodes.push(g.handle?{corner:false,in:g.handle.map(v=>-v),out:g.handle}:curveNode(true));}
  const n=line.pts.length,stroke=l=>{
    ctx.beginPath();
    auxDisplayPts(l).forEach((p,i)=>{const q=toS(p);if(i)ctx.lineTo(q[0],q[1]);else ctx.moveTo(q[0],q[1]);});
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.6;
  if(n>1)stroke(line);
  if(n&&d.hover&&!g){ // where a click would take the curve
    ctx.lineWidth=1.8;ctx.setLineDash([6,5]);ctx.globalAlpha=0.7;
    stroke({kind:'curve',pts:[line.pts[n-1],d.hover],nodes:[line.nodes[n-1],curveNode(true)]});
    ctx.setLineDash([]);ctx.globalAlpha=1;
  }
  if(n&&!line.nodes[n-1].corner){ // handles of the last point, both shown while it is being placed
    const p=line.pts[n-1],h=line.nodes[n-1];
    drawHandles({kind:'curve',pts:[p,p,p],nodes:[curveNode(),h,curveNode()]},1,toS);
  }
  line.pts.forEach((pt,i)=>{
    const p=toS(pt);
    ctx.beginPath();ctx.arc(p[0],p[1],7.5,0,Math.PI*2);
    ctx.fillStyle=i===n-1?CV.removeInk:'rgba(255,255,255,.92)';ctx.fill();
    ctx.strokeStyle=CV.removeInk;ctx.lineWidth=2.1;ctx.stroke();
  });
  ctx.restore();
}
function onPenKey(e){
  if(!penActive()||S.modalOpen||isTypingTarget(e.target)||$('.overlay.open'))return false;
  if(e.key==='Enter'){
    if(e.target instanceof Element&&e.target.closest('#penBar'))return true; // activates that button
    e.stopImmediatePropagation();finishPen();
  }else if(e.key==='Escape')cancelPen();
  else if(e.key==='Backspace'||e.key==='Delete')penStepBack();
  else return false;
  e.preventDefault();return true;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initGuideLines(){
  $$('[data-tool]').forEach(b=>b.onclick=()=>{setTool(b.dataset.tool);announceTool(b.dataset.tool);});
  $$('#cutDir button').forEach(b=>b.onclick=()=>{S.cutDir=b.dataset.dir;$$('#cutDir button').forEach(x=>x.classList.toggle('on',x===b));syncRefFromParams();draw();});
  $('#keepSideBtn').onclick=()=>{S.removeSign*=-1;if(S.cutMode==='holes'&&S.holePick.length===2)buildHoleLine();syncParamsFromRef();draw();toast(t('guide.044'));};
  $('#resetRefBtn').onclick=()=>{S.refForUid=null;ensureRefLine();syncParamsFromRef();draw();};
  $$('[data-cut-mode]').forEach(b=>b.onclick=()=>setCutMode(b.dataset.cutMode));
  $('#datumMinus').onclick=()=>setDatumDistance((parseFloat($('#datumDist').value)||0)-0.1);
  $('#datumPlus').onclick=()=>setDatumDistance((parseFloat($('#datumDist').value)||0)+0.1);
  $('#datumDist').addEventListener('change',e=>setDatumDistance(parseFloat(e.target.value)||0));
  $('#holeOffset').addEventListener('input',()=>{if(S.holePick.length===2)buildHoleLine();syncDatumUI();draw();});
  ['cutDist','cutAngle'].forEach(id=>document.getElementById(id).addEventListener('input',()=>{syncRefFromParams();draw();}));
  ['cutDist','cutAngle','cutSym'].forEach(id=>{
    document.getElementById(id).addEventListener('input',draw);
    document.getElementById(id).addEventListener('change',draw);
  });
  $('#applyCut').onclick=applyCut;
  $('#addAuxV').onclick=()=>addAuxPreset('v');
  $('#addAuxH').onclick=()=>addAuxPreset('h');
  $('#addAuxPoly').onclick=()=>addAuxPreset('poly');
  $('#addAuxCurve').onclick=()=>addAuxPreset('curve');
  $('#addAuxArc').onclick=()=>addAuxPreset('arc');
  $('#addAuxPen').onclick=startPen;
  $('#addAuxLoop').onclick=addAuxLoop;
  $$('#loopFace button').forEach(b=>b.onclick=()=>setLoopFace(b.dataset.face));
  $('#loopZ').addEventListener('change',e=>setLoopZ(parseFloat(e.target.value)));
  $('#auxInset').addEventListener('change',e=>setLoopInset(parseFloat(e.target.value)));
  $('#penFinish').onclick=finishPen;
  $('#penBack').onclick=penStepBack;
  $('#penCancel').onclick=cancelPen;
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
  $('#auxFlipSide').onclick=flipAuxSide;
  $('#auxMirror').onclick=()=>{
    const line=selAux();if(!line)return;
    pushHistory();line.mirror=!line.mirror;refresh();
    toast(line.mirror?t('guide.089'):t('guide.090'));
  };
  $('#auxDelete').onclick=()=>{const line=selAux();if(line)deleteAuxLine(line.id);};
  document.addEventListener('keydown',e=>{
    if(onPenKey(e))return;
    if(e.key!=='Delete'&&e.key!=='Backspace')return;
    if(S.modalOpen||isTypingTarget(e.target))return;
    if(S.tool!=='cut'||S.cutMode!=='design')return;
    const line=auxInst()&&selAux();if(!line)return; // only while its plate is selected and the line is shown
    e.preventDefault();deleteAuxLine(line.id);
  });
  $('#auxRadius').addEventListener('change',e=>{
    const line=selAux();if(!line)return;
    const v=parseFloat(e.target.value);
    if(line.kind==='arc'){
      const[a,,b]=line.pts,half=Math.hypot(b[0]-a[0],b[1]-a[1])/2;
      if(!(v>0)||half<1e-6){renderAuxUI();return;}
      pushHistory();line.pts=arcWithRadius(line.pts,Math.min(v,1000));refresh();
      if(v<half-0.005)toast(t('guide.138',{0:fmt(half,2)}));
    }else if(line.kind==='poly'){
      if(isNaN(v)){renderAuxUI();return;}
      pushHistory();line.radius=Math.round(clamp(v,0,100)*100)/100;refresh();
    }
  });
  $('#auxAddNode').onclick=()=>{
    const line=selAux();if(!line||(line.kind!=='poly'&&line.kind!=='curve'))return;
    const max=line.kind==='curve'?MAX_CURVE_NODES:12;
    if(line.pts.length>=max){toast(t('guide.091',{0:max}));return;}
    const idx=selAuxNode();
    pushHistory();
    // after the picked point, or in the middle of the longest segment
    S.auxNode={id:line.id,idx:insertNode(line,idx===null?lineAnchors(line)[0].i:Math.min(idx,line.pts.length-2))};
    refresh();toast(t('guide.092'));
  };
  $('#auxDelNode').onclick=()=>{
    const line=selAux(),idx=selAuxNode();if(idx===null||line.pts.length<=2)return;
    pushHistory();removeNode(line,idx);
    S.auxNode={id:line.id,idx:Math.min(idx,line.pts.length-1)};
    refresh();toast(t('guide.133'));
  };
  $('#auxNodeType').onclick=()=>{
    const line=selAux(),idx=selAuxNode();if(idx===null||line.kind!=='curve')return;
    pushHistory();line.nodes[idx]=curveNode(!line.nodes[idx].corner);refresh();
  };
  $('#jigName').addEventListener('input',e=>{
    const inst=sel();if(inst)inst.jigName=e.target.value.slice(0,40);
  });
  $('#jigName').addEventListener('change',()=>refresh());
  $('#applyDesign').onclick=()=>{if(auxInst()&&S.auxLines.length)applyDesignCut();else applyOpenings();};
}

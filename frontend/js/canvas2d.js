// Open Jig Studio — plate library, 2D canvas rendering, pointer interaction, selection panel, layers.
import { bindGroupField, groupFieldHTML, mirrorTurns, pickAs, pickedName, platesOf, tapPick } from './groups.js';
import { settleMotions } from './motion-panel.js';
import { coilDrag, coilPane2D, coilPanelHTML, coilTitle, coilUnder, copyCoilsTo, dragCoilTo, dropCoil, shiftCoil } from './coils.js';
import { brakeHover, brakePress, copyBrakesTo, dragBrakeTo, drawBrakes, renderBrakes2D, settleBrakes } from './brakes.js';
import { coilReach, drawMotions, motionHover, motionPress, renderMotion2D } from './motion2d.js';
import { drawScrews, settleScrews } from './screws3d.js';
import { keepSprings } from './spring-dialog.js';
import { CV } from './app.js';
import { alignButtonHTML, alignOpen, alignPress, bindAlignButton, drawAlignPreview, renderAlignPanel } from './align-panel.js';
import { queueDraft } from './draft.js';
import { closePanels, showTab } from './layout.js';
import { currentPage, pageDone } from './pages.js';
import { renderToolBar } from './tool-bar.js';
import { chassisAnchors, chassisHoleSnap, chassisShown, drawChassisBase, drawChassisMarks, renderChassisUI } from './chassis.js';
import { PLATES } from './data/plates.js';
import { renderProjectMeta } from './exporters.js';
import { bindSwatches, colorFieldHTML, darkShade, plateFill } from './plate-colors.js';
import { drawPlateItems, itemAt, pasteClick, pasteReady, pasteTargetAt, plateAlpha, plateLabelHidden, renderCopyBar, setItemHover, setPasteOver, syncPick, togglePick } from './plate-items.js';
import { auxDisplayPts, buildHoleLine, drawAuxLines, drawPenDraft, drawToolPreview, deleteAuxLine, ensureAuxTarget, ensureRefLine, hitAuxPoint, hitAuxRemoveLabel, nearestHole, penActive, penDrag, penHover, penPress, penRelease, shiftAuxPts, snapGuide, renderAuxUI, renderDesignFoot, renderToolHint, segPlane, selAux, deleteHoleTarget, holeDeleteTarget, setDatum, snapRefPoint, syncDatumUI, syncParamsFromRef } from './guide-lines.js';
import { renderSetUI } from './jig-set.js';
import { BOX_HIGH } from './fit-check.js';
import { forgetFit, settleRoller, sizeNow } from './roller-fit.js';
import { drawFitTools, finishMeasure, hitRoller, nearestHoleAny, placeRoller, renderMeasureUI, renderRollerUI, snapMeasurePoint } from './fit-tools.js';
import { isPocket } from './jig-pocket.js';
import { bindLevelField, bindObjectField, drawOrder, insertPlate, levelFieldHTML, objectBounds, objectFieldHTML, objectName, plateLabel, removePlates, renderLayers, renderObjectPanel, shiftPlates, syncLevelField, syncObjectInputs } from './objects.js';
import { drawChassisHolePicks, drawCutoutsMarks, drawSpringSlots, markAt, pickOpening, renderCutoutUI, renderMarkUI, renderOpenings, renderSpringUI, springSlotPolys, unlinkDrill } from './slots.js';
import { $, $$, S, bboxOf, category, centroid, clamp, escapeHTML, fmt, invXform, makeInstance, pointInPoly, pushHistory, sel, selCoil, selectCoil, syncUndoBtns, toast, worldOutline, xform, groupLabelKey, FRAME_W, FRAME_H, clearPendingDesign, fixSelection, fixListSelections, foldHTML, noteHTML, fmtDeg, normDeg, signedDeg, isPicked, objectPlates, selObj, selectObject, selectPlate, restore, COMPACT, NARROW, PANEL_BESIDE, PLATE_THICKS, grpOf, pickedPlates, selGroup } from './state.js';
import { t } from './i18n.js';
import { cutHoles } from './geometry.js';
import { sync3D } from './view3d.js';
import { setHandle } from './curves.js';
/* ---------- library ---------- */
export function thumbSVG(p){
  const b=bboxOf(p.outline),pad=3;
  const d='M'+p.outline.map(pt=>fmt(pt[0],2)+' '+fmt(-pt[1],2)).join('L')+'Z';
  const slotD=(p.slots||[]).map(s=>'M'+s.map(pt=>fmt(pt[0],2)+' '+fmt(-pt[1],2)).join('L')+'Z').join(' ');
  const holes=(p.holes||[]).map(h=>'<circle cx="'+fmt(h[0],2)+'" cy="'+fmt(-h[1],2)+'" r="'+fmt(Math.max(h[2],0.9),2)+'" style="fill:var(--plate-hole)"/>').join('');
  return '<svg viewBox="'+fmt(b.x0-pad,1)+' '+fmt(-b.y1-pad,1)+' '+fmt(b.w+pad*2,1)+' '+fmt(b.h+pad*2,1)+'" preserveAspectRatio="xMidYMid meet" aria-hidden="true">'
    +'<path d="'+d+' '+slotD+'" fill-rule="evenodd" style="fill:var(--plate-fill);stroke:var(--plate-stroke)" stroke-width="0.7"/>'+holes+'</svg>';
}
export function renderLibrary(){
  const q=$('#libSearch').value.trim().toLowerCase(), f=$('#libFilter').value;
  const list=PLATES.filter(p=>{
    if(q && !String(p.id).toLowerCase().includes(q.replace('#','')))return false;
    if(f==='wide'&&p.w<90)return false;
    if(f==='mid'&&(p.w<50||p.w>=90))return false;
    if(f==='small'&&p.w>=50)return false;
    return true;
  });
  // Narrow screens: a card is one button that picks the plate for ＋ 加入 of the plate row.
  const narrow=NARROW.matches,picked=libPickId();
  $('#plateGrid').innerHTML=list.length?list.map(p=>{
    const id=escapeHTML(p.id),body=thumbSVG(p)
      +'<span class="pid">#'+id+'<span class="cat">'+escapeHTML(t(category(p)))+'</span></span>' // spans: a button holds no div; the card is a flex column
      +'<span class="dim">'+fmt(p.w,1)+' × '+fmt(p.h,1)+' mm</span>';
    const holes='<span class="dim">'+(p.holes?p.holes.length:0)+' '+t('canvas.008')+'</span>';
    return narrow
      ?'<button class="plate-card pick" data-pick="'+id+'" aria-pressed="'+(p.id===picked)+'">'+body+'<span class="card-foot">'+holes+'</span></button>'
      :'<div class="plate-card">'+body+'<div class="card-foot">'+holes
        +'<button class="add" data-add="'+id+'" aria-label="'+t('canvas.009')+' '+t('canvas.007')+id+'">'+t('canvas.009')+'</button></div></div>';
  }).join('')
    :'<div class="lib-empty">'+t('canvas.010')+'</div>';
  $$('#plateGrid [data-add]').forEach(b=>b.onclick=()=>addPlate(b.dataset.add));
  $$('#plateGrid [data-pick]').forEach(b=>b.onclick=()=>pickPlate(b.dataset.pick));
  renderPickRow();
}
// A card of the page or the drop-down: picks the plate, closes, and hands the focus back to the plate row.
function pickPlate(id){S.libPick=id;renderLibrary();if(!pageDone('plates')){closePanels();$('#pickBtn').focus();}}
export function addPlate(id){
  pushHistory();
  const n=S.instances.length;
  // above everything else, so that it is not hidden on the canvas
  const z=n?Math.max(n*2,objectBounds(S.instances).z1):0;
  const inst=makeInstance(id,{x:0,y:clamp(40-n*14,-60,60),z});
  S.instances.push(inst);selectPlate(inst.uid);refresh();
  toast(t('canvas.011')+id+t('canvas.012'));
  if(NARROW.matches&&!PANEL_BESIDE.matches)closePanels(); // it takes the room the new plate needs
}

// The plate that ＋ 加入 of the plate row adds: the one picked in the drop-down, else the first plate.
export function libPickId(){return PLATES.some(p=>p.id===S.libPick)?S.libPick:PLATES[0].id;}
// The plate row of narrow screens: thumbnail, number, kind and size of that plate.
export function renderPickRow(){
  const p=PLATES.find(q=>q.id===libPickId()),name=t('canvas.007')+p.id;
  $('#pickBtn').innerHTML=thumbSVG(p)+'<span class="pk-text"><b>#'+escapeHTML(p.id)+'</b><span class="pk-cat">'+escapeHTML(t(category(p)))+'</span>'
    +'<span class="pk-dim">'+fmt(p.w,1)+' × '+fmt(p.h,1)+' mm</span></span><span class="pk-chev" aria-hidden="true"></span>';
  $('#pickBtn').setAttribute('aria-label',t('ui.pickPlate')+t('punct.colon')+name);
  $('#pickAdd').setAttribute('aria-label',t('canvas.009')+' '+name);
}
// One switch, two buttons: the canvas settings of wide screens and the size row of narrow ones.
export function setSnap(on){
  S.snapOn=on;
  $('#snapToggle').classList.toggle('on',on);
  $('#snapChip').classList.toggle('on',on);$('#snapChip').setAttribute('aria-pressed',String(on));
}

/* ---------- 2D canvas ---------- */
export const canvas=$('#board'),ctx=canvas.getContext('2d');
/* Rounded label pill with white text, centred on (x,y) in screen px. opts: font, pad (horizontal
   padding in total), h (height), clamp (keep the pill on the canvas). Leaves ctx state as it was. */
export function drawPill(text,x,y,fill,opts={}){
  const h=opts.h||20,pad=opts.pad??16;
  ctx.save();
  ctx.font=opts.font||'700 11.5px "IBM Plex Mono",monospace';ctx.textAlign='center';
  const w=ctx.measureText(text).width+pad;
  if(opts.clamp){
    x=clamp(x,w/2+4,Math.max(w/2+4,canvas.clientWidth-w/2-4));
    y=clamp(y,h/2+4,Math.max(h/2+4,canvas.clientHeight-h/2-4));
  }
  ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x-w/2,y-h/2,w,h,h/2);ctx.fill();
  ctx.fillStyle='#fff';ctx.fillText(text,x,y+4);
  ctx.restore();
  return{x,y,w,h};
}

/* The label of a guide line or an opening: its short name and what it is. On a compact screen the whole
   label would cover a good part of the plate, and the panel says the same. Only the name stays there;
   while the item is dragged its live reading shows instead, clear of the plate and of the finger. */
export function drawItemPill(inst,kind,id,label,x,y,fill){
  if(!COMPACT.matches){drawPill(label.name+' '+label.text,x,y,fill,{clamp:true});return;}
  const mark=label.bad?' ⚠':'',d=S.drag;
  if(d&&d.moved&&d.id===id&&d.type.split('-')[0]===kind)drawLivePill(inst,label.name+' '+label.live+mark,x,fill);
  else drawPill(label.name+mark,x,y,fill,{clamp:true,pad:10,h:17,font:'700 10.5px "IBM Plex Mono",monospace'});
}
export function drawLivePill(inst,text,x,fill){
  const bb=bboxOf(worldOutline(inst)),top=W2S([0,bb.y1])[1],bottom=W2S([0,bb.y0])[1];
  const above=top>=40||bottom+36>canvas.clientHeight;
  drawPill(text,x,above?top-24:bottom+24,fill,{clamp:true,pad:18,h:26,font:'700 13px "IBM Plex Mono",monospace'});
}

export const weave=document.createElement('canvas');weave.width=weave.height=10;
(function(){const g=weave.getContext('2d');g.fillStyle='#141518';g.fillRect(0,0,10,10);
  g.fillStyle='#26282e';g.fillRect(0,0,5,5);g.fillRect(5,5,5,5);
  g.fillStyle='rgba(255,255,255,.10)';g.fillRect(0,0,5,2);g.fillRect(5,5,5,2);
  g.fillStyle='rgba(0,0,0,.35)';g.fillRect(0,3,5,2);g.fillRect(5,8,5,2);})();

let boardW=0,boardH=0; // size at the last resize
export function resizeCanvas(){
  const r=$('#canvasWrap').getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.max(1,r.width*dpr);canvas.height=Math.max(1,r.height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(!S.view.ox&&!S.view.oy){S.view.ox=r.width/2;S.view.oy=r.height/2;fitView(false);}
  else if(boardW){S.view.ox+=(r.width-boardW)/2;S.view.oy+=(r.height-boardH)/2;} // what was in the middle stays there
  boardW=r.width;boardH=r.height;
  draw();
}
export function fitView(redraw=true){
  const r=$('#canvasWrap').getBoundingClientRect();
  S.view.scale=clamp(Math.min(r.width/150,r.height/205),0.8,8);
  S.view.ox=r.width/2;S.view.oy=r.height/2;
  if(redraw)draw();
}
export const W2S=pt=>[S.view.ox+pt[0]*S.view.scale, S.view.oy-pt[1]*S.view.scale];
export const S2W=(x,y)=>[(x-S.view.ox)/S.view.scale,(S.view.oy-y)/S.view.scale];

export const CARBON_TINT=0.62; // how strongly a colour covers the weave of an uncut plate
export function platePath(inst){
  const path=new Path2D();
  const pts=worldOutline(inst).map(W2S);
  path.moveTo(pts[0][0],pts[0][1]);pts.slice(1).forEach(p=>path.lineTo(p[0],p[1]));path.closePath();
  inst.slots.forEach(s=>{
    const c=centroid(s); if(!pointInPoly(c[0],c[1],inst.outline))return;
    const sp=s.map(p=>W2S(xform(inst,p)));
    path.moveTo(sp[0][0],sp[0][1]);sp.slice(1).forEach(p=>path.lineTo(p[0],p[1]));path.closePath();
  });
  cutHoles(inst.holes,inst.slots).forEach(h=>{
    if(!pointInPoly(h[0],h[1],inst.outline))return;
    const c=W2S(xform(inst,[h[0],h[1]]));
    path.moveTo(c[0]+h[2]*S.view.scale,c[1]);
    path.arc(c[0],c[1],Math.max(h[2]*S.view.scale,0.8),0,Math.PI*2);
  });
  return path;
}
export function outlineScreenPath(obj){
  const path=new Path2D();
  const pts=worldOutline(obj).map(W2S);
  path.moveTo(pts[0][0],pts[0][1]);pts.slice(1).forEach(p=>path.lineTo(p[0],p[1]));path.closePath();
  return path;
}
// Dashed selection box around world bounds bb, gap px outside them; returns its screen corners.
function drawSelBox(bb,gap=4){
  const tl=W2S([bb.x0,bb.y1]),br=W2S([bb.x1,bb.y0]);
  ctx.strokeStyle=CV.selBox;ctx.setLineDash([5,4]);ctx.lineWidth=1.2;
  ctx.strokeRect(tl[0]-gap,tl[1]-gap,br[0]-tl[0]+gap*2,br[1]-tl[1]+gap*2);ctx.setLineDash([]);
  return{x0:tl[0]-gap,y0:tl[1]-gap,x1:br[0]+gap,y1:br[1]+gap};
}
export function draw(){
  const r=$('#canvasWrap').getBoundingClientRect();
  ctx.clearRect(0,0,r.width,r.height);
  ctx.fillStyle=CV.mat;ctx.fillRect(0,0,r.width,r.height);
  // grid
  const[x0,y1]=S2W(0,0),[x1,y0]=S2W(r.width,r.height);
  for(let gx=Math.floor(x0/5)*5;gx<=x1;gx+=5){
    const sx=W2S([gx,0])[0],major=gx%10===0;
    ctx.strokeStyle=major?CV.gridMajor:CV.gridMinor;
    ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(sx,0);ctx.lineTo(sx,r.height);ctx.stroke();
  }
  for(let gy=Math.floor(y0/5)*5;gy<=y1;gy+=5){
    const sy=W2S([0,gy])[1],major=gy%10===0;
    ctx.strokeStyle=major?CV.gridMajor:CV.gridMinor;
    ctx.beginPath();ctx.moveTo(0,sy);ctx.lineTo(r.width,sy);ctx.stroke();
  }
  // axes
  ctx.strokeStyle=CV.axis;ctx.setLineDash([8,4,2,4]);
  let a=W2S([x0,0]),b=W2S([x1,0]);ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  a=W2S([0,y0]);b=W2S([0,y1]);ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  ctx.setLineDash([]);
  // regulation frame
  if(S.frameOn){
    const tl=W2S([-FRAME_W/2,FRAME_H/2]),br=W2S([FRAME_W/2,-FRAME_H/2]);
    ctx.strokeStyle=CV.remove;ctx.lineWidth=1.4;ctx.setLineDash([6,5]);
    ctx.strokeRect(tl[0],tl[1],br[0]-tl[0],br[1]-tl[1]);ctx.setLineDash([]);
    ctx.fillStyle=CV.remove;ctx.font='600 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
    ctx.fillText(FRAME_W+' mm',(tl[0]+br[0])/2,tl[1]-8);
    ctx.save();ctx.translate(br[0]+14,(tl[1]+br[1])/2);ctx.rotate(Math.PI/2);ctx.fillText(FRAME_H+' mm',0,0);ctx.restore();
    ctx.fillStyle=CV.front;ctx.font='900 12px "Noto Sans TC",sans-serif';
    ctx.fillText(t('canvas.001'),(tl[0]+br[0])/2,tl[1]-24);
    ctx.fillStyle=CV.rear;ctx.fillText(t('canvas.002'),(tl[0]+br[0])/2,br[1]+20);
  }
  drawChassisBase();
  if(!S.weavePattern)S.weavePattern=ctx.createPattern(weave,'repeat');
  // plates, lowest first
  drawOrder().forEach(inst=>{
    if(!inst.visible)return;
    const path=platePath(inst),picked=isPicked(inst)&&!coilPane2D(),fill=plateFill(inst);
    ctx.save();ctx.globalAlpha=plateAlpha(inst);
    ctx.save();
    ctx.shadowColor='rgba(0,0,0,.25)';ctx.shadowBlur=picked?10:5;ctx.shadowOffsetY=2;
    ctx.fillStyle=inst.isJig?fill||CV.jigFill:S.weavePattern;ctx.fill(path,'evenodd');
    ctx.restore();
    if(fill&&!inst.isJig){ctx.save();ctx.globalAlpha*=CARBON_TINT;ctx.fillStyle=fill;ctx.fill(path,'evenodd');ctx.restore();} // the weave shows through
    ctx.strokeStyle=picked?CV.sel:fill?darkShade(fill):inst.isJig?CV.jigStroke:CV.plateStroke;
    ctx.lineWidth=picked?2.4:1.2;ctx.stroke(path);
    // hole rims
    ctx.strokeStyle=CV.holeRim;ctx.lineWidth=1;
    const cut=cutHoles(inst.holes,inst.slots);
    inst.holes.forEach(h=>{
      if(!pointInPoly(h[0],h[1],inst.outline))return;
      const c=W2S(xform(inst,[h[0],h[1]]));
      ctx.setLineDash(cut.includes(h)?[]:[2,2]); // dashed: merged into a slot, kept as a datum
      ctx.beginPath();ctx.arc(c[0],c[1],Math.max(h[2]*S.view.scale,0.8),0,Math.PI*2);ctx.stroke();
    });
    ctx.setLineDash([]);
    // curves (reference lines only)
    ctx.strokeStyle=CV.curve;ctx.setLineDash([4,3]);
    (inst.curves||[]).forEach(cv=>{
      const pts=(Array.isArray(cv[0])?cv:[cv]).map(p=>W2S(xform(inst,p)));
      if(pts.length<2)return;
      ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);pts.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.stroke();
    });
    ctx.setLineDash([]);
    if(isPocket(inst)){ // the face at the chassis and, where it is cut through, the back
      const{layers}=inst.pocket;ctx.setLineDash([5,3]);ctx.strokeStyle=CV.jigStroke;
      [layers[0],layers.at(-1)].slice(layers.length<2?1:0).forEach(l=>l.loops.forEach(o=>{ctx.beginPath();o.forEach((q,i)=>{const s=W2S(xform(inst,q));if(i)ctx.lineTo(s[0],s[1]);else ctx.moveTo(s[0],s[1]);});ctx.closePath();ctx.stroke();}));
      ctx.setLineDash([]);
    }
    if(!plateLabelHidden(inst)&&!(coilPane2D()&&inst.uid===S.selectedUid)&&!(NARROW.matches&&S.tool==='cut'&&inst.uid===S.selectedUid)){
      const c=W2S([inst.x,inst.y]);
      const label=COMPACT.matches?'#'+inst.srcId:inst.isJig?t('canvas.003'):'#'+inst.srcId+' · '+inst.thick+'mm';
      drawPill(label,c[0],c[1],inst.isJig?CV.keepPill:(picked?CV.pillAccent:CV.labelBg),
        {font:'700 11px "IBM Plex Mono",monospace',pad:12});
    }
    ctx.restore();
    if(inst.uid===S.selectedUid)drawSelBox(bboxOf(worldOutline(inst)));
  });
  const shown=selObj()||selGroup()?pickedPlates().filter(i=>i.visible):[];
  if(shown.length){
    const box=drawSelBox(objectBounds(shown),8);
    drawPill(pickedName(),(box.x0+box.x1)/2,box.y0-14,CV.pillAccent,{clamp:true});
  }
  drawChassisMarks();
  drawAlignPreview();
  drawToolPreview();
  if(S.tool!=='cut')drawAuxLines(false);
  drawPenDraft();
  drawSpringSlots();
  drawCutoutsMarks();
  drawChassisHolePicks();
  drawPlateItems();
  drawBrakes();drawMotions();drawScrews();
  drawFitTools();
  if(S.snapPoint){
    const c=W2S(S.snapPoint);
    ctx.fillStyle=CV.keep;ctx.beginPath();ctx.arc(c[0],c[1],6,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
  }
  $('#zoomPct').textContent=Math.round(S.view.scale/3.2*100)+'%';
  updateSizeCheck();
  $('#emptyHint').classList.toggle('show',S.instances.length===0&&!chassisShown());
}
// Checks the selected object on its own, or else everything visible.
export function updateSizeCheck(){
  const obj=selObj()||selGroup(),vis=(obj?pickedPlates():S.instances).filter(i=>i.visible);
  const size=!obj||vis.length?sizeNow(obj?vis:null):null,{w,l,h}=size||{w:0,l:0,h:0};
  const over=[[w,FRAME_W],[l,FRAME_H],[h,BOX_HIGH]].some(([a,b])=>a>b+0.005);
  const row=(label,size,max)=>{
    const bad=size>max+0.005;
    return '<div class="sc-row'+(bad?' over':'')+'"><span class="sc-k">'+label+'</span><span class="sc-v">'+fmt(size)+' <small>/ '+max+' mm</small></span>'
      +'<span class="sc-left">'+(bad?t('canvas.018')+fmt(size-max):t('canvas.019')+fmt(max-size))+'</span>'
      +'<div class="bar"><i style="width:'+clamp(size/max*100,0,100)+'%"></i></div></div>';
  };
  const box=$('#sizeCheck');
  box.classList.toggle('over',over);box.classList.toggle('none',!size);
  box.innerHTML='<div class="sc-line">'+fmt(w,1)+' × '+fmt(l,1)+' × '+fmt(h,1)+(over?' mm ⚠ '+t('canvas.015'):' mm ✓')+'</div>' // all that a compact screen shows
    +'<div class="sc-head"><span class="sc-title">'+t('canvas.014')+(obj?t('punct.colon')+escapeHTML(pickedName()):'')+'</span><span class="pill '+(over?'over':'ok')+'">'+(over?t('canvas.015'):t('canvas.016'))+'</span></div>'
    +row(t('canvas.017'),w,FRAME_W)+row(t('canvas.020'),l,FRAME_H)+row(t('canvas.high'),h,BOX_HIGH)+(size&&!obj&&!size.grounded?'<p class="sc-note">'+t('fit.fromLowest')+'</p>':'');
  // the size row of narrow screens: dashes and no badge while nothing is shown, so that it keeps its height
  const shown=!!size,val=(label,value,max,unit)=>'<span class="sr-v'+(shown&&value>max+0.005?' over':'')+'">'+label
    +'<b>'+(shown?fmt(value,1):'—')+'</b><small>/ '+max+unit+'</small></span>';
  // the unit is the first to go when the row is short (css: .sr-u)
  $('#sizeVals').innerHTML=val(t('ui.sizeW'),w,FRAME_W,'')+val(t('ui.sizeL'),l,FRAME_H,'')+val(t('ui.sizeH'),h,BOX_HIGH,'<span class="sr-u"> mm</span>')
    +(shown?'<span class="pill '+(over?'over':'ok')+'">'+(over?t('canvas.015'):t('canvas.016'))+'</span>':'');
}

/* ---------- pointer interaction ---------- */
export const pointers=new Map();
export function canvasPos(e){const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];}
// The topmost visible plate at a world point; accept narrows the search.
export function hitTest(wx,wy,accept=()=>true){
  for(const inst of drawOrder().reverse()){
    if(!inst.visible||!accept(inst))continue;
    const lp=invXform(inst,[wx,wy]);
    if(pointInPoly(lp[0],lp[1],inst.outline))return inst;
  }
  return null;
}
// Where the hint above the plate ends; 0 when it is not shown.
// The top of the zoom bar likewise; the whole height when that is not shown.
const zoomTop=wrap=>{const r=$('.zoombar').getBoundingClientRect();return r.height?r.top-wrap.top:wrap.height;};
const hintBottom=wrap=>{const r=$('#toolHint').getBoundingClientRect();return r.height?r.bottom-wrap.top:0;};
// Pan so that the selection is not cut off or covered by the hint above and the zoom bar below.
// Leaves the view alone when it already is.
export function revealSelection(){
  resizeCanvas(); // the panel may just have opened
  const plates=pickedPlates();if(!plates.length)return;
  const bb=bboxOf(plates.flatMap(worldOutline)),a=W2S([bb.x0,bb.y1]),b=W2S([bb.x1,bb.y0]);
  const wrap=$('#canvasWrap').getBoundingClientRect();
  const top=hintBottom(wrap)+10,bottom=zoomTop(wrap)-10;
  const shift=(from,to,lo,hi)=>from>=lo&&to<=hi?0:(lo+hi-from-to)/2;
  S.view.ox+=shift(a[0],b[0],8,wrap.width-8);S.view.oy+=shift(a[1],b[1],top,bottom);
  draw();
}
// Zoom in on the plate to be designed, on screens where the whole board would leave it small.
// leaveSelection() puts the former zoom back, unless the user has zoomed since.
let fitted=null; // {scale, back}
function zoomAtCentre(scale){
  const wrap=$('#canvasWrap').getBoundingClientRect(),c=S2W(wrap.width/2,wrap.height/2);
  S.view.scale=scale;S.view.ox=wrap.width/2-c[0]*scale;S.view.oy=wrap.height/2+c[1]*scale;
}
export function fitSelection(){
  const inst=sel(),plates=inst?[inst]:currentPage()==='detail'?pickedPlates():[];if(!plates.length)return;
  resizeCanvas(); // the panel may just have opened
  const bb=bboxOf(plates.flatMap(worldOutline)),wrap=$('#canvasWrap').getBoundingClientRect(),margin=20,back=fitted&&S.view.scale===fitted.scale?fitted.back:S.view.scale;
  const scale=clamp(Math.min((wrap.width-margin*2)/bb.w,(wrap.height-margin*2)/bb.h),0.8,8);
  zoomAtCentre(scale);fitted={scale,back};
  // between the hint and the zoom bar when there is room, or else over the whole height
  const top=hintBottom(wrap)+8,bottom=zoomTop(wrap)-8;
  const middle=bb.h*scale<=bottom-top?(top+bottom)/2:wrap.height/2;
  S.view.ox=wrap.width/2-(bb.x0+bb.x1)/2*scale;S.view.oy=middle+(bb.y0+bb.y1)/2*scale;
  draw();
}
// After the canvas changed its size: a plate that was fitted is fitted again.
export function refitSelection(){if(fitted&&S.view.scale===fitted.scale)fitSelection();else revealSelection();}
export function leaveSelection(){
  if(fitted&&S.view.scale===fitted.scale)zoomAtCentre(fitted.back);
  fitted=null;
}
// The canvas became the preview of the settings page: what is being set fills it. Returns the way back: the
// former view, unless the user has zoomed the preview or the screen was turned meanwhile.
export function previewView(){
  const view={...S.view},was=fitted,size=[boardW,boardH];
  resizeCanvas();
  if(['move','cut','motion'].includes(S.tool)&&pickedPlates().length)fitSelection();else fitView();
  const{scale}=S.view;
  return()=>{
    resizeCanvas();
    if(S.view.scale!==scale||size[0]!==boardW||size[1]!==boardH){refitSelection();return;}
    Object.assign(S.view,view);fitted=was;draw();
  };
}
/* Presses. A drag remembers where it began (pressX, pressY) and stays a press until the pointer has
   moved by more than slop: a finger is never still. What a plain click does, such as adding a
   measuring point, waits for the release (type 'tap'), because a press can still become a pan or the
   first finger of a pinch. */
const TOUCH_SLOP=8,TAP_SLOP=4; // px
const PINCH_UNDO=24; // px; a drag that got no further is taken back when a second finger lands
export function pressTap(x,y,act){S.drag={type:'tap',act,startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};}
function dropDrag(){
  const d=S.drag;S.drag=null;S.snapPoint=null;S.holeDelHover=null;
  if(!d)return;
  const near=Math.hypot(d.lastX-d.pressX,d.lastY-d.pressY)<=PINCH_UNDO;
  if(d.prev){ // the reference line has no undo of its own
    if(near){S.refLine=d.prev;S.removeSign=d.prevSign;S.datumHole=d.prevDatum;}
    syncParamsFromRef();
  }
  if(d.histPushed){if(near)restore(S.undoStack.pop());else refresh();}
}
// While a finger moves on the canvas, what floats over it makes way (see .moving in app.css).
function setMoving(on){$('#canvasWrap').classList.toggle('moving',on);}
function onCanvasPointerDown(e){
  canvas.setPointerCapture(e.pointerId);
  const[x,y]=canvasPos(e);pointers.set(e.pointerId,[x,y]);
  if(pointers.size>1){
    dropDrag();
    const pts=Array.from(pointers.values());
    S.pinch=pointers.size>2?null:{d:Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]),scale:S.view.scale,
      cx:(pts[0][0]+pts[1][0])/2,cy:(pts[0][1]+pts[1][1])/2,ox:S.view.ox,oy:S.view.oy};
    draw();return;
  }
  pressCanvas(x,y);
  if(S.drag)Object.assign(S.drag,{pressX:x,pressY:y,lastX:x,lastY:y,slop:e.pointerType==='touch'?TOUCH_SLOP:S.drag.item||S.drag.type==='tap'?TAP_SLOP:0});
}
function pressCanvas(x,y){
  if(penActive()){penPress(x,y);return;}
  const[wx,wy]=S2W(x,y);
  if(S.paste){ // a click copies onto the plate, a drag pans the board
    const target=pasteTargetAt(wx,wy);
    S.drag={type:'paste',uid:target?target.uid:null,startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy,moved:false};return;
  }
  if(alignPress(x,y,wx,wy))return; // choosing holes to line the plate up with the chassis
  if(motionPress(x,y,wx,wy)||brakePress(x,y,wx,wy))return;
  if(S.tool==='roller'){
    const hitR=hitRoller(x,y);
    if(hitR){
      S.selectedRollerId=hitR.id;
      S.drag={type:'roller',id:hitR.id,cur:null,moved:false,startX:x,startY:y};
      refresh();return;
    }
    const holeHit=nearestHoleAny([wx,wy],26);
    if(holeHit){pressTap(x,y,()=>placeRoller(holeHit));return;}
    if(S.selectedRollerId!==null){S.selectedRollerId=null;refresh();}
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
    return;
  }
  if(S.tool==='ruler'){
    const sn=snapMeasurePoint([wx,wy]);
    pressTap(x,y,()=>{
      S.measureDraft.push(sn.pt);
      S.measureHover=null;
      if(S.measureDraft.length>=3)finishMeasure();
      else refresh();
    });
    return;
  }
  if(S.holeDeleting&&sel()){
    const tg=holeDeleteTarget(sel(),wx,wy);
    if(tg){S.holeDelHover=tg;pressTap(x,y,()=>deleteHoleTarget(sel(),tg));draw();return;}
    const hit=hitTest(wx,wy);if(hit&&hit===sel())return; // a miss on the plate does nothing
    if(hit){selectPlate(hit.uid);refresh();}
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
    return;
  }
  if(S.tool==='cut'&&S.cutMode==='design'&&sel()){
    const inst=sel();
    const rmLine=hitAuxRemoveLabel(x,y);
    if(rmLine){pressTap(x,y,()=>deleteAuxLine(rmLine.id));return;}
    if(S.cutoutPicking&&S.auxForUid===inst.uid){
      const holeHit=nearestHole(inst,[wx,wy],22);
      let lp=holeHit?holeHit.local.slice():invXform(inst,[wx,wy]);
      if(!holeHit&&S.snapOn)lp=[Math.round(lp[0]*2)/2,Math.round(lp[1]*2)/2];
      pressTap(x,y,()=>{S.cutoutDraft.push([Math.round(lp[0]*100)/100,Math.round(lp[1]*100)/100]);renderCutoutUI();});
      return;
    }
    if(S.auxForUid===inst.uid&&S.marks.length){
      const hitM=markAt(inst,x,y);
      if(hitM){
        const{mark:m,mirrorSide}=hitM;
        pickOpening('mark',m.id);
        S.drag={type:'mark',id:m.id,mirrorSide,start:invXform(inst,[wx,wy]),origX:m.x,origY:m.y,histPushed:false,moved:false};
        showTab('#tabOpenings');renderOpenings();draw();return;
      }
    }
    if(S.auxForUid===inst.uid&&S.cutouts.length){
      const lpC=invXform(inst,[wx,wy]);
      for(const cut of S.cutouts){
        if(pointInPoly(lpC[0],lpC[1],cut.pts)){
          pickOpening('cutout',cut.id);
          S.drag={type:'cutout',id:cut.id,start:lpC,origPts:JSON.parse(JSON.stringify(cut.pts)),histPushed:false,moved:false};
          showTab('#tabOpenings');renderOpenings();draw();return;
        }
      }
    }
    if(S.auxForUid===inst.uid&&S.springSlots.length){
      const lp0=invXform(inst,[wx,wy]);
      for(const slot of S.springSlots){
        const polys=springSlotPolys(slot);
        for(let side=0;side<polys.length;side++){
          if(pointInPoly(lp0[0],lp0[1],polys[side])){
            pickOpening('spring',slot.id);
            S.drag={type:'spring',id:slot.id,mirrorSide:side===1,start:lp0,
              origCx:slot.cx,origCy:slot.cy,histPushed:false,moved:false};
            showTab('#tabOpenings');renderOpenings();draw();return;
          }
        }
      }
    }
    if(S.auxForUid===inst.uid&&S.auxLines.length){
      const hitP=hitAuxPoint(x,y);
      if(hitP){
        S.selectedAuxId=hitP.line.id;S.auxNode={id:hitP.line.id,idx:hitP.idx};
        S.drag={type:hitP.handle?'aux-handle':'aux-end',id:hitP.line.id,ptIdx:hitP.idx,handle:hitP.handle,histPushed:false,moved:false};
        showTab('#tabLines');renderAuxUI();draw();return;
      }
      for(const line of S.auxLines){
        const pts=auxDisplayPts(line);
        for(let pi=0;pi<pts.length-1;pi++){
          const aS=W2S(xform(inst,pts[pi])),bS=W2S(xform(inst,pts[pi+1]));
          if(distToSeg(x,y,aS,bS)<=16){
            S.selectedAuxId=line.id;
            if(line.kind==='loop'){ // follows the chassis outline: picked, not moved
              S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
              showTab('#tabLines');renderAuxUI();draw();return;
            }
            S.drag={type:'aux-line',id:line.id,start:invXform(inst,[wx,wy]),
              origPts:JSON.parse(JSON.stringify(line.pts)),histPushed:false,moved:false};
            showTab('#tabLines');renderAuxUI();draw();return;
          }
        }
      }
    }
    const hitD=hitTest(wx,wy);
    if(hitD&&hitD.uid===S.selectedUid){
      const sn=snapGuide(inst,[wx,wy]);
      S.drag={type:'aux-new',start:sn.pt,cur:sn.pt.slice(),
        startDatum:sn.datum,curDatum:null};
      draw();return;
    }
    if(hitD){selectPlate(hitD.uid);refresh();}
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
    return;
  }
  if(S.tool==='cut'&&sel()){
    ensureRefLine();
    const aS=W2S(S.refLine.a),bS=W2S(S.refLine.b);
    const dA=Math.hypot(x-aS[0],y-aS[1]),dB=Math.hypot(x-bS[0],y-bS[1]);
    const before={prev:{a:S.refLine.a.slice(),b:S.refLine.b.slice()},prevSign:S.removeSign,prevDatum:S.datumHole};
    if(Math.min(dA,dB)<=24){S.drag={type:'ref-end',which:dA<=dB?'a':'b',...before};return;}
    if(distToSeg(x,y,aS,bS)<=16){S.drag={type:'ref-line',start:[wx,wy],origA:S.refLine.a.slice(),origB:S.refLine.b.slice(),...before};return;}
    const hit0=hitTest(wx,wy);
    const snapped=snapRefPoint([wx,wy]);
    S.drag={type:'ref-new',start:[wx,wy],hitUid:hit0?hit0.uid:null,...before};
    S.refLine={a:snapped.pt,b:snapped.pt};
    if(snapped.hole)setDatum(snapped.hole);
    draw();return;
  }
  // a click on a hole, opening or straight side of the selected plate picks it; a drag still moves the plate
  // a spring likewise: the picked one is dragged, with any other the plate moves
  const coil=S.tool==='move'?coilUnder(x,y,coilReach()):null;
  if(coil&&coil===selCoil()){S.drag={type:'coil',...coilDrag(coil,[wx,wy])};return;}
  const item=coil?'coil:'+coil.id:S.tool==='move'?itemAt(x,y,wx,wy):null;
  let hit=hitTest(wx,wy);if(item&&!coil&&hit!==sel())hit=null; // beside the edge: not the plate below it
  if(hit){
    // Moving works on whole objects; a plate picked on its own (double click, layer list) moves alone.
    const to=S.tool==='move'?tapPick(hit):['plate',hit.uid],now={group:S.selectedGroupId,object:S.selectedObjId,plate:S.selectedUid}[to[0]];
    if(now!==to[1]){pickAs(to);refresh();}
    S.drag={type:'plate',uid:hit.uid,uids:platesOf(to).map(i=>i.uid),
      startX:wx,startY:wy,origX:hit.x,origY:hit.y,moved:false,histPushed:false,item};
  }else{
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy,item};
  }
}
function onCanvasDblClick(e){
  if(S.tool!=='move')return;
  const hit=hitTest(...S2W(...canvasPos(e)));
  if(hit&&((hit.objId??null)!==null||grpOf(hit)!==null)){pickAs(tapPick(hit,true));refresh();}
}
function onCanvasHover(e){
  if(S.drag||pointers.size)return;
  const[hx,hy]=canvasPos(e);
  if(penActive()){canvas.style.cursor='crosshair';canvas.title='';penHover(hx,hy);return;}
  if(S.paste){
    const target=e.pointerType==='touch'?null:pasteTargetAt(...S2W(hx,hy));
    if(e.pointerType!=='touch')setPasteOver(target?target.uid:null);
    canvas.title='';canvas.style.cursor=!target?'':pasteReady()?'copy':'not-allowed';return;
  }
  const over=S.tool==='cut'&&S.cutMode==='design'&&!S.holeDeleting&&!!hitAuxRemoveLabel(hx,hy);
  canvas.style.cursor=over?'pointer':'';
  canvas.title=over?t('canvas.004'):'';
  if(S.tool==='move'){
    const w=S2W(hx,hy),coil=coilUnder(hx,hy),item=e.pointerType==='touch'||coil?null:itemAt(hx,hy,...w);
    setItemHover(item);canvas.style.cursor=coil?coil===selCoil()?'move':'pointer':item?'pointer':hitTest(...w)?'move':'';
  }
  if(S.holeDeleting&&sel()){
    const tg=holeDeleteTarget(sel(),...S2W(hx,hy));
    if(JSON.stringify(tg)!==JSON.stringify(S.holeDelHover)){S.holeDelHover=tg;draw();}
    if(tg)canvas.style.cursor='pointer';
  }
  if(motionHover(hx,hy))draw();
  brakeHover(hx,hy);
  if(S.tool==='roller'){
    const hit=nearestHoleAny(S2W(hx,hy),26);
    const next=hit?{uid:hit.uid,holeIdx:hit.idx,world:hit.world}:null;
    const changed=JSON.stringify(next)!==JSON.stringify(S.rollerHover);
    S.rollerHover=next;
    canvas.style.cursor=hit||hitRoller(hx,hy)?'pointer':'';
    if(changed)draw();
  }else if(S.rollerHover){S.rollerHover=null;draw();}
  if(S.tool==='ruler'&&S.measureDraft.length){
    S.measureHover=snapMeasurePoint(S2W(hx,hy)).pt;
    draw();renderMeasureUI();
  }
}
function onCanvasPointerMove(e){
  if(!pointers.has(e.pointerId))return;
  const[x,y]=canvasPos(e);pointers.set(e.pointerId,[x,y]);
  if(S.pinch&&pointers.size===2){
    const pts=Array.from(pointers.values());
    const d=Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]);
    const cx=(pts[0][0]+pts[1][0])/2,cy=(pts[0][1]+pts[1][1])/2;
    const ns=clamp(S.pinch.scale*d/Math.max(S.pinch.d,1),0.5,14);
    S.view.ox=cx-(S.pinch.cx-S.pinch.ox)*(ns/S.pinch.scale);
    S.view.oy=cy-(S.pinch.cy-S.pinch.oy)*(ns/S.pinch.scale);
    S.view.scale=ns;setMoving(true);draw();return;
  }
  if(!S.drag)return;
  S.drag.lastX=x;S.drag.lastY=y;
  if(S.drag.slop){
    if(Math.hypot(x-S.drag.pressX,y-S.drag.pressY)<=S.drag.slop)return;
    S.drag.slop=0;
    if(S.drag.item){S.drag.item=null;setItemHover(null);}
    if(S.drag.type==='tap'){S.drag.type='pan';S.holeDelHover=null;}
  }
  setMoving(true);
  if(S.drag.type==='paste'){
    if(!S.drag.moved&&Math.hypot(x-S.drag.startX,y-S.drag.startY)<=4)return;
    S.drag.moved=true;S.view.ox=S.drag.origOx+(x-S.drag.startX);S.view.oy=S.drag.origOy+(y-S.drag.startY);draw();return;
  }
  if(S.drag.type==='pen'){if(penActive())penDrag(x,y);return;}
  if(S.drag.type==='brake'){dragBrakeTo(S.drag,S2W(x,y));draw();return;}
  if(S.drag.type==='coil'){dragCoilTo(S.drag,S2W(x,y));draw();return;}
  if(S.drag.type==='roller'){
    if(Math.hypot(x-S.drag.startX,y-S.drag.startY)>4)S.drag.moved=true;
    if(S.drag.moved){S.drag.cur=S2W(x,y);draw();}
    return;
  }
  if(S.drag.type==='mark'||S.drag.type==='cutout'){
    const inst=sel();if(!inst)return;
    const[wx2,wy2]=S2W(x,y);
    const lp=invXform(inst,[wx2,wy2]);
    let dx=lp[0]-S.drag.start[0],dy=lp[1]-S.drag.start[1];
    if(Math.abs(dx)+Math.abs(dy)>0.05&&!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
    if(S.snapOn){dx=Math.round(dx*2)/2;dy=Math.round(dy*2)/2;}
    if(S.drag.type==='mark'){
      const m=S.marks.find(q=>q.id===S.drag.id);if(!m)return;
      const sx=S.drag.mirrorSide?-1:1,rx=lp[0]-S.drag.start[0],ry=lp[1]-S.drag.start[1];
      let mx=S.drag.origX+sx*dx,my=S.drag.origY+dy;
      // a drill item: its base hole (of an array or a mirrored pair) goes onto a chassis hole within reach
      const hit=m.type==='drill'&&S.snapOn?chassisHoleSnap(xform(inst,[S.drag.origX+sx*rx,S.drag.origY+ry]),22):null;
      S.snapPoint=null;
      if(hit){[mx,my]=invXform(inst,hit.pt);S.snapPoint=hit.pt;}
      m.x=Math.round(mx*100)/100;m.y=Math.round(my*100)/100;
      if(S.drag.moved)unlinkDrill(m);
      draw();renderMarkUI();
    }else{
      const cut=S.cutouts.find(q=>q.id===S.drag.id);if(!cut)return;
      cut.pts=S.drag.origPts.map(pt=>[Math.round((pt[0]+dx)*100)/100,Math.round((pt[1]+dy)*100)/100]);
      draw();renderCutoutUI();
    }
    return;
  }
  if(S.drag.type==='spring'){
    const inst=sel();if(!inst)return;
    const slot=S.springSlots.find(q=>q.id===S.drag.id);if(!slot)return;
    const[wx2,wy2]=S2W(x,y);
    const lp=invXform(inst,[wx2,wy2]);
    const dx=lp[0]-S.drag.start[0],dy=lp[1]-S.drag.start[1];
    if(Math.abs(dx)+Math.abs(dy)>0.05&&!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
    let cx=S.drag.origCx+(S.drag.mirrorSide?-dx:dx),cy=S.drag.origCy+dy;
    let ex=S.drag.mirrorSide?-cx:cx;
    const hit=nearestHole(inst,xform(inst,[ex,cy]),20);
    S.snapPoint=null;
    if(hit){ex=hit.local[0];cy=hit.local[1];cx=S.drag.mirrorSide?-ex:ex;slot.datumIdx=hit.idx;S.snapPoint=hit.world;}
    else if(S.snapOn){cx=Math.round(cx*2)/2;cy=Math.round(cy*2)/2;}
    slot.cx=Math.round(cx*100)/100;slot.cy=Math.round(cy*100)/100;
    draw();renderSpringUI();return;
  }
  if(S.drag.type==='aux-end'||S.drag.type==='aux-handle'||S.drag.type==='aux-line'||S.drag.type==='aux-new'){
    const inst=sel();if(!inst)return;
    const[wx2,wy2]=S2W(x,y);
    const snapLocal=()=>snapGuide(inst,[wx2,wy2]); // plate holes, then the chassis, then the grid
    if(S.drag.type==='aux-new'){
      const sn=snapLocal();S.drag.cur=sn.pt;S.drag.curDatum=sn.datum;draw();return;
    }
    const line=S.auxLines.find(l=>l.id===S.drag.id);if(!line)return;
    if(!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
    if(S.drag.type==='aux-end'){
      const sn=snapLocal();
      line.pts[S.drag.ptIdx]=[Math.round(sn.pt[0]*100)/100,Math.round(sn.pt[1]*100)/100];
      if(sn.datum!==null)line.datumIdx=sn.datum;
    }else if(S.drag.type==='aux-handle'){
      let lp=invXform(inst,[wx2,wy2]);
      if(S.snapOn)lp=[Math.round(lp[0]*2)/2,Math.round(lp[1]*2)/2];
      const p=line.pts[S.drag.ptIdx];
      setHandle(line,S.drag.ptIdx,S.drag.handle,[Math.round((lp[0]-p[0])*100)/100,Math.round((lp[1]-p[1])*100)/100]);
    }else{
      const lp=invXform(inst,[wx2,wy2]);
      let dx=lp[0]-S.drag.start[0],dy=lp[1]-S.drag.start[1];
      if(S.snapOn){dx=Math.round(dx*2)/2;dy=Math.round(dy*2)/2;}
      line.pts=shiftAuxPts(S.drag.origPts,Math.round(dx*100)/100,Math.round(dy*100)/100);
    }
    draw();renderAuxUI();renderDesignFoot();return;
  }
  if(S.drag.type==='ref-end'||S.drag.type==='ref-line'||S.drag.type==='ref-new'){
    const[wx2,wy2]=S2W(x,y);
    if(S.drag.type==='ref-end'){
      const sn=snapRefPoint([wx2,wy2]);S.refLine[S.drag.which]=sn.pt;
      if(sn.hole)setDatum(sn.hole);
    }else if(S.drag.type==='ref-line'){
      const dx=wx2-S.drag.start[0],dy=wy2-S.drag.start[1];
      S.refLine={a:[S.drag.origA[0]+dx,S.drag.origA[1]+dy],b:[S.drag.origB[0]+dx,S.drag.origB[1]+dy]};
    }else{
      const sn=snapRefPoint([wx2,wy2]);S.refLine.b=sn.pt;
      if(sn.hole)setDatum(sn.hole);
    }
    syncParamsFromRef();draw();return;
  }
  if(S.drag.type==='pan'){S.view.ox=S.drag.origOx+(x-S.drag.startX);S.view.oy=S.drag.origOy+(y-S.drag.startY);draw();return;}
  const inst=S.instances.find(i=>i.uid===S.drag.uid);if(!inst)return;
  const[wx,wy]=S2W(x,y);
  let nx=S.drag.origX+(wx-S.drag.startX), ny=S.drag.origY+(wy-S.drag.startY);
  if(Math.abs(nx-S.drag.origX)+Math.abs(ny-S.drag.origY)>0.05&&!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
  S.snapPoint=null;
  if(S.snapOn){
    // hole-to-hole snap: holes of the other plates, then the chassis reference
    const best=snapShift(plateHoles([{...inst,x:nx,y:ny}]),
      [...plateHoles(S.instances.filter(o=>o.visible&&!S.drag.uids.includes(o.uid))),...chassisAnchors()]);
    if(best){nx+=best.dx;ny+=best.dy;S.snapPoint=best.pt;}
    else{nx=Math.round(nx*2)/2;ny=Math.round(ny*2)/2;}
  }
  // the grabbed plate leads; the rest of its object follows by the same offset
  const toX=Math.round(nx*100)/100,toY=Math.round(ny*100)/100,dx=toX-inst.x,dy=toY-inst.y;
  shiftPlates(S.instances.filter(i=>S.drag.uids.includes(i.uid)),dx,dy);
  draw();syncSelInputs();syncObjectInputs();
}
export function plateHoles(plates){return plates.flatMap(i=>i.holes.map(h=>xform(i,[h[0],h[1]])));}
// The smallest shift that puts one of the points on one of the others, when they are close (world mm).
export function snapShift(points,others){
  let best=null;
  for(const op of others)for(const mp of points){
    const dx=op[0]-mp[0],dy=op[1]-mp[1],d=Math.hypot(dx,dy);
    if(d<2.2&&(!best||d<best.d))best={d,dx,dy,pt:op};
  }
  return best;
}
export function endPointer(e){
  pointers.delete(e.pointerId);
  S.pinch=null;
  if(!pointers.size)setMoving(false);
  if(S.drag&&S.drag.type==='tap'){
    const{act}=S.drag;S.drag=null;S.holeDelHover=null;
    if(e.type==='pointerup')act();
    draw();return;
  }
  if(S.drag&&S.drag.type==='roller'){
    const r=S.rollers.find(q=>q.id===S.drag.id);
    if(r&&S.drag.moved&&S.drag.cur){
      const hit=nearestHoleAny(S.drag.cur,30);
      const occupied=hit&&S.rollers.some(q=>q.id!==r.id&&q.uid===hit.uid&&q.holeIdx===hit.idx);
      if(hit&&!occupied&&(hit.uid!==r.uid||hit.idx!==r.holeIdx)){
        pushHistory();r.uid=hit.uid;r.holeIdx=hit.idx;const settled=settleRoller(r);
        toast(t('canvas.005', { 0: hit.inst.srcId, 1: (hit.idx+1) })+(settled?t('punct.period')+settled:''));
      }else if(occupied)toast(t('canvas.006'));
    }
    S.drag=null;refresh();return;
  }
  if(S.drag&&(S.drag.type==='paste'||S.drag.item)){
    const{type,uid,moved,item}=S.drag;S.drag=null;
    if(e.type==='pointerup'&&item&&item.startsWith('coil:')){selectCoil(Number(item.slice(5)));refresh();}
    else if(e.type==='pointerup'&&type!=='paste'&&currentPage()!=='detail')togglePick(sel(),item); // the bar of a copy is not there
    else if(e.type==='pointerup'&&!moved&&S.paste)pasteClick(uid);
    draw();return;
  }
  if(S.drag&&S.drag.type==='pen'){
    if(e.type!=='pointercancel'&&penActive())penRelease();
    S.drag=null;S.snapPoint=null;draw();return;
  }
  if(S.drag&&S.drag.type==='coil'&&S.drag.moved)dropCoil();
  if(S.drag&&['plate','coil','brake'].includes(S.drag.type)&&S.drag.moved){refresh();}
  if(S.drag&&(S.drag.type==='aux-end'||S.drag.type==='aux-handle'||S.drag.type==='aux-line'||S.drag.type==='spring'||S.drag.type==='mark'||S.drag.type==='cutout')){refresh();}
  if(S.drag&&S.drag.type==='aux-new'){
    const inst=sel();
    const len=Math.hypot(S.drag.cur[0]-S.drag.start[0],S.drag.cur[1]-S.drag.start[1]);
    if(inst&&len>=3){
      const bb=bboxOf(inst.outline),center=[(bb.x0+bb.x1)/2,(bb.y0+bb.y1)/2];
      const pl=segPlane(S.drag.start,S.drag.cur,1);
      const sign=(pl.n[0]*center[0]+pl.n[1]*center[1]>pl.d)?-1:1;
      pushHistory();ensureAuxTarget(true);
      const line={id:S.auxSeq++,kind:'line',pts:[S.drag.start,S.drag.cur],removeSign:sign,
        mirror:false,datumIdx:S.drag.startDatum??S.drag.curDatum,tag:null};
      S.auxLines.push(line);S.selectedAuxId=line.id;
      showTab('#tabLines');refresh();toast(t('canvas.021')+S.auxLines.length+t('canvas.022'));
    }else if(inst){
      const hit=nearestHole(inst,xform(inst,S.drag.start),20);
      const line=selAux();
      if(hit&&line){line.datumIdx=hit.idx;refresh();toast(t('canvas.023')+(hit.idx+1));}
      else if(hit)toast(t('canvas.024'));
      else draw();
    }
  }
  if(S.drag&&S.drag.type==='ref-new'){
    const len=Math.hypot(S.refLine.b[0]-S.refLine.a[0],S.refLine.b[1]-S.refLine.a[1]);
    if(len<3){ // tap: pick datum/pick hole, or re-select plate
      S.refLine=S.drag.prev;S.removeSign=S.drag.prevSign;
      const inst=sel();
      const hit=inst?nearestHole(inst,S.drag.start,20):null;
      if(hit&&(!S.drag.hitUid||S.drag.hitUid===S.selectedUid)){
        setDatum(hit);
        if(S.cutMode==='holes'){
          if(S.holePick.length>=2)S.holePick=[];
          if(!S.holePick.includes(hit.idx))S.holePick.push(hit.idx);
          if(S.holePick.length===2){buildHoleLine();toast(t('canvas.025'));}
          else toast(t('canvas.026'));
        }else toast(t('canvas.023')+(hit.idx+1));
        syncParamsFromRef();syncDatumUI();draw();
      }
      else if(S.drag.hitUid&&S.drag.hitUid!==S.selectedUid){selectPlate(S.drag.hitUid);S.refForUid=null;refresh();}
      else{syncParamsFromRef();draw();}
    }else{syncParamsFromRef();syncDatumUI();draw();}
  }
  S.drag=null;S.snapPoint=null;draw();
}
export function distToSeg(px,py,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1;
  const k=clamp(((px-a[0])*dx+(py-a[1])*dy)/L2,0,1);
  return Math.hypot(px-(a[0]+dx*k),py-(a[1]+dy*k));
}

/* ---------- selected plate panel ---------- */

// Nudge controls of the plate and object panels: step selector and arrow pad, where data-nudge is
// the world direction "dx,dy".
export function nudgeHTML(){
  const arrow=(dir,key,sym)=>'<button data-nudge="'+dir+'" aria-label="'+t(key)+'">'+sym+'</button>';
  return '<div class="field"><label>'+t('canvas.036')+'</label><div class="seg" id="stepSeg">'
    +[0.1,0.5,1].map(s=>'<button data-step="'+s+'" class="'+(S.nudgeStep===s?'on':'')+'">'+s+' mm</button>').join('')+'</div></div>'
    +'<div class="nudge"><span></span>'+arrow('0,1','canvas.037','↑')+'<span></span>'
    +arrow('-1,0','canvas.038','←')+'<span class="c">'+t('canvas.053')+'</span>'+arrow('1,0','canvas.054','→')
    +'<span></span>'+arrow('0,-1','canvas.039','↓')+'<span></span></div>';
}
// Move the selected plate or object by one step in the world direction (dx,dy); false when nothing is
// selected. newStep: false while a key is held down, so that it stays one undo step.
export function nudgeSelection(dx,dy,newStep=true){
  const inst=sel();if(!pickedPlates().length)return false;
  if(newStep)pushHistory();
  dx*=S.nudgeStep;dy*=S.nudgeStep;
  if(coilPane2D())shiftCoil(selCoil(),dx,dy);
  else if(!inst)shiftPlates(pickedPlates(),dx,dy);
  else{inst.x=Math.round((inst.x+dx)*100)/100;inst.y=Math.round((inst.y+dy)*100)/100;}
  refresh();return true;
}
export function bindNudge(){
  $$('#stepSeg button').forEach(b=>b.onclick=()=>{S.nudgeStep=parseFloat(b.dataset.step);renderSel();});
  $$('#selBody [data-nudge]').forEach(b=>b.onclick=()=>nudgeSelection(...b.dataset.nudge.split(',').map(Number)));
}

// Slider spans of the position fields, mm: X and Y take in a whole chassis, Z a stack of plates.
export const SLIDE_XY=150,SLIDE_Z=30;
// A value of the plate and object panels: typed, stepped with − and ＋, or dragged on a slider. The slider
// spans min to max, stretched to take in a value outside them; ids: id (the number), id+'Range', id+'Dec', id+'Inc'.
export function sliderFieldHTML(id,label,value,min,max,step,show=fmt){
  const btn=(end,sym)=>'<button class="btn" id="'+id+end+'" aria-label="'+escapeHTML(label)+' '+sym+'">'+sym+'</button>';
  return '<div class="field slide-field"><div class="slide-head"><label for="'+id+'">'+escapeHTML(label)+'</label>'
    +'<div class="stepper">'+btn('Dec','−')+'<input type="number" id="'+id+'" step="'+step+'" value="'+show(value)+'">'+btn('Inc','＋')+'</div></div>'
    +'<input type="range" id="'+id+'Range" min="'+Math.min(min,Math.floor(value))+'" max="'+Math.max(max,Math.ceil(value))
    +'" step="'+step+'" value="'+value+'" aria-label="'+escapeHTML(label)+'"></div>';
}
// get() is the value as the field shows it, set(v,first) puts v in the design; first is true on the first
// change of an undo step. A typed value or a step is one undo step; so is a drag, which only draws as it
// goes: the panel is drawn again once the slider is let go.
export function bindSliderField(id,get,set,step,show=fmt){
  const num=$('#'+id),range=$('#'+id+'Range');
  const commit=v=>{pushHistory();set(v,true);refreshKeepingFocus();};
  num.addEventListener('change',()=>{const v=parseFloat(num.value);if(Number.isFinite(v))commit(v);else num.value=show(get());});
  $('#'+id+'Dec').onclick=()=>commit(Math.round((get()-step)*100)/100);
  $('#'+id+'Inc').onclick=()=>commit(Math.round((get()+step)*100)/100);
  let dragging=false;
  range.addEventListener('input',()=>{
    const first=!dragging;
    if(first){pushHistory();dragging=true;}
    set(parseFloat(range.value),first);num.value=show(get());draw();renderLayers();
  });
  range.addEventListener('change',()=>{dragging=false;refreshKeepingFocus();});
}
// Show a value changed elsewhere, as when the plate is dragged on the board.
export function syncSliderField(id,value,show=fmt){
  const num=$('#'+id),range=$('#'+id+'Range');if(!num||!range)return;
  num.value=show(value);
  range.min=Math.min(parseFloat(range.min),Math.floor(value));range.max=Math.max(parseFloat(range.max),Math.ceil(value));
  range.value=value;
}
// The panel is drawn anew: give the focus back to the control that had it, so that the arrow keys go on
// moving a slider and the Tab key goes on from the field that was left.
function refreshKeepingFocus(){
  const id=document.activeElement?.id;refresh();
  if(id)document.getElementById(id)?.focus({preventScroll:true});
}
export function renderSel(){
  const obj=selObj()||selGroup(),inst=sel(),body=$('#selBody'),coil=coilPane2D();
  $('#selSummary').textContent=coil?coilTitle(coil):pickedName();
  if(S.align&&!alignOpen())S.align=null; // another plate or tool, or the chassis was hidden
  if(coil){
    const held=body.contains(document.activeElement)?document.activeElement.id:'';
    body.innerHTML=coilPanelHTML(coil);if(held&&document.getElementById(held))document.getElementById(held).focus({preventScroll:true});return;
  }
  if(obj){renderObjectPanel(obj);return;}
  if(!inst){body.innerHTML=noteHTML(t('canvas.027'));return;}
  if(alignOpen()){renderAlignPanel(inst);return;}
  const bb=bboxOf(inst.outline);
  body.innerHTML=
    '<div class="sel-head"><span class="name">'+escapeHTML(plateLabel(inst))+'</span>'
    +'<span class="thick-tag'+(inst.isJig?' jig':(inst.thick===3?' t3':''))+'">'+(inst.isJig?t('canvas.003'):inst.thick+' mm')+'</span>'
    +'<span class="dim">'+fmt(bb.w,1)+' × '+fmt(bb.h,1)+' mm'+t('punct.sep')+cutHoles(inst.holes,inst.slots).length+t('canvas.029')+fmt(inst.z,1)+'</span></div>'
    +(inst.isJig?'<div class="field"><label for="selName">'+t('html.149')+'</label><input type="text" id="selName" maxlength="40" value="'+escapeHTML(inst.jigName||'')+'"></div>':'')
    +'<div class="field"><label>'+t('canvas.030')+'</label><div class="seg" id="thickSeg">'
    +PLATE_THICKS.map(mm=>'<button data-thick="'+mm+'" class="'+(inst.thick===mm?'on':'')+'">'+mm+' mm</button>').join('')+'</div></div>'
    +'<div class="slides">'
    +sliderFieldHTML('selX','X (mm)',inst.x,-SLIDE_XY,SLIDE_XY,S.nudgeStep)
    +sliderFieldHTML('selY','Y (mm)',inst.y,-SLIDE_XY,SLIDE_XY,S.nudgeStep)
    +sliderFieldHTML('selZ',t('canvas.031'),inst.z,0,SLIDE_Z,S.nudgeStep)
    +sliderFieldHTML('selRot',t('canvas.034'),signedDeg(inst.rot),-180,180,1,fmtDeg)+'</div>'
    +'<div class="grid3">'
    +'<button class="btn" id="rotL">⟲ −90°</button><button class="btn" id="rotR">⟳ ＋90°</button>'
    +'<button class="btn" id="flipBtn">'+t('canvas.035')+'</button></div>'
    +levelFieldHTML(inst)
    +'<div class="grid3">'
    +'<button class="btn" id="dupBtn">'+t('canvas.040')+'</button>'
    +'<button class="btn" id="visBtn">'+(inst.visible?t('canvas.041'):t('canvas.042'))+'</button>'
    +'<button class="btn danger" id="delBtn">'+t('canvas.043')+'</button></div>'
    +'<button class="btn" id="plateCoil">'+t('motion.addCoil')+'</button>'
    +alignButtonHTML(inst)
    +foldHTML('plate',t('ui.more'),
      '<div class="grid2">'+objectFieldHTML(inst)
      +'<div class="field"><label for="selGroup">'+t('canvas.033')+'</label><select id="selGroup">'
      +['前','後','側','其他'].map(g=>'<option value="'+g+'" '+(inst.group===g?'selected':'')+'>'+t(groupLabelKey(g))+'</option>').join('')+'</select></div></div>'+((inst.objId??null)===null?groupFieldHTML('p'+inst.uid):'')
      +colorFieldHTML([inst])
      +nudgeHTML());
  // wire
  $$('#thickSeg button').forEach(b=>b.onclick=()=>{pushHistory();inst.thick=parseFloat(b.dataset.thick);refresh();toast(t('canvas.028')+inst.srcId+t('canvas.044')+inst.thick+' mm');});
  bindSliderField('selX',()=>inst.x,v=>{inst.x=v;},S.nudgeStep);
  bindSliderField('selY',()=>inst.y,v=>{inst.y=v;},S.nudgeStep);
  bindSliderField('selZ',()=>inst.z,v=>{inst.z=v;syncLevelField(inst);},S.nudgeStep);
  bindSliderField('selRot',()=>signedDeg(inst.rot),v=>{inst.rot=normDeg(v);},1,fmtDeg);
  bindLevelField(inst);
  bindObjectField(inst);bindGroupField('p'+inst.uid);
  bindSwatches('#selBody',[inst]);
  $('#selGroup').onchange=e=>{pushHistory();inst.group=e.target.value;refresh();};
  $('#rotL').onclick=()=>{pushHistory();inst.rot=normDeg(inst.rot-90);refresh();};
  $('#rotR').onclick=()=>{pushHistory();inst.rot=normDeg(inst.rot+90);refresh();};
  $('#flipBtn').onclick=()=>{pushHistory();inst.flip=!inst.flip;mirrorTurns([inst]);refresh();};
  bindNudge();
  bindAlignButton(inst);
  if(inst.isJig)$('#selName').addEventListener('change',e=>{pushHistory();inst.jigName=e.target.value.trim().slice(0,40);refresh();});
  $('#dupBtn').onclick=()=>{pushHistory();const c=JSON.parse(JSON.stringify(inst));c.uid=S.uidSeq++;c.x+=6;c.y-=6;insertPlate(c);copyCoilsTo(inst.uid,c.uid);copyBrakesTo(inst.uid,c.uid);selectPlate(c.uid);refresh();toast(t('canvas.045')+inst.srcId);};
  $('#visBtn').onclick=()=>{pushHistory();inst.visible=!inst.visible;refresh();};
  $('#delBtn').onclick=()=>{pushHistory();removePlates([inst]);refresh();toast(t('canvas.046')+inst.srcId);};
}
export function syncSelInputs(){
  const inst=sel();if(!inst)return;
  syncSliderField('selX',inst.x);syncSliderField('selY',inst.y);
}

export function refresh(){forgetFit();settleMotions();settleScrews();settleBrakes();keepSprings();syncPick();renderSel();renderLayers();renderCopyBar();draw();syncUndoBtns();renderAuxUI();renderOpenings();renderSetUI();renderDesignFoot();renderRollerUI();renderMeasureUI();renderMotion2D();renderBrakes2D();renderChassisUI();renderProjectMeta();renderToolHint();renderToolBar(true);sync3D();queueDraft();}


/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initCanvas(){
  $('#libSearch').addEventListener('input',renderLibrary);
  $('#libFilter').addEventListener('change',renderLibrary);
  NARROW.addEventListener('change',renderLibrary); // the cards differ: pick on narrow screens, add on wide ones
  $('#clearAll').onclick=()=>{if(!S.instances.length)return;pushHistory();clearPendingDesign();S.instances=[];S.rollers=[];S.measures=[];S.measureDraft=[];fixSelection();fixListSelections();refresh();toast(t('canvas.013'));};
  canvas.addEventListener('pointerdown',onCanvasPointerDown);
  canvas.addEventListener('pointermove',onCanvasHover);
  canvas.addEventListener('pointermove',onCanvasPointerMove);
  canvas.addEventListener('pointerup',endPointer);
  canvas.addEventListener('pointercancel',endPointer);
  canvas.addEventListener('pointerleave',e=>{
    if(penActive()&&S.penDraft.hover)penHover(null);
    if(S.drag||e.pointerType==='touch')return;
    setItemHover(null);setPasteOver(null);
  });
  canvas.addEventListener('dblclick',onCanvasDblClick);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const[x,y]=canvasPos(e);
    const ns=clamp(S.view.scale*(e.deltaY<0?1.12:0.89),0.5,14);
    S.view.ox=x-(x-S.view.ox)*(ns/S.view.scale);S.view.oy=y-(y-S.view.oy)*(ns/S.view.scale);
    S.view.scale=ns;draw();
  },{passive:false});
  $('#zoomIn').onclick=()=>{S.view.scale=clamp(S.view.scale*1.25,0.5,14);draw();};
  $('#zoomOut').onclick=()=>{S.view.scale=clamp(S.view.scale/1.25,0.5,14);draw();};
  $('#zoomFit').onclick=()=>fitView();
  $('#snapToggle').onclick=()=>setSnap(!S.snapOn);
  $('#snapChip').onclick=()=>setSnap(!S.snapOn);
  $('#pickAdd').onclick=()=>addPlate(libPickId());
  $('#frameToggle').onclick=e=>{S.frameOn=!S.frameOn;e.currentTarget.classList.toggle('on',S.frameOn);draw();};
}

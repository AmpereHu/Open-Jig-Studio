// Open Jig Studio — plate library, 2D canvas rendering, pointer interaction, selection panel, layers.
import { CV, closePanels } from './app.js';
import { PLATES } from './data/plates.js';
import { renderProjectMeta } from './exporters.js';
import { auxDisplayPts, buildHoleLine, drawAuxLines, drawToolPreview, deleteAuxLine, ensureAuxTarget, ensureRefLine, hitAuxRemoveLabel, nearestHole, renderAuxUI, segPlane, selAux, deleteHoleTarget, holeDeleteTarget, setDatum, setHoleOffsetFromWorld, snapRefPoint, syncDatumUI, syncParamsFromRef } from './guide-lines.js';
import { renderSetUI } from './jig-set.js';
import { drawFitTools, finishMeasure, hitRoller, nearestHoleAny, placeRoller, renderMeasureUI, renderRollerUI, snapMeasurePoint } from './fit-tools.js';
import { drawCutoutsMachines, drawSpringSlots, renderCutoutUI, renderMachineUI, renderSpringUI, springSlotPolys } from './slots.js';
import { $, $$, S, bboxOf, category, centroid, clamp, escapeHTML, fmt, invXform, makeInstance, pointInPoly, pushHistory, sel, syncUndoBtns, toast, worldOutline, xform , hooks, groupLabelKey } from './state.js';
import { t } from './i18n.js';
import { cutHoles } from './geometry.js';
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
  $('#plateGrid').innerHTML=list.length?list.map(p=>
    '<div class="plate-card">'+thumbSVG(p)
    +t('canvas.007')+escapeHTML(p.id)+'<span class="cat">'+escapeHTML(t(category(p)))+'</span></div>'
    +'<div class="dim">'+fmt(p.w,1)+' × '+fmt(p.h,1)+' mm ・ '+(p.holes?p.holes.length:0)+t('canvas.008')
    +'<button class="add" data-add="'+escapeHTML(p.id)+t('canvas.009')).join('')
    :t('canvas.010');
  $$('#plateGrid [data-add]').forEach(b=>b.onclick=()=>addPlate(b.dataset.add));
}
export function addPlate(id){
  pushHistory();
  const n=S.instances.length;
  const inst=makeInstance(id,{x:0,y:clamp(40-n*14,-60,60),z:n*2});
  S.instances.push(inst);S.selectedUid=inst.uid;refresh();
  toast(t('canvas.011')+id+t('canvas.012'));
  if(window.innerWidth<=1020)closePanels();
}
$('#libSearch').addEventListener('input',renderLibrary);
$('#libFilter').addEventListener('change',renderLibrary);

/* ---------- clear ---------- */
$('#clearAll').onclick=()=>{if(!S.instances.length&&!S.jig)return;pushHistory();S.instances=[];S.selectedUid=null;S.jig=null;S.auxLines=[];S.selectedAuxId=null;S.auxForUid=null;S.springSlots=[];S.selectedSpringId=null;S.cutouts=[];S.selectedCutoutId=null;S.machines=[];S.selectedMachineId=null;S.cutoutPicking=false;S.cutoutDraft=[];S.rollers=[];S.selectedRollerId=null;S.measures=[];S.selectedMeasureId=null;S.measureDraft=[];refresh();toast(t('canvas.013'));};

/* ---------- 2D canvas ---------- */
export const canvas=$('#board'),ctx=canvas.getContext('2d');
 // px per mm, origin px offset

export const weave=document.createElement('canvas');weave.width=weave.height=10;
(function(){const g=weave.getContext('2d');g.fillStyle='#141518';g.fillRect(0,0,10,10);
  g.fillStyle='#26282e';g.fillRect(0,0,5,5);g.fillRect(5,5,5,5);
  g.fillStyle='rgba(255,255,255,.10)';g.fillRect(0,0,5,2);g.fillRect(5,5,5,2);
  g.fillStyle='rgba(0,0,0,.35)';g.fillRect(0,3,5,2);g.fillRect(5,8,5,2);})();

export function resizeCanvas(){
  const r=$('#canvasWrap').getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.max(1,r.width*dpr);canvas.height=Math.max(1,r.height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(!S.view.ox&&!S.view.oy){S.view.ox=r.width/2;S.view.oy=r.height/2;fitView(false);}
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
    const tl=W2S([-52.5,82.5]),br=W2S([52.5,-82.5]);
    ctx.strokeStyle=CV.remove;ctx.lineWidth=1.4;ctx.setLineDash([6,5]);
    ctx.strokeRect(tl[0],tl[1],br[0]-tl[0],br[1]-tl[1]);ctx.setLineDash([]);
    ctx.fillStyle=CV.remove;ctx.font='600 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
    ctx.fillText('105 mm',(tl[0]+br[0])/2,tl[1]-8);
    ctx.save();ctx.translate(br[0]+14,(tl[1]+br[1])/2);ctx.rotate(Math.PI/2);ctx.fillText('165 mm',0,0);ctx.restore();
    ctx.fillStyle=CV.front;ctx.font='900 12px "Noto Sans TC",sans-serif';
    ctx.fillText(t('canvas.001'),(tl[0]+br[0])/2,tl[1]-24);
    ctx.fillStyle=CV.rear;ctx.fillText(t('canvas.002'),(tl[0]+br[0])/2,br[1]+20);
  }
  if(!S.weavePattern)S.weavePattern=ctx.createPattern(weave,'repeat');
  // plates
  S.instances.forEach(inst=>{
    if(!inst.visible)return;
    const path=platePath(inst);
    ctx.save();
    ctx.shadowColor='rgba(0,0,0,.25)';ctx.shadowBlur=inst.uid===S.selectedUid?10:5;ctx.shadowOffsetY=2;
    ctx.fillStyle=inst.isJig?CV.jigFill:S.weavePattern;ctx.fill(path,'evenodd');
    ctx.restore();
    ctx.strokeStyle=inst.uid===S.selectedUid?CV.sel:(inst.isJig?CV.jigStroke:CV.plateStroke);
    ctx.lineWidth=inst.uid===S.selectedUid?2.4:1.2;ctx.stroke(path);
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
    {
      const c=W2S([inst.x,inst.y]);
      ctx.font='700 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
      const label=inst.isJig?t('canvas.003'):'#'+inst.srcId+' · '+inst.thick+'mm';
      const tw=ctx.measureText(label).width+12;
      ctx.fillStyle=inst.isJig?CV.keepPill:(inst.uid===S.selectedUid?CV.pillAccent:CV.labelBg);
      ctx.beginPath();ctx.roundRect(c[0]-tw/2,c[1]-10,tw,20,10);ctx.fill();
      ctx.fillStyle='#fff';ctx.fillText(label,c[0],c[1]+4);
    }
    if(inst.uid===S.selectedUid){
      const bb=bboxOf(worldOutline(inst));
      const tl=W2S([bb.x0,bb.y1]),br=W2S([bb.x1,bb.y0]);
      ctx.strokeStyle=CV.selBox;ctx.setLineDash([5,4]);ctx.lineWidth=1.2;
      ctx.strokeRect(tl[0]-4,tl[1]-4,br[0]-tl[0]+8,br[1]-tl[1]+8);ctx.setLineDash([]);
    }
  });
  drawToolPreview();
  if(S.tool!=='cut')drawAuxLines(false);
  drawSpringSlots();
  drawCutoutsMachines();
  drawFitTools();
  if(S.snapPoint){
    const c=W2S(S.snapPoint);
    ctx.fillStyle=CV.keep;ctx.beginPath();ctx.arc(c[0],c[1],6,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
  }
  $('#zoomPct').textContent=Math.round(S.view.scale/3.2*100)+'%';
  updateSizeCheck();
  $('#emptyHint').classList.toggle('show',S.instances.length===0);
}
export function updateSizeCheck(){
  const vis=S.instances.filter(i=>i.visible);
  let w=0,l=0;
  if(vis.length){
    let pts=[];vis.forEach(i=>pts=pts.concat(worldOutline(i)));
    const bb=bboxOf(pts);w=bb.w;l=bb.h;
  }
  const over=w>105||l>165;
  $('#sizeCheck').innerHTML=
    t('canvas.014')+(over?'over':'ok')+'">'+(over?t('canvas.015'):t('canvas.016'))+'</span></div>'
    +t('canvas.017')+(w>105?'var(--red)':'var(--green-ink)')+'">'+(w>105?t('canvas.018')+fmt(w-105)+' mm':t('canvas.019')+fmt(105-w)+' mm')+'</span></div>'
    +'<div class="val">'+fmt(w)+' <small>/ 105 mm</small></div>'
    +'<div class="bar'+(w>105?' over':'')+'"><i style="width:'+clamp(w/105*100,0,100)+'%"></i></div>'
    +t('canvas.020')+(l>165?'var(--red)':'var(--green-ink)')+'">'+(l>165?t('canvas.018')+fmt(l-165)+' mm':t('canvas.019')+fmt(165-l)+' mm')+'</span></div>'
    +'<div class="val">'+fmt(l)+' <small>/ 165 mm</small></div>'
    +'<div class="bar'+(l>165?' over':'')+'" style="margin-bottom:0"><i style="width:'+clamp(l/165*100,0,100)+'%"></i></div>';
}

/* ---------- pointer interaction ---------- */
export const pointers=new Map();  
export function canvasPos(e){const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];}
export function hitTest(wx,wy){
  for(let i=S.instances.length-1;i>=0;i--){
    const inst=S.instances[i];if(!inst.visible)continue;
    const lp=invXform(inst,[wx,wy]);
    if(pointInPoly(lp[0],lp[1],inst.outline))return inst;
  }
  return null;
}
canvas.addEventListener('pointerdown',e=>{
  canvas.setPointerCapture(e.pointerId);
  const[x,y]=canvasPos(e);pointers.set(e.pointerId,[x,y]);
  if(pointers.size===2){
    const pts=Array.from(pointers.values());
    S.pinch={d:Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]),scale:S.view.scale,
      cx:(pts[0][0]+pts[1][0])/2,cy:(pts[0][1]+pts[1][1])/2,ox:S.view.ox,oy:S.view.oy};
    S.drag=null;return;
  }
  const[wx,wy]=S2W(x,y);
  if(S.tool==='roller'){
    const hitR=hitRoller(x,y);
    if(hitR){
      S.selectedRollerId=hitR.id;
      S.drag={type:'roller',id:hitR.id,cur:null,moved:false,startX:x,startY:y};
      refresh();return;
    }
    const holeHit=nearestHoleAny([wx,wy],26);
    if(holeHit){placeRoller(holeHit);return;}
    if(S.selectedRollerId!==null){S.selectedRollerId=null;refresh();}
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
    return;
  }
  if(S.tool==='ruler'){
    const sn=snapMeasurePoint([wx,wy]);
    S.measureDraft.push(sn.pt);
    S.measureHover=null;
    if(S.measureDraft.length>=3)finishMeasure();
    else refresh();
    S.drag={type:'measure-point'};
    return;
  }
  if(S.tool==='cut'&&S.cutMode==='design'&&sel()){
    const inst=sel();
    const rmLine=hitAuxRemoveLabel(x,y);
    if(rmLine){S.drag=null;deleteAuxLine(rmLine.id);return;}
    if(S.cutoutPicking&&S.auxForUid===inst.uid){
      const holeHit=nearestHole(inst,[wx,wy],22);
      let lp=holeHit?holeHit.local.slice():invXform(inst,[wx,wy]);
      if(!holeHit&&S.snapOn)lp=[Math.round(lp[0]*2)/2,Math.round(lp[1]*2)/2];
      S.cutoutDraft.push([Math.round(lp[0]*100)/100,Math.round(lp[1]*100)/100]);
      S.drag={type:'cutout-point'};renderCutoutUI();draw();return;
    }
    if(S.auxForUid===inst.uid&&S.machines.length){
      const lpM=invXform(inst,[wx,wy]);
      for(const m of S.machines){
        const sp=W2S(xform(inst,[m.x,m.y]));
        if(Math.hypot(x-sp[0],y-sp[1])<=24){
          S.selectedMachineId=m.id;
          S.drag={type:'machine',id:m.id,start:lpM,origX:m.x,origY:m.y,histPushed:false,moved:false};
          renderMachineUI();draw();return;
        }
      }
    }
    if(S.auxForUid===inst.uid&&S.cutouts.length){
      const lpC=invXform(inst,[wx,wy]);
      for(const cut of S.cutouts){
        if(pointInPoly(lpC[0],lpC[1],cut.pts)){
          S.selectedCutoutId=cut.id;
          S.drag={type:'cutout',id:cut.id,start:lpC,origPts:JSON.parse(JSON.stringify(cut.pts)),histPushed:false,moved:false};
          renderCutoutUI();draw();return;
        }
      }
    }
    if(S.auxForUid===inst.uid&&S.springSlots.length){
      const lp0=invXform(inst,[wx,wy]);
      for(const slot of S.springSlots){
        const polys=springSlotPolys(slot);
        for(let side=0;side<polys.length;side++){
          if(pointInPoly(lp0[0],lp0[1],polys[side])){
            S.selectedSpringId=slot.id;
            S.drag={type:'spring',id:slot.id,mirrorSide:side===1,start:lp0,
              origCx:slot.cx,origCy:slot.cy,histPushed:false,moved:false};
            renderSpringUI();draw();return;
          }
        }
      }
    }
    if(S.auxForUid===inst.uid&&S.auxLines.length){
      for(const line of S.auxLines){
        const pts=auxDisplayPts(line);
        for(let pi=0;pi<pts.length;pi++){
          const sp=W2S(xform(inst,pts[pi]));
          if(Math.hypot(x-sp[0],y-sp[1])<=24){
            S.selectedAuxId=line.id;
            S.drag={type:'aux-end',id:line.id,ptIdx:pi,histPushed:false,moved:false};
            renderAuxUI();draw();return;
          }
        }
      }
      for(const line of S.auxLines){
        const pts=auxDisplayPts(line);
        for(let pi=0;pi<pts.length-1;pi++){
          const aS=W2S(xform(inst,pts[pi])),bS=W2S(xform(inst,pts[pi+1]));
          if(distToSeg(x,y,aS,bS)<=16){
            S.selectedAuxId=line.id;
            S.drag={type:'aux-line',id:line.id,start:invXform(inst,[wx,wy]),
              origPts:JSON.parse(JSON.stringify(line.pts)),histPushed:false,moved:false};
            renderAuxUI();draw();return;
          }
        }
      }
    }
    const hitD=hitTest(wx,wy);
    if(hitD&&hitD.uid===S.selectedUid){
      ensureAuxTarget();
      const holeHit=nearestHole(inst,[wx,wy],22);
      const lp=holeHit?holeHit.local.slice():invXform(inst,[wx,wy]);
      S.drag={type:'aux-new',start:lp,cur:lp.slice(),
        startDatum:holeHit?holeHit.idx:null,curDatum:null};
      draw();return;
    }
    if(hitD){S.selectedUid=hitD.uid;refresh();}
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
    return;
  }
  if(S.tool==='cut'&&sel()){
    ensureRefLine();
    const aS=W2S(S.refLine.a),bS=W2S(S.refLine.b);
    const dA=Math.hypot(x-aS[0],y-aS[1]),dB=Math.hypot(x-bS[0],y-bS[1]);
    if(Math.min(dA,dB)<=24){S.drag={type:'ref-end',which:dA<=dB?'a':'b'};return;}
    if(distToSeg(x,y,aS,bS)<=16){S.drag={type:'ref-line',start:[wx,wy],origA:S.refLine.a.slice(),origB:S.refLine.b.slice()};return;}
    const hit0=hitTest(wx,wy);
    const snapped=snapRefPoint([wx,wy]);
    S.drag={type:'ref-new',start:[wx,wy],hitUid:hit0?hit0.uid:null,
      prev:{a:S.refLine.a.slice(),b:S.refLine.b.slice()},prevSign:S.removeSign};
    S.refLine={a:snapped.pt,b:snapped.pt};
    if(snapped.hole)setDatum(snapped.hole);
    draw();return;
  }
  if(S.tool==='hole'&&S.holeMode==='delete'&&sel()){
    const tg=holeDeleteTarget(sel(),wx,wy);
    if(tg){deleteHoleTarget(sel(),tg);return;}
    if(hitTest(wx,wy)===sel())return; // deleting: never drag the plate by accident
  }
  if(S.tool==='hole'&&S.holeMode!=='delete'&&sel()&&hitTest(wx,wy)===sel()){
    // new-hole tool: press / drag on the selected plate positions the hole preview
    S.drag={type:'hole-place'};setHoleOffsetFromWorld(sel(),wx,wy);return;
  }
  const hit=hitTest(wx,wy);
  if(hit){
    if(hit.uid!==S.selectedUid){S.selectedUid=hit.uid;refresh();}
    S.drag={type:'plate',uid:hit.uid,startX:wx,startY:wy,origX:hit.x,origY:hit.y,moved:false,histPushed:false};
  }else{
    S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};
  }
});
canvas.addEventListener('pointermove',e=>{
  if(S.drag||pointers.size)return;
  const[hx,hy]=canvasPos(e);
  const over=S.tool==='cut'&&S.cutMode==='design'&&!!hitAuxRemoveLabel(hx,hy);
  canvas.style.cursor=over?'pointer':'';
  canvas.title=over?t('canvas.004'):'';
  if(S.tool==='hole'&&S.holeMode==='delete'&&sel()){
    const tg=holeDeleteTarget(sel(),...S2W(hx,hy));
    if(JSON.stringify(tg)!==JSON.stringify(S.holeDelHover)){S.holeDelHover=tg;draw();}
    if(tg)canvas.style.cursor='pointer';
  }else if(S.tool==='hole'&&sel()&&hitTest(...S2W(hx,hy))===sel())canvas.style.cursor='crosshair';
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
});
canvas.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const[x,y]=canvasPos(e);pointers.set(e.pointerId,[x,y]);
  if(S.pinch&&pointers.size===2){
    const pts=Array.from(pointers.values());
    const d=Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]);
    const cx=(pts[0][0]+pts[1][0])/2,cy=(pts[0][1]+pts[1][1])/2;
    const ns=clamp(S.pinch.scale*d/Math.max(S.pinch.d,1),0.5,14);
    S.view.ox=cx-(S.pinch.cx-S.pinch.ox)*(ns/S.pinch.scale);
    S.view.oy=cy-(S.pinch.cy-S.pinch.oy)*(ns/S.pinch.scale);
    S.view.scale=ns;draw();return;
  }
  if(!S.drag)return;
  if(S.drag.type==='hole-place'){
    const inst=sel();if(inst){const[wx2,wy2]=S2W(x,y);setHoleOffsetFromWorld(inst,wx2,wy2);}
    return;
  }
  if(S.drag.type==='roller'){
    if(Math.hypot(x-S.drag.startX,y-S.drag.startY)>4)S.drag.moved=true;
    if(S.drag.moved){S.drag.cur=S2W(x,y);draw();}
    return;
  }
  if(S.drag.type==='machine'||S.drag.type==='cutout'){
    const inst=sel();if(!inst)return;
    const[wx2,wy2]=S2W(x,y);
    const lp=invXform(inst,[wx2,wy2]);
    let dx=lp[0]-S.drag.start[0],dy=lp[1]-S.drag.start[1];
    if(Math.abs(dx)+Math.abs(dy)>0.05&&!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
    if(S.snapOn){dx=Math.round(dx*2)/2;dy=Math.round(dy*2)/2;}
    if(S.drag.type==='machine'){
      const m=S.machines.find(q=>q.id===S.drag.id);if(!m)return;
      m.x=Math.round((S.drag.origX+dx)*100)/100;m.y=Math.round((S.drag.origY+dy)*100)/100;
      draw();renderMachineUI();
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
  if(S.drag.type==='aux-end'||S.drag.type==='aux-line'||S.drag.type==='aux-new'){
    const inst=sel();if(!inst)return;
    const[wx2,wy2]=S2W(x,y);
    const snapLocal=()=>{
      const hit=nearestHole(inst,[wx2,wy2],22);
      if(hit)return{pt:hit.local.slice(),datum:hit.idx};
      let lp=invXform(inst,[wx2,wy2]);
      if(S.snapOn)lp=[Math.round(lp[0]*2)/2,Math.round(lp[1]*2)/2];
      return{pt:lp,datum:null};
    };
    if(S.drag.type==='aux-new'){
      const sn=snapLocal();S.drag.cur=sn.pt;S.drag.curDatum=sn.datum;draw();return;
    }
    const line=S.auxLines.find(l=>l.id===S.drag.id);if(!line)return;
    if(!S.drag.histPushed){pushHistory();S.drag.histPushed=true;S.drag.moved=true;}
    if(S.drag.type==='aux-end'){
      const sn=snapLocal();
      line.pts[S.drag.ptIdx]=[Math.round(sn.pt[0]*100)/100,Math.round(sn.pt[1]*100)/100];
      if(sn.datum!==null)line.datumIdx=sn.datum;
    }else{
      const lp=invXform(inst,[wx2,wy2]);
      let dx=lp[0]-S.drag.start[0],dy=lp[1]-S.drag.start[1];
      if(S.snapOn){dx=Math.round(dx*2)/2;dy=Math.round(dy*2)/2;}
      line.pts=S.drag.origPts.map(p=>[Math.round((p[0]+dx)*100)/100,Math.round((p[1]+dy)*100)/100]);
    }
    draw();renderAuxUI();return;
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
    // hole-to-hole snap
    let best=null;
    const myHoles=inst.holes.map(h=>{const p=xform({...inst,x:nx,y:ny},[h[0],h[1]]);return p;});
    S.instances.forEach(o=>{
      if(o.uid===inst.uid||!o.visible)return;
      o.holes.forEach(h=>{
        const op=xform(o,[h[0],h[1]]);
        myHoles.forEach(mp=>{
          const dx=op[0]-mp[0],dy=op[1]-mp[1],d=Math.hypot(dx,dy);
          if(d<2.2&&(!best||d<best.d))best={d,dx,dy,pt:op};
        });
      });
    });
    if(best){nx+=best.dx;ny+=best.dy;S.snapPoint=best.pt;}
    else{nx=Math.round(nx*2)/2;ny=Math.round(ny*2)/2;}
  }
  inst.x=Math.round(nx*100)/100;inst.y=Math.round(ny*100)/100;
  draw();syncSelInputs();
});
export function endPointer(e){
  pointers.delete(e.pointerId);
  if(S.drag&&S.drag.type==='roller'){
    const r=S.rollers.find(q=>q.id===S.drag.id);
    if(r&&S.drag.moved&&S.drag.cur){
      const hit=nearestHoleAny(S.drag.cur,30);
      const occupied=hit&&S.rollers.some(q=>q.id!==r.id&&q.uid===hit.uid&&q.holeIdx===hit.idx);
      if(hit&&!occupied&&(hit.uid!==r.uid||hit.idx!==r.holeIdx)){
        pushHistory();r.uid=hit.uid;r.holeIdx=hit.idx;
        toast(t('canvas.005', { 0: hit.inst.srcId, 1: (hit.idx+1) }));
      }else if(occupied)toast(t('canvas.006'));
    }
    S.drag=null;refresh();return;
  }
  if(pointers.size<2)S.pinch=null;
  if(S.drag&&S.drag.type==='plate'&&S.drag.moved){refresh();}
  if(S.drag&&(S.drag.type==='aux-end'||S.drag.type==='aux-line'||S.drag.type==='spring'||S.drag.type==='machine'||S.drag.type==='cutout')){refresh();}
  if(S.drag&&S.drag.type==='aux-new'){
    const inst=sel();
    const len=Math.hypot(S.drag.cur[0]-S.drag.start[0],S.drag.cur[1]-S.drag.start[1]);
    if(inst&&len>=3){
      const bb=bboxOf(inst.outline),center=[(bb.x0+bb.x1)/2,(bb.y0+bb.y1)/2];
      const pl=segPlane(S.drag.start,S.drag.cur,1);
      const sign=(pl.n[0]*center[0]+pl.n[1]*center[1]>pl.d)?-1:1;
      pushHistory();
      const line={id:S.auxSeq++,kind:'line',pts:[S.drag.start,S.drag.cur],removeSign:sign,
        mirror:false,datumIdx:S.drag.startDatum??S.drag.curDatum,tag:null};
      S.auxLines.push(line);S.selectedAuxId=line.id;
      refresh();toast(t('canvas.021')+S.auxLines.length+t('canvas.022'));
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
      else if(S.drag.hitUid&&S.drag.hitUid!==S.selectedUid){S.selectedUid=S.drag.hitUid;S.refForUid=null;refresh();}
      else{syncParamsFromRef();draw();}
    }else{syncParamsFromRef();syncDatumUI();draw();}
  }
  S.drag=null;S.snapPoint=null;draw();
}
export function distToSeg(px,py,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1;
  const t=clamp(((px-a[0])*dx+(py-a[1])*dy)/L2,0,1);
  return Math.hypot(px-(a[0]+dx*t),py-(a[1]+dy*t));
}
canvas.addEventListener('pointerup',endPointer);
canvas.addEventListener('pointercancel',endPointer);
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
$('#snapToggle').onclick=e=>{S.snapOn=!S.snapOn;e.currentTarget.classList.toggle('on',S.snapOn);};
$('#frameToggle').onclick=e=>{S.frameOn=!S.frameOn;e.currentTarget.classList.toggle('on',S.frameOn);draw();};

/* ---------- selected plate panel ---------- */

export function renderSel(){
  const inst=sel(),body=$('#selBody');
  if(!inst){body.innerHTML=t('canvas.027');return;}
  const bb=bboxOf(inst.outline);
  body.innerHTML=
    '<div class="sel-head"><span class="name">'+(inst.isJig?escapeHTML(inst.jigName||t('canvas.003')):t('canvas.028')+escapeHTML(inst.srcId))+'</span>'
    +'<span class="thick-tag'+(inst.isJig?' jig':(inst.thick===3?' t3':''))+'">'+(inst.isJig?t('canvas.003'):inst.thick+' mm')+'</span>'
    +'<span class="dim">'+fmt(bb.w,1)+' × '+fmt(bb.h,1)+' mm ・ '+inst.holes.length+t('canvas.029')+fmt(inst.z,1)+'</span></div>'
    +t('canvas.030')
    +'<button data-thick="1.5" class="'+(inst.thick===1.5?'on':'')+'">1.5 mm</button>'
    +'<button data-thick="3" class="'+(inst.thick===3?'on':'')+'">3 mm</button></div></div>'
    +'<div class="grid3">'
    +'<div class="field"><label>X (mm)</label><input type="number" id="selX" step="0.5" value="'+fmt(inst.x)+'"></div>'
    +'<div class="field"><label>Y (mm)</label><input type="number" id="selY" step="0.5" value="'+fmt(inst.y)+'"></div>'
    +t('canvas.031')+fmt(inst.z)+'"></div></div>'
    +t('canvas.032')
    +'<input type="range" id="selZRange" min="0" max="30" step="0.5" value="'+inst.z+'"></div>'
    +'<div class="grid2" style="margin-top:6px">'
    +t('canvas.033')
    +['前','後','側','其他'].map(g=>'<option value="'+g+'" '+(inst.group===g?'selected':'')+'>'+t(groupLabelKey(g))+'</option>').join('')+'</select></div>'
    +t('canvas.034')+fmt(inst.rot,0)+'"></div></div>'
    +'<div class="grid3" style="margin-top:10px">'
    +'<button class="btn" id="rotL">⟲ −90°</button><button class="btn" id="rotR">⟳ ＋90°</button>'
    +t('canvas.035')
    +t('canvas.036')
    +[0.1,0.5,1].map(s=>'<button data-step="'+s+'" class="'+(S.nudgeStep===s?'on':'')+'">'+s+' mm</button>').join('')+'</div></div>'
    +'<div class="nudge">'
    +t('canvas.037')
    +t('canvas.038')
    +t('canvas.039')
    +'<div class="grid3">'
    +t('canvas.040')
    +'<button class="btn" id="visBtn">'+(inst.visible?t('canvas.041'):t('canvas.042'))+'</button>'
    +t('canvas.043');
  // wire
  $$('#thickSeg button').forEach(b=>b.onclick=()=>{pushHistory();inst.thick=parseFloat(b.dataset.thick);refresh();toast(t('canvas.028')+inst.srcId+t('canvas.044')+inst.thick+' mm');});
  const num=(id,fn)=>{const el=$(id);el.addEventListener('change',()=>{const v=parseFloat(el.value);if(isNaN(v)){el.value=fmt(fn());return;}pushHistory();fn(v);refresh();});};
  num('#selX',v=>v===undefined?inst.x:inst.x=v);
  num('#selY',v=>v===undefined?inst.y:inst.y=v);
  num('#selZ',v=>v===undefined?inst.z:inst.z=v);
  num('#selRot',v=>v===undefined?inst.rot:inst.rot=((v%360)+360)%360);
  const zr=$('#selZRange');
  zr.addEventListener('pointerdown',()=>pushHistory());
  zr.addEventListener('input',()=>{inst.z=parseFloat(zr.value);$('#selZ').value=fmt(inst.z);draw();renderLayers();});
  $('#selGroup').onchange=e=>{pushHistory();inst.group=e.target.value;refresh();};
  $('#rotL').onclick=()=>{pushHistory();inst.rot=(inst.rot-90+360)%360;refresh();};
  $('#rotR').onclick=()=>{pushHistory();inst.rot=(inst.rot+90)%360;refresh();};
  $('#flipBtn').onclick=()=>{pushHistory();inst.flip=!inst.flip;refresh();};
  $$('#stepSeg button').forEach(b=>b.onclick=()=>{S.nudgeStep=parseFloat(b.dataset.step);renderSel();});
  $$('#selBody [data-nudge]').forEach(b=>b.onclick=()=>{
    pushHistory();const[dx,dy]=b.dataset.nudge.split(',').map(Number);
    inst.x=Math.round((inst.x+dx*S.nudgeStep)*100)/100;inst.y=Math.round((inst.y+dy*S.nudgeStep)*100)/100;refresh();
  });
  $('#dupBtn').onclick=()=>{pushHistory();const c=JSON.parse(JSON.stringify(inst));c.uid=S.uidSeq++;c.x+=6;c.y-=6;S.instances.push(c);S.selectedUid=c.uid;refresh();toast(t('canvas.045')+inst.srcId);};
  $('#visBtn').onclick=()=>{pushHistory();inst.visible=!inst.visible;refresh();};
  $('#delBtn').onclick=()=>{pushHistory();S.instances=S.instances.filter(i=>i.uid!==inst.uid);if(S.auxForUid===inst.uid){S.auxLines=[];S.selectedAuxId=null;S.auxForUid=null;S.springSlots=[];S.selectedSpringId=null;S.cutouts=[];S.selectedCutoutId=null;S.machines=[];S.selectedMachineId=null;}S.rollers=S.rollers.filter(r=>r.uid!==inst.uid);if(!S.rollers.some(r=>r.id===S.selectedRollerId))S.selectedRollerId=S.rollers.length?S.rollers[S.rollers.length-1].id:null;S.selectedUid=S.instances.length?S.instances[S.instances.length-1].uid:null;refresh();toast(t('canvas.046')+inst.srcId);};
}
export function syncSelInputs(){
  const inst=sel();if(!inst)return;
  const x=$('#selX'),y=$('#selY');
  if(x)x.value=fmt(inst.x); if(y)y.value=fmt(inst.y);
}

/* ---------- layers ---------- */
export function renderLayers(){
  $('#layerCnt').textContent=S.instances.length?S.instances.length+t('canvas.047'):'';
  const list=$('#layerList');
  if(!S.instances.length){list.innerHTML=t('canvas.048');return;}
  list.innerHTML=S.instances.slice().reverse().map(inst=>{
    const idx=S.instances.indexOf(inst);
    return '<div class="layer'+(inst.uid===S.selectedUid?' sel':'')+(inst.visible?'':' hidden-plate')+'" data-layer="'+inst.uid+'" role="button" tabindex="0">'
      +'<div><div class="lid">'+(inst.isJig?escapeHTML(inst.jigName||t('canvas.003')):t('canvas.028')+escapeHTML(inst.srcId))+' <span style="color:var(--mut);font-weight:500;font-size:11.5px">'+escapeHTML(t(groupLabelKey(inst.group)))+'</span></div>'
      +'<div class="lmeta">Z '+fmt(inst.z,1)+' ・ '+inst.holes.length+t('canvas.049')
      +'<span class="sp"></span><span class="thick-tag'+(inst.thick===3?' t3':'')+'">'+inst.thick+'mm</span>'
      +'<button class="mini" data-eye="'+inst.uid+t('canvas.050')+(inst.visible?'👁':'—')+'</button>'
      +'<button class="mini" data-up="'+idx+t('canvas.051')+(idx===S.instances.length-1?'disabled style="opacity:.3"':'')+'>↑</button>'
      +'<button class="mini" data-down="'+idx+t('canvas.052')+(idx===0?'disabled style="opacity:.3"':'')+'>↓</button></div>';
  }).join('');
  $$('#layerList [data-layer]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    S.selectedUid=parseInt(el.dataset.layer);refresh();
  });
  $$('#layerList [data-eye]').forEach(b=>b.onclick=()=>{pushHistory();const i=S.instances.find(x=>x.uid==b.dataset.eye);i.visible=!i.visible;refresh();});
  $$('#layerList [data-up]').forEach(b=>b.onclick=()=>{const i=parseInt(b.dataset.up);if(i>=S.instances.length-1)return;pushHistory();[S.instances[i],S.instances[i+1]]=[S.instances[i+1],S.instances[i]];refresh();});
  $$('#layerList [data-down]').forEach(b=>b.onclick=()=>{const i=parseInt(b.dataset.down);if(i<=0)return;pushHistory();[S.instances[i],S.instances[i-1]]=[S.instances[i-1],S.instances[i]];refresh();});
}
export function refresh(){renderSel();renderLayers();draw();syncUndoBtns();renderAuxUI();renderSpringUI();renderCutoutUI();renderMachineUI();renderSetUI();renderRollerUI();renderMeasureUI();renderProjectMeta();}

hooks.refresh = refresh;

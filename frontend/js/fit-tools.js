// Open Jig Studio — roller test-fit and ruler measurement.
// Rollers sit on plate screw holes for fit checking only: they are drawn on
// the 2D canvas and in the 3D view (rollers3d.js) but never cut or exported to STL.
// Measurements are world-mm points, persisted in .jig.json.
import { CV } from './app.js';
import { W2S, canvas, ctx, drawPill, refresh } from './canvas2d.js';
import { nearestChassisAnchor } from './chassis.js';
import { nearestHole } from './guide-lines.js';
import { $, $$, clamp, D2R, escapeHTML, fmt, isTypingTarget, pushHistory, S, toast, xform, FRAME_W, FRAME_H } from './state.js';
import { t } from './i18n.js';

export const ROLLER_SIZES=[8,9,12,13,17,19]; // also the size buttons in index.html (#rollerSizeSeg)
export const ROLLER_LIFT=30; // mm, the most a spacer holds a roller off its plate
export const ROLLER_COLORS={8:'#7fb069',9:'#4da3a2',12:'#5b8e7d',13:'#e0a458',17:'#c1666b',19:'#7d6ba8'};

/* ---------- rollers ---------- */
export function rollerInst(r){return S.instances.find(i=>i.uid===r.uid)||null;}
export function rollerWorld(r){
  const inst=rollerInst(r);
  if(!inst||!inst.holes[r.holeIdx])return null;
  const h=inst.holes[r.holeIdx];
  return xform(inst,[h[0],h[1]]);
}
export function selRoller(){return S.rollers.find(r=>r.id===S.selectedRollerId)||null;}
export function rollerWarnings(r){
  const w=rollerWorld(r);if(!w)return[];
  const rad=r.dia/2,warns=[];
  if(Math.abs(w[0])+rad>FRAME_W/2||Math.abs(w[1])+rad>FRAME_H/2)
    warns.push(t('fit.001'));
  for(const o of S.rollers){
    if(o.id===r.id)continue;
    const ow=rollerWorld(o);if(!ow)continue;
    if(Math.hypot(w[0]-ow[0],w[1]-ow[1])<rad+o.dia/2-0.01){
      warns.push(t('fit.002'));break;
    }
  }
  return warns;
}
export function nearestHoleAny(worldPt,maxPx){
  let best=null;
  for(const inst of S.instances){
    if(!inst.visible)continue;
    const hit=nearestHole(inst,worldPt,maxPx);
    if(hit&&(!best||hit.d<best.d))best={...hit,uid:inst.uid,inst};
  }
  return best;
}
export function hitRoller(x,y){
  for(let i=S.rollers.length-1;i>=0;i--){
    const r=S.rollers[i],w=rollerWorld(r);if(!w)continue;
    const inst=rollerInst(r);if(inst&&!inst.visible)continue;
    const c=W2S(w),rad=Math.max(r.dia/2*S.view.scale,14);
    if(Math.hypot(x-c[0],y-c[1])<=rad)return r;
  }
  return null;
}
export function placeRoller(hit){
  const existing=S.rollers.find(r=>r.uid===hit.uid&&r.holeIdx===hit.idx);
  if(existing){
    S.selectedRollerId=existing.id;refresh();
    toast(t('fit.003', { 0: existing.dia }));
    return existing;
  }
  pushHistory();
  const r={id:S.rollerSeq++,uid:hit.uid,holeIdx:hit.idx,dia:S.rollerSize},last=S.rollers.at(-1);
  if(last?.side)r.side=last.side;if(last?.lift)r.lift=last.lift; // set up like the one before
  S.rollers.push(r);S.selectedRollerId=r.id;
  refresh();
  toast(t('fit.004', { 0: r.dia }));
  return r;
}
export function deleteRoller(id){
  if(!S.rollers.some(r=>r.id===id))return false;
  pushHistory();
  S.rollers=S.rollers.filter(r=>r.id!==id);
  if(S.selectedRollerId===id)S.selectedRollerId=S.rollers.length?S.rollers[S.rollers.length-1].id:null;
  refresh();toast(t('fit.005'));
  return true;
}
export function renderRollerUI(){
  const list=$('#rollerList'),stats=$('#rollerStats');
  if(!list||!stats)return;
  $$('#rollerSizeSeg button').forEach(b=>{
    const dia=parseFloat(b.dataset.rollerSize);
    const sel=selRoller();
    b.classList.toggle('on',sel?sel.dia===dia:S.rollerSize===dia);
  });
  if(!S.rollers.length){
    list.innerHTML=stats.innerHTML='';
  }else{
    list.innerHTML=S.rollers.map((r,i)=>{
      const inst=rollerInst(r),w=rollerWorld(r),warns=rollerWarnings(r);
      const where=inst?t('canvas.028')+escapeHTML(inst.srcId)+t('fit.007')+(r.holeIdx+1):t('fit.008');
      const pos=w?'('+fmt(w[0],1)+', '+fmt(w[1],1)+')':'';
      return '<button class="aux-row'+(r.id===S.selectedRollerId?' sel':'')+'" data-roller="'+r.id+'">'
        +'<span class="aid">R'+(i+1)+'</span>'
        +'<span class="ameta">Ø'+r.dia+' mm ・ '+where+' ・ '+pos
        +(warns.length?' <span class="fit-warn">⚠ '+escapeHTML(warns.join(t('punct.clauseSep')))+'</span>':'')
        +'</span><span class="sp"></span>'
        +'<span class="aux-badge">'+(r.id===S.selectedRollerId?t('fit.009'):t('fit.010'))+'</span></button>';
    }).join('');
    $$('#rollerList [data-roller]').forEach(b=>b.onclick=()=>{
      S.selectedRollerId=parseInt(b.dataset.roller);refresh();
    });
    const warnCount=S.rollers.filter(r=>rollerWarnings(r).length).length;
    stats.innerHTML=
      '<div class="jig-stat"><div class="k">'+t('fit.011')+'</div><div class="v">'+S.rollers.length+'</div></div>'
      +'<div class="jig-stat'+(warnCount?' warn-stat':'')+'"><div class="k">'+t('fit.012')+'</div><div class="v">'
      +(warnCount?t('fit.013', { 0: warnCount }):t('fit.014'))
      +'</div></div>';
  }
  const now=selRoller();$('#rollerSet').hidden=!now;
  if(now){$$('#rollerSide button').forEach(b=>{const on=b.dataset.rollerSide===(now.side||'top');b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});$('#rollerLift').value=fmt(now.lift||0);}
  $('#rollerActions').hidden=!S.rollers.length;
  $('#rollerDelete').disabled=!selRoller();
}

function drawOneRoller(centerWorld,dia,opts={}){
  const c=W2S(centerWorld),rad=dia/2*S.view.scale;
  const col=opts.warn?'#d43d2a':(ROLLER_COLORS[dia]||'#888');
  ctx.save();
  if(opts.ghost)ctx.globalAlpha=0.55;
  ctx.beginPath();ctx.arc(c[0],c[1],rad,0,Math.PI*2);
  ctx.fillStyle=col+'33';ctx.fill();
  ctx.lineWidth=opts.selected?3.2:2.2;ctx.strokeStyle=col;ctx.stroke();
  ctx.beginPath();ctx.arc(c[0],c[1],Math.max(rad*0.72,3),0,Math.PI*2);
  ctx.lineWidth=1.2;ctx.globalAlpha*=(opts.ghost?1:0.75);ctx.stroke();
  ctx.globalAlpha=opts.ghost?0.55:1;
  // bearing centre
  ctx.beginPath();ctx.arc(c[0],c[1],Math.max(2.2*S.view.scale,3),0,Math.PI*2);
  ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=col;ctx.lineWidth=1.6;ctx.stroke();
  ctx.beginPath();ctx.moveTo(c[0]-5,c[1]);ctx.lineTo(c[0]+5,c[1]);
  ctx.moveTo(c[0],c[1]-5);ctx.lineTo(c[0],c[1]+5);ctx.stroke();
  // size label
  const label='Ø'+dia;
  drawPill(label,c[0],c[1]-rad-12,opts.warn?'#d43d2a':CV.labelBg,{font:'700 11px "IBM Plex Mono",monospace',pad:12,h:18});
  ctx.restore();
}
export function drawRollers(){
  for(const r of S.rollers){
    const inst=rollerInst(r);
    if(inst&&!inst.visible)continue;
    let w=rollerWorld(r);if(!w)continue;
    if(S.drag&&S.drag.type==='roller'&&S.drag.id===r.id&&S.drag.cur)w=S.drag.cur;
    drawOneRoller(w,r.dia,{selected:r.id===S.selectedRollerId,warn:rollerWarnings(r).length>0});
  }
  if(S.tool==='roller'&&S.rollerHover&&!(S.drag&&S.drag.type==='roller')){
    drawOneRoller(S.rollerHover.world,S.rollerSize,{ghost:true});
  }
}

/* ---------- ruler ---------- */
export function measureStats(pts){
  const d=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
  const segAng=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])/D2R;
  const out={ab:pts.length>=2?d(pts[0],pts[1]):null,
             bc:pts.length>=3?d(pts[1],pts[2]):null,
             angAB:pts.length>=2?segAng(pts[0],pts[1]):null,
             angBC:pts.length>=3?segAng(pts[1],pts[2]):null,
             angle:null};
  if(pts.length>=3){
    const v1=[pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]];
    const v2=[pts[2][0]-pts[1][0],pts[2][1]-pts[1][1]];
    const l1=Math.hypot(...v1)||1,l2=Math.hypot(...v2)||1;
    out.angle=Math.acos(clamp((v1[0]*v2[0]+v1[1]*v2[1])/(l1*l2),-1,1))/D2R;
  }
  return out;
}
export function snapMeasurePoint(worldPt){
  if(!S.snapOn)return{pt:[Math.round(worldPt[0]*10)/10,Math.round(worldPt[1]*10)/10],kind:null};
  const hole=nearestHoleAny(worldPt,26),anchor=nearestChassisAnchor(worldPt,26);
  if(anchor&&(!hole||anchor.d<hole.d))return{pt:anchor.pt,kind:'chassis'};
  if(hole)return{pt:hole.world.slice(),kind:'hole'};
  // plate corners (outline vertices), plate centres, origin
  let best=null;
  const consider=(pt,kind)=>{
    const sp=W2S(pt),tp=W2S(worldPt);
    const d=Math.hypot(sp[0]-tp[0],sp[1]-tp[1]);
    if(d<=20&&(!best||d<best.d))best={pt:pt.slice(),kind,d};
  };
  consider([0,0],'origin');
  for(const inst of S.instances){
    if(!inst.visible)continue;
    consider([inst.x,inst.y],'centre');
    for(const p of inst.outline)consider(xform(inst,p),'corner');
  }
  if(best)return best;
  return{pt:[Math.round(worldPt[0]*10)/10,Math.round(worldPt[1]*10)/10],kind:null};
}
export function finishMeasure(){
  if(S.measureDraft.length<2)return false;
  pushHistory();
  const m={id:S.measureSeq++,pts:S.measureDraft.map(p=>p.slice())};
  S.measures.push(m);S.selectedMeasureId=m.id;S.measureDraft=[];S.measureHover=null;
  refresh();
  const st=measureStats(m.pts);
  toast(t('fit.017', { 0: fmt(st.ab,2), 1: (st.angle!==null?t('fit.anglePart',{0:fmt(st.angle,1)}):'') }));
  return true;
}
export function deleteMeasure(id){
  if(!S.measures.some(m=>m.id===id))return false;
  pushHistory();
  S.measures=S.measures.filter(m=>m.id!==id);
  if(S.selectedMeasureId===id)S.selectedMeasureId=S.measures.length?S.measures[S.measures.length-1].id:null;
  refresh();toast(t('fit.018'));
  return true;
}
export function renderMeasureUI(){
  const list=$('#measureList'),live=$('#measureLive');
  if(!list||!live)return;
  const draft=S.measureDraft;
  if(draft.length){
    const pts=S.measureHover?draft.concat([S.measureHover]):draft;
    const st=measureStats(pts);
    live.innerHTML=
      '<div class="jig-stat"><div class="k">'+t('fit.019')+'</div><div class="v">'
      +t('fit.020', { 0: draft.length })+'</div></div>'
      +'<div class="jig-stat"><div class="k">'+t('fit.021')+'</div><div class="v">'
      +(st.ab!==null?fmt(st.ab,2)+' mm':'—')
      +(st.bc!==null?' / '+fmt(st.bc,2)+' mm':'')
      +(st.angle!==null?' / '+fmt(st.angle,1)+'°':'')+'</div></div>';
  }else live.innerHTML='';
  if(!S.measures.length){
    list.innerHTML='';
  }else{
    list.innerHTML=S.measures.map((m,i)=>{
      const st=measureStats(m.pts);
      const txt=st.angle!==null
        ?'AB '+fmt(st.ab,2)+' mm ・ BC '+fmt(st.bc,2)+' mm ・ '+t('fit.023')+fmt(st.angle,1)+'°'
          +' ・ AB '+fmt(st.angAB,1)+'° / BC '+fmt(st.angBC,1)+'° '+t('fit.024')
        :'AB '+fmt(st.ab,2)+' mm ・ '+fmt(st.angAB,1)+'° '+t('fit.024');
      return '<div class="aux-row'+(m.id===S.selectedMeasureId?' sel':'')+'" data-measure="'+m.id+'" role="button" tabindex="0">'
        +'<span class="aid">M'+(i+1)+'</span><span class="ameta">'+escapeHTML(txt)+'</span>'
        +'<span class="sp"></span>'
        +'<button class="mini" data-measure-del="'+m.id+'" aria-label="'+t('fit.025')+'">✕</button></div>';
    }).join('');
    $$('#measureList [data-measure]').forEach(el=>el.onclick=e=>{
      if(e.target.closest('[data-measure-del]'))return;
      S.selectedMeasureId=parseInt(el.dataset.measure);refresh();
    });
    $$('#measureList [data-measure-del]').forEach(b=>b.onclick=()=>deleteMeasure(parseInt(b.dataset.measureDel)));
  }
  $('#measureActions').hidden=!S.measureDraft.length;
  $('#measureFinish').disabled=S.measureDraft.length!==2;
  $('#measureClear').hidden=!S.measures.length;
}
function drawMeasurePts(pts,selected,draft){
  if(!pts.length)return;
  const sp=pts.map(p=>W2S(p));
  ctx.save();
  ctx.strokeStyle=draft?'#e07b39':(selected?'#d43d2a':'#b5651d');
  ctx.lineWidth=selected||draft?2.4:1.8;
  if(draft)ctx.setLineDash([6,4]);
  ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);
  sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.stroke();
  ctx.setLineDash([]);
  const names=['A','B','C'];
  sp.forEach((p,i)=>{
    ctx.beginPath();ctx.arc(p[0],p[1],6,0,Math.PI*2);
    ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#b5651d';ctx.lineWidth=2;ctx.stroke();
    ctx.fillStyle='#b5651d';ctx.font='900 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
    ctx.fillText(names[i]||'',p[0],p[1]-11);
  });
  const st=measureStats(pts);
  const label=(a,b,txt)=>{
    if(txt===null)return;
    drawPill(txt,(a[0]+b[0])/2,(a[1]+b[1])/2-12.5,CV.labelBg,{pad:14,h:19});
  };
  if(sp.length>=2)label(sp[0],sp[1],fmt(st.ab,2)+' mm');
  if(sp.length>=3){
    label(sp[1],sp[2],fmt(st.bc,2)+' mm');
    drawPill('∠B '+fmt(st.angle,1)+'°',sp[1][0],sp[1][1]+21.5,'#b5651d',{pad:14,h:19});
  }
  ctx.restore();
}
export function drawMeasures(){
  for(const m of S.measures)drawMeasurePts(m.pts,m.id===S.selectedMeasureId,false);
  if(S.measureDraft.length){
    const pts=S.measureHover?S.measureDraft.concat([S.measureHover]):S.measureDraft;
    drawMeasurePts(pts,false,true);
  }
}
export function drawFitTools(){drawRollers();drawMeasures();}

/* ---------- keyboard ---------- */

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initFitTools(){
  $$('#rollerSide button').forEach(b=>b.onclick=()=>{const r=selRoller();if(!r||b.dataset.rollerSide===(r.side||'top'))return;pushHistory();if(b.dataset.rollerSide==='bottom')r.side='bottom';else delete r.side;refresh();});
  $('#rollerLift').onchange=e=>{const r=selRoller(),v=clamp(Math.round((parseFloat(e.target.value)||0)*10)/10,0,ROLLER_LIFT);if(!r||v===(r.lift||0)){renderRollerUI();return;}pushHistory();if(v)r.lift=v;else delete r.lift;refresh();};
  $$('#rollerSizeSeg button').forEach(b=>b.onclick=()=>{
    const dia=parseFloat(b.dataset.rollerSize);
    S.rollerSize=dia;
    const sel=selRoller();
    if(sel&&sel.dia!==dia){pushHistory();sel.dia=dia;toast(t('fit.015', { 0: dia }));}
    refresh();
  });
  $('#rollerDelete').onclick=()=>{const r=selRoller();if(r)deleteRoller(r.id);};
  $('#rollerClear').onclick=()=>{
    if(!S.rollers.length)return;
    pushHistory();S.rollers=[];S.selectedRollerId=null;refresh();
    toast(t('fit.016'));
  };
  $('#measureFinish').onclick=()=>finishMeasure();
  $('#measureCancel').onclick=()=>{S.measureDraft=[];S.measureHover=null;refresh();};
  $('#measureClear').onclick=()=>{
    if(!S.measures.length&&!S.measureDraft.length)return;
    pushHistory();S.measures=[];S.selectedMeasureId=null;S.measureDraft=[];S.measureHover=null;refresh();
    toast(t('fit.026'));
  };
  document.addEventListener('keydown',e=>{
    if(S.modalOpen)return;
    const typing=isTypingTarget(e.target);
    if(e.key==='Escape'&&S.tool==='ruler'&&S.measureDraft.length){
      S.measureDraft=[];S.measureHover=null;refresh();return;
    }
    if(typing)return;
    if(e.key==='Enter'&&S.tool==='ruler'&&S.measureDraft.length===2){e.preventDefault();finishMeasure();return;}
    if(e.key!=='Delete'&&e.key!=='Backspace')return;
    if(S.tool==='roller'){const r=selRoller();if(r){e.preventDefault();deleteRoller(r.id);}}
    else if(S.tool==='ruler'&&S.selectedMeasureId!==null){e.preventDefault();deleteMeasure(S.selectedMeasureId);}
  });
}

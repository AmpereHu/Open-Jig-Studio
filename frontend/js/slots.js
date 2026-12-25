// Open Jig Studio — spring slots, polygon cutouts, drill holes and chamfer notes.
import { CV } from './app.js';
import { W2S, ctx, draw, drawItemPill, refresh } from './canvas2d.js';
import { openingsDone, recordStep } from './diff.js';
import { missingChassisHoles } from './chassis-align.js';
import { chassisShown } from './chassis.js';
import { cloneJSON, drilledHoles, holeInSlot, mergeOpening, pointInPolyInclusive, polyEdgeDist, polyInsidePoly, polyMinDist, polygonIntersectionLoops, replaceSlots, OPENING_TOUCH } from './geometry.js';
import { auxInst, defaultJigName, designPreview, ensureAuxTarget, planNewHoles, renderToolHint, setCutMode, setHoleDeleting, setTool } from './guide-lines.js';
import { closePanels, syncItemPane } from './layout.js';
import { renderToolBar } from './tool-bar.js';
import { $, $$, COMPACT, D2R, S, bboxOf, centroid, clamp, escapeHTML, fmt, isTypingTarget, noteHTML, pointInPoly, polyArea, pushHistory, sel, toast, xform } from './state.js';
import { listJoin, t } from './i18n.js';

export function springShapeLabel(shape){return shape==='trap'?t('slots.042'):shape==='round'?t('slots.043'):t('slots.044');}
export function selSpring(){return S.springSlots.find(q=>q.id===S.selectedSpringId)||null;}
export function springSlotPoly(slot,mirrorSide=false){
  const len=Math.max(0.5,slot.len||8),wid=Math.max(0.5,slot.wid||5);
  let pts;
  if(slot.shape==='trap'){
    const len2=Math.max(0.5,slot.len2||len);
    pts=[[-len/2,wid/2],[len/2,wid/2],[len2/2,-wid/2],[-len2/2,-wid/2]];
  }else if(slot.shape==='round'){
    const r=clamp(slot.radius??wid/2,0,Math.min(len,wid)/2);
    if(r<0.05){pts=[[-len/2,-wid/2],[len/2,-wid/2],[len/2,wid/2],[-len/2,wid/2]];}
    else{
      pts=[];
      const corners=[[len/2-r,wid/2-r,0],[-len/2+r,wid/2-r,90],[-len/2+r,-wid/2+r,180],[len/2-r,-wid/2+r,270]];
      corners.forEach(([ccx,ccy,a0])=>{
        for(let i=0;i<=5;i++){
          const a=(a0+i*18)*D2R;
          pts.push([ccx+Math.cos(a)*r,ccy+Math.sin(a)*r]);
        }
      });
    }
  }else{
    pts=[[-len/2,-wid/2],[len/2,-wid/2],[len/2,wid/2],[-len/2,wid/2]];
  }
  const ang=(slot.angle||0)*D2R,cos=Math.cos(ang),sin=Math.sin(ang);
  let out=pts.map(([x,y])=>[slot.cx+x*cos-y*sin,slot.cy+x*sin+y*cos]);
  if(mirrorSide)out=out.map(([x,y])=>[-x,y]).reverse();
  return out.map(([x,y])=>[Math.round(x*1000)/1000,Math.round(y*1000)/1000]);
}
export function springSlotPolys(slot){
  const polys=[springSlotPoly(slot,false)];
  if(slot.mirror&&Math.abs(slot.cx)>0.01)polys.push(springSlotPoly(slot,true));
  return polys;
}
export function springEffective(inst){
  if(S.auxLines.length&&auxInst()===inst){
    const p=designPreview();
    if(p&&p.pieces.length)return{outline:p.outline,pieces:p.pieces.map(q=>q.outline),
      slots:p.keptSlots,holes:p.keptHoles,preview:true};
  }
  return{outline:inst.outline,slots:inst.slots,holes:inst.holes,preview:false};
}
// A design cut can keep several pieces: check an item against the piece it sits in.
export function effOutline(eff,x,y){
  if(!eff.pieces||eff.pieces.length<2)return eff.outline;
  return eff.pieces.find(o=>pointInPolyInclusive(x,y,o,1e-7))||eff.outline;
}
/* Outline, merge and wall checks shared by spring slots and cutouts. An opening that overlaps
   existing holes or slots is merged with them (mergeOpening); one that only touches them cannot
   be meshed and is an error. */
export function checkOpening(poly,outline,eff,add,st){
  if(!polyInsidePoly(poly,outline)){add(st.errors,t('slots.045'));return{poly,holes:[],slots:[]};}
  if(polyMinDist(poly,outline)<OPENING_TOUCH){add(st.errors,t('slots.107'));return{poly,holes:[],slots:[]};}
  const holes=eff.holes||[],slots=eff.slots||[];
  const m=mergeOpening(poly,holes,slots);
  if(m.touch)add(st.errors,t('slots.102'));
  if(m.island)add(st.errors,t('slots.103'));
  if(m.failed)add(st.errors,t('slots.106'));
  if(m.holes.length||m.slots.length){
    add(st.notes,t('slots.104'));
    if(!polyInsidePoly(m.poly,outline))add(st.errors,t('slots.045'));
    else if(polyMinDist(m.poly,outline)<OPENING_TOUCH)add(st.errors,t('slots.107'));
  }
  if(polyMinDist(m.poly,outline)<0.8)add(st.warns,t('slots.046'));
  slots.forEach((sl,i)=>{if(!m.slots.includes(i)&&polyMinDist(m.poly,sl)<0.8)add(st.warns,t('slots.048'));});
  holes.forEach((h,i)=>{if(!m.holes.includes(i)&&polyEdgeDist(h[0],h[1],m.poly)<h[2]+0.8)add(st.warns,t('slots.050'));});
  return m;
}
// Bake one opening into checkSlots, merged with what it overlaps; pushPoly(poly, mergedSlots).
export function bakeOpening(poly,holes,checkSlots,pushPoly){
  const m=mergeOpening(poly,holes,checkSlots),merged=m.slots.map(i=>checkSlots[i]);
  replaceSlots(checkSlots,merged,m.poly);
  pushPoly(m.poly,merged);
}
// The openings that wait to be applied. The checks below compare an opening with the others of such a set.
export function pendingDesign(){return{springs:S.springSlots,cutouts:S.cutouts,marks:S.marks};}
export function springSlotStatus(inst,slot,eff,pend=pendingDesign()){
  const st={errors:[],warns:[],notes:[],polys:springSlotPolys(slot),cuts:[]};
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  const overlap=(a,b)=>polygonIntersectionLoops(a,b).some(l=>Math.abs(polyArea(l))>0.05);
  st.polys.forEach(poly=>{
    st.cuts.push(checkOpening(poly,effOutline(eff,...centroid(poly)),eff,add,st));
    pend.springs.forEach(other=>{
      if(other.id===slot.id)return;
      springSlotPolys(other).forEach(op=>{if(overlap(poly,op))add(st.errors,t('slots.051'));});
    });
  });
  if(st.polys.length===2&&overlap(st.polys[0],st.polys[1]))add(st.errors,t('slots.052'));
  st.ok=!st.errors.length;
  return st;
}
// Each of these puts the openings that fit into the plate and returns the others.
function bakeSprings(inst,eff,pend,pushPoly){
  const checkSlots=(eff.slots||[]).slice();
  return pend.springs.filter(slot=>{
    const st=springSlotStatus(inst,slot,{...eff,slots:checkSlots},pend);
    if(st.ok)st.polys.forEach(poly=>bakeOpening(poly,eff.holes||[],checkSlots,pushPoly));
    return!st.ok;
  });
}
export function addSpringSlot(shape){
  if(!sel()){toast(t('guide.067'));return;}
  setHoleDeleting(false);
  pushHistory();
  const inst=ensureAuxTarget(true);
  const bb=bboxOf(inst.outline),n=S.springSlots.length;
  const base={id:S.springSeq++,shape,cy:Math.round(((bb.y0+bb.y1)/2-1.6)*10)/10,
    angle:0,mirror:true,datumIdx:null,radius:2};
  if(shape==='trap')Object.assign(base,{cx:10.5+n*1.5,len:8,len2:10,wid:5});
  else if(shape==='round')Object.assign(base,{cx:10.5+n*1.5,len:11,len2:11,wid:5,radius:2.5});
  else Object.assign(base,{cx:10.5+n*1.5,len:10,len2:10,wid:5});
  S.springSlots.push(base);pickOpening('spring',base.id);
  refresh();
  toast(t('slots.060')+springShapeLabel(shape)+t('slots.061'));
}
/* Each kind of opening has its own selected item. A compact screen has room for the settings of one:
   the kind added or picked last, or else the first that has an item. Its row gets the class "focus". */
const OPENING_SEL={spring:'selectedSpringId',cutout:'selectedCutoutId',mark:'selectedMarkId'};
export function pickOpening(kind,id){S[OPENING_SEL[kind]]=id;S.openingKind=kind;}
function focusKind(){
  const has=kind=>S[OPENING_SEL[kind]]!==null;
  return S.openingKind&&has(S.openingKind)?S.openingKind:Object.keys(OPENING_SEL).find(has)||'';
}
// Classes of a row in the lists of openings.
function rowClass(kind,id,ok){
  const on=id===S[OPENING_SEL[kind]];
  return 'aux-row'+(on?' sel':'')+(on&&kind===focusKind()?' focus':'')+(ok?'':' bad');
}
export function renderSpringUI(){
  const list=$('#springList'),stats=$('#springStats'),edit=$('#springEdit');
  const inst=auxInst(),slot=inst&&selSpring();
  edit.style.display=slot?'':'none';
  if(!inst||!S.springSlots.length){list.innerHTML=stats.innerHTML='';return;}
  const eff=springEffective(inst);
  const statuses=S.springSlots.map(q=>springSlotStatus(inst,q,eff));
  list.innerHTML=S.springSlots.map((q,i)=>{
    const st=statuses[i];
    const dims=q.shape==='trap'
      ?fmt(q.len,1)+'/'+fmt(q.len2,1)+' × '+fmt(q.wid,1)+' mm'
      :fmt(q.len,1)+' × '+fmt(q.wid,1)+' mm';
    return '<button class="'+rowClass('spring',q.id,st.ok)+'" data-spring="'+q.id+'">'
      +'<span class="aid">S'+(i+1)+'</span>'
      +'<span class="ameta"><b>'+springShapeLabel(q.shape)+'</b> '+dims
      +t('slots.066')+fmt(q.cx,1)+', '+fmt(q.cy,1)+')'
      +(q.mirror?t('slots.067')+fmt(Math.abs(q.cx)*2,1)+'mm':t('slots.068'))
      +(q.angle?t('punct.sep')+fmt(q.angle,1)+'°':'')+t('punct.sep')
      +(st.ok?(st.warns.length?t('slots.069'):t('slots.070'))+(st.notes.length?t('slots.105'):''):'✕ '+escapeHTML(st.errors[0]||t('slots.071')))+'</span></button>';
  }).join('');
  $$('#springList [data-spring]').forEach(b=>b.onclick=()=>{
    pickOpening('spring',parseInt(b.dataset.spring));renderOpenings();draw();
  });
  if(slot){
    $$('#springShapeSeg button').forEach(b=>b.classList.toggle('on',b.dataset.springShape===slot.shape));
    $('#springLenLabel').textContent=slot.shape==='trap'?t('slots.072'):t('slots.073');
    $('#springLen2Wrap').style.display=slot.shape==='trap'?'flex':'none';
    $('#springRadiusWrap').style.display=slot.shape==='round'?'flex':'none';
    $('#springSpacingWrap').style.display=slot.mirror?'flex':'none';
    const setVal=(id,v)=>{const el=$(id);if(el&&document.activeElement!==el)el.value=v;};
    setVal('#springLen',fmt(slot.len,1));setVal('#springLen2',fmt(slot.len2,1));
    setVal('#springWid',fmt(slot.wid,1));setVal('#springRadius',fmt(slot.radius,1));
    setVal('#springCx',fmt(slot.cx,1));setVal('#springCy',fmt(slot.cy,1));
    setVal('#springAngle',fmt(slot.angle,1));
    setVal('#springSpacing',fmt(Math.abs(slot.cx)*2,1));
    const mir=$('#springMirror');
    mir.textContent=t('slots.074')+(slot.mirror?t('guide.073'):t('guide.074'));
    mir.classList.toggle('on',!!slot.mirror);
    const datumSel=$('#springDatum');
    if(datumSel.dataset.uid!==String(inst.uid)||datumSel.dataset.count!==String(inst.holes.length)){
      datumSel.dataset.uid=String(inst.uid);datumSel.dataset.count=String(inst.holes.length);
      datumSel.innerHTML='<option value="">'+t('slots.075')+'</option>'+inst.holes.map((h,i)=>
        '<option value="'+i+'">'+t('slots.076')+(i+1)+t('punct.open')+fmt(h[0],1)+', '+fmt(h[1],1)+t('punct.close')+'</option>').join('');
    }
    if(document.activeElement!==datumSel)
      datumSel.value=(slot.datumIdx===null||slot.datumIdx===undefined)?'':String(slot.datumIdx);
    const dh=(slot.datumIdx!==null&&slot.datumIdx!==undefined)?inst.holes[slot.datumIdx]:null;
    $('#springDatumInfo').textContent=dh
      ?t('guide.047')+(slot.datumIdx+1)+t('punct.open')+fmt(dh[0])+', '+fmt(dh[1])+t('slots.077')
        +fmt(Math.hypot(slot.cx-dh[0],slot.cy-dh[1]),2)+' mm'+t('punct.open')+'Δx '+fmt(slot.cx-dh[0],1)+t('punct.comma')+'Δy '+fmt(slot.cy-dh[1],1)+t('punct.close')
      :t('slots.078');
  }
  // what the rows have no room for: every reason, not only the first
  const bad=statuses.filter(st=>!st.ok),all=key=>listJoin([...new Set(statuses.flatMap(st=>st[key]))]);
  const text=bad.length?bad.length+t('slots.083')+all('errors'):all('warns')?t('slots.084')+all('warns'):all('notes');
  stats.innerHTML=text?'<p class="note'+(bad.length?' bad':'')+'">'+escapeHTML(text)+(eff.preview?t('slots.086'):'')+'</p>':'';
}
// Dashed outline of the opening a pending item becomes once merged with existing holes/slots.
function drawMergedOpening(inst,poly,color){
  const sp=poly.map(p=>W2S(xform(inst,p)));
  ctx.save();ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
  ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();ctx.stroke();
  ctx.restore();
}
const isMerged=m=>!!m&&m.holes.length+m.slots.length>0;
export function drawSpringSlots(){
  const inst=auxInst();
  if(!inst||!inst.visible||!S.springSlots.length)return;
  const eff=springEffective(inst);
  S.springSlots.forEach((slot,idx)=>{
    const selected=slot.id===S.selectedSpringId;
    const st=springSlotStatus(inst,slot,eff);
    if(st.ok)st.cuts.filter(isMerged).forEach(m=>drawMergedOpening(inst,m.poly,CV.removeInk));
    springSlotPolys(slot).forEach((poly,side)=>{
      const drawPoly=poly;
      const inside=polyInsidePoly(poly,effOutline(eff,...centroid(poly)));
      const sp=drawPoly.map(p=>W2S(xform(inst,p)));
      ctx.save();
      ctx.globalAlpha=S.tool==='cut'?1:0.75;
      ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);
      sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();
      ctx.fillStyle=inside?CV.removeFillStrong:CV.warnFill;
      ctx.fill();
      ctx.strokeStyle=inside?CV.removeInk:CV.warn;
      ctx.lineWidth=selected?2.8:2;
      if(side===1)ctx.setLineDash([6,4]);
      ctx.stroke();ctx.setLineDash([]);
      // centre cross
      const cen=centroid(drawPoly),cp=W2S(xform(inst,cen));
      ctx.beginPath();
      ctx.moveTo(cp[0]-7,cp[1]);ctx.lineTo(cp[0]+7,cp[1]);
      ctx.moveTo(cp[0],cp[1]-7);ctx.lineTo(cp[0],cp[1]+7);
      ctx.strokeStyle='rgba(255,255,255,.95)';ctx.lineWidth=2;ctx.stroke();
      if(selected&&side===0&&S.tool==='cut'){
        const text=(slot.shape==='trap'?t('slots.001'):slot.shape==='round'?t('slots.002'):t('slots.003'))+' '
          +(slot.shape==='trap'?fmt(slot.len,1)+'/'+fmt(slot.len2,1):fmt(slot.len,1))
          +'×'+fmt(slot.wid,1)+'mm'+(slot.mirror?t('slots.004'):'')+(inside?'':t('slots.005'));
        drawItemPill(inst,'spring',slot.id,{name:'S'+(idx+1),text,live:'('+fmt(slot.cx,1)+', '+fmt(slot.cy,1)+')',bad:!st.ok},
          cp[0],cp[1]-30,inside?CV.removeInk:CV.warn);
      }
      ctx.restore();
    });
  });
}

/* ---------- polygon cutouts ----------
   Pending cutouts live in plate-local mm (target = auxForUid), like spring slots, and bake into
   inst.slots. */
export function polyOverlapArea(a,b){
  return polygonIntersectionLoops(a,b).some(l=>Math.abs(polyArea(l))>0.05);
}
export function cutoutStatus(inst,cut,eff,pend=pendingDesign()){
  const st={errors:[],warns:[],notes:[],cut:null},poly=cut.pts;
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  if(!poly||poly.length<3||Math.abs(polyArea(poly))<1)add(st.errors,t('slots.094'));
  else{
    st.cut=checkOpening(poly,effOutline(eff,...centroid(poly)),eff,add,st);
    pend.cutouts.forEach(other=>{
      if(other.id!==cut.id&&polyOverlapArea(poly,other.pts))add(st.errors,t('slots.095'));
    });
    pend.springs.forEach(slot=>{
      springSlotPolys(slot).forEach(sp=>{
        if(polyOverlapArea(poly,sp))add(st.errors,t('slots.096'));
      });
    });
  }
  st.ok=!st.errors.length;
  return st;
}
function bakeCutouts(inst,eff,pend,pushPoly){
  const checkSlots=(eff.slots||[]).slice();
  return pend.cutouts.filter(cut=>{
    const st=cutoutStatus(inst,cut,{...eff,slots:checkSlots},pend);
    if(st.ok)bakeOpening(cloneJSON(cut.pts),eff.holes||[],checkSlots,pushPoly);
    return!st.ok;
  });
}
// Outlining a cutout works on the plate of the pending design, with the design tool.
function cutoutPickActive(){return S.cutoutPicking&&S.tool==='cut'&&S.cutMode==='design'&&!!auxInst();}
// Drop an outline whose tool, mode or plate was left, and show its bar only while picking.
export function syncCutoutBar(){
  if(S.cutoutPicking&&!cutoutPickActive()){S.cutoutPicking=false;S.cutoutDraft=[];}
  $('#cutoutBar').style.display=S.cutoutPicking?'':'none';
  $('#cutoutInfo').textContent=t('slots.012',{0:S.cutoutDraft.length});
  $('#cutoutFinish').disabled=S.cutoutDraft.length<3;
}
export function renderCutoutUI(){
  const list=$('#cutoutList'),inst=auxInst();
  syncCutoutBar();
  $('#cutoutStart').disabled=S.cutoutPicking;
  if(!inst||!S.cutouts.length){list.innerHTML='';return;}
  const eff=springEffective(inst);
  list.innerHTML=S.cutouts.map((cut,i)=>{
    const st=cutoutStatus(inst,cut,eff),bb=bboxOf(cut.pts);
    return '<div class="'+rowClass('cutout',cut.id,st.ok)+'" data-cutout-row="'+cut.id+'" role="button" tabindex="0">'
      +'<span class="aid" style="color:var(--cutout-ink)">C'+(i+1)+'</span>'
      +'<span class="ameta">'+cut.pts.length+t('slots.017')+t('punct.sep')+fmt(bb.w,1)+'×'+fmt(bb.h,1)+' mm'+t('punct.sep')
      +(st.ok?t('slots.018')+(st.notes.length?t('slots.105'):''):'⚠ '+listJoin(st.errors))+'</span><span class="sp"></span>'
      +'<button class="mini" data-cutout-del="'+cut.id+'" aria-label="'+t('slots.019')+'">✕</button></div>';
  }).join('');
  $$('#cutoutList [data-cutout-row]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    pickOpening('cutout',parseInt(el.dataset.cutoutRow));renderOpenings();draw();
  });
  $$('#cutoutList [data-cutout-del]').forEach(b=>b.onclick=()=>{
    pushHistory();
    S.cutouts=S.cutouts.filter(q=>q.id!==parseInt(b.dataset.cutoutDel));
    if(!S.cutouts.find(q=>q.id===S.selectedCutoutId))
      S.selectedCutoutId=S.cutouts.length?S.cutouts[S.cutouts.length-1].id:null;
    refresh();toast(t('slots.020'));
  });
}
function cancelCutout(){
  S.cutoutPicking=false;S.cutoutDraft=[];renderCutoutUI();renderToolHint();draw();
  toast(t('slots.022'));
}
function finishCutout(){
  if(S.cutoutDraft.length<3)return;
  pushHistory();
  const cut={id:S.cutoutSeq++,pts:S.cutoutDraft.slice()};
  S.cutouts.push(cut);pickOpening('cutout',cut.id);
  S.cutoutPicking=false;S.cutoutDraft=[];
  refresh();
  const inst=sel(),st=inst?cutoutStatus(inst,cut,springEffective(inst)):null;
  toast(st&&st.ok
    ?t('slots.023', { 0: S.cutouts.length })
    :t('slots.024', { 0: st?listJoin(st.errors):'' }));
}

/* ---------- drill holes and chamfer notes ----------
   The marks: pending items in plate-local mm, like the spring slots. A drill item is one hole or an
   array of them, {x, y, dia, mirror, cols, rows, px, py}, and bakes into inst.holes (real holes in 2D,
   3D and STL). A chamfer is a text note on inst.machiningNotes and in the jig-set README. */
export const DRILL_RANGE={x:[-90,90],y:[-90,90],dia:[0.5,20],cols:[1,20],rows:[1,20],px:[-200,200],py:[-200,200]};
export const DRILL_PITCH=[4,-4]; // mm; a new array grows to the right and downwards
// The holes [x, y, r] of a drill item: the array starts at (x, y) and steps by the signed pitches.
// The second half of a mirrored one lies across the centre line, without holes that coincide.
// A hole that goes on through the chassis (m.chassis: its diameter there) has that radius as a fourth number.
export function drillHoles(m){
  const pts=[],round=v=>Math.round(v*1000)/1000;
  for(let r=0;r<m.rows;r++)for(let c=0;c<m.cols;c++)pts.push([round(m.x+c*m.px),round(m.y+r*m.py)]);
  if(m.mirror)pts.slice().forEach(p=>{
    if(!pts.some(q=>Math.abs(q[0]+p[0])<1e-6&&Math.abs(q[1]-p[1])<1e-6))pts.push([-p[0],p[1]]);
  });
  return pts.map(([x,y])=>[x,y,m.dia/2,...(m.chassis?[m.chassis/2]:[])]);
}
export function selDrill(){return auxInst()&&S.marks.find(q=>q.id===S.selectedMarkId&&q.type==='drill')||null;}
// The mark nearest to a screen point: {mark, mirrorSide: it was met on the mirrored half}.
export function markAt(inst,x,y){
  let best=null;
  S.marks.forEach(mark=>(mark.type==='drill'?drillHoles(mark):[[mark.x,mark.y]]).forEach((h,i)=>{
    const p=W2S(xform(inst,h)),d=Math.hypot(x-p[0],y-p[1]);
    if(d<=24&&(!best||d<best.d))best={mark,mirrorSide:mark.type==='drill'&&i>=mark.rows*mark.cols,d};
  }));
  return best;
}
function chamferStatus(m,eff){
  const errors=[],warns=[],r=1.5,outline=effOutline(eff,m.x,m.y);
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  if(!pointInPolyInclusive(m.x,m.y,outline,1e-7))add(errors,t('slots.045'));
  else{
    const edgeDist=polyEdgeDist(m.x,m.y,outline);
    if(edgeDist<r-1e-6)add(errors,t('slots.097'));
    else if(edgeDist<r+0.8)add(warns,t('slots.046'));
    (eff.slots||[]).forEach(es=>{
      const d=pointInPoly(m.x,m.y,es)?0:polyEdgeDist(m.x,m.y,es);
      if(d<r-1e-6)add(errors,t('slots.047'));
      else if(d<r+0.8)add(warns,t('slots.048'));
    });
    (eff.holes||[]).forEach(h=>{
      const d=Math.hypot(m.x-h[0],m.y-h[1]);
      if(d<r+h[2]-1e-6)add(errors,t('slots.049'));
      else if(d<r+h[2]+0.8)add(warns,t('slots.050'));
    });
    S.cutouts.forEach(cut=>{if(pointInPoly(m.x,m.y,cut.pts))add(errors,t('slots.099'));});
  }
  return{ok:!errors.length,errors,warns,notes:[]};
}
// eff: the plate as it is before the holes go in. plan is what planNewHoles() made of them.
function drillStatus(holes,eff){
  const plan=planNewHoles(eff,holes),st={ok:!plan.errors.length,errors:plan.errors,warns:[],notes:[],plan};
  if(!st.ok)return st;
  const warn=msg=>{if(!st.warns.includes(msg))st.warns.push(msg);};
  holes.forEach(h=>{
    const near=h[2]+0.8;
    if(polyEdgeDist(h[0],h[1],effOutline(eff,h[0],h[1]))<near)warn(t('slots.046'));
    plan.slots.forEach(sl=>{if(!holeInSlot(h,[sl])&&polyEdgeDist(h[0],h[1],sl)<near)warn(t('slots.048'));});
    plan.holes.forEach(o=>{const gap=Math.hypot(h[0]-o[0],h[1]-o[1])-h[2]-o[2];if(gap>0&&gap<0.8)warn(t('slots.050'));});
  });
  if(plan.merged.length)st.notes.push(t('slots.104'));
  return st;
}
/* The status of every mark, in list order. Holes are drilled one item after the other, so an item
   merges with whatever an earlier one left, the same way it merges with existing openings. */
function planMarks(eff,marks){
  let{holes,slots}=eff;
  return marks.map(m=>{
    if(m.type!=='drill')return chamferStatus(m,eff);
    const st=drillStatus(drillHoles(m),{...eff,holes,slots});
    if(st.ok)({holes,slots}=st.plan);
    return st;
  });
}
// eff with the spring slots and cutouts in it that fit: they are applied before the marks.
function withPendingSlots(inst,eff){
  return{...eff,slots:[...eff.slots,
    ...S.springSlots.filter(q=>springSlotStatus(inst,q,eff).ok).flatMap(springSlotPolys),
    ...S.cutouts.filter(q=>cutoutStatus(inst,q,eff).ok).map(q=>q.pts)]};
}
// Read several times per frame, and an array has hundreds of holes: worked out when something changed.
const marksMemo={key:'',result:[]};
export function markStatuses(inst,eff){
  if(!S.marks.length)return[];
  const key=JSON.stringify([S.locale,S.marks,S.springSlots,S.cutouts,eff.outline,eff.pieces,eff.holes,eff.slots]);
  if(marksMemo.key!==key){marksMemo.result=planMarks(withPendingSlots(inst,eff),S.marks);marksMemo.key=key;}
  return marksMemo.result;
}
function bakeMarks(inst,eff,marks,addSlot,addHole,addDrilled){
  // not markStatuses(): the merged slots must be the very ones in eff, and eff has the others by now
  const statuses=planMarks(eff,marks);
  return marks.filter((m,i)=>{
    const st=statuses[i];
    if(!st.ok)return true;
    if(m.type==='drill'){
      st.plan.merged.forEach(q=>addSlot(q.poly,q.slots));
      drillHoles(m).forEach(h=>{
        addHole(h.slice(0,3)); // a merged hole too: it can serve as a datum
        if(!holeInSlot(h,st.plan.slots))addDrilled(h); // a hole of its own: a drill guide in the jig
      });
    }else{
      inst.machiningNotes=inst.machiningNotes||[];
      inst.machiningNotes.push({type:'chamfer',x:m.x,y:m.y,
        text:t('slots.100')+fmt(m.x,1)+', '+fmt(m.y,1)+t('slots.101')});
    }
    return false;
  });
}
// Where a new drill item starts: the first free spot of the plate, going outwards from its middle.
function freeDrillSpot(inst,drill,bb){
  const eff=withPendingSlots(inst,springEffective(inst)),cy=Math.round((bb.y0+bb.y1)/2);
  const taken={...eff,holes:[...eff.holes,...S.marks.filter(q=>q.type==='drill').flatMap(drillHoles)]};
  for(const dy of[0,6,-6,12,-12])for(let x=8;x<bb.x1;x+=4){
    const st=drillStatus(drillHoles({...drill,x,y:cy+dy}),taken);
    if(st.ok&&!st.warns.length&&!st.notes.length)return{x,y:cy+dy};
  }
  return{x:8,y:cy};
}
function addMark(type){
  if(!sel()){toast(t('guide.067'));return;}
  setHoleDeleting(false);
  pushHistory();
  const inst=ensureAuxTarget(true),bb=bboxOf(inst.outline),n=S.marks.length;
  let m;
  if(type==='drill'){
    m={type,...S.drillNext,cols:1,rows:1,px:DRILL_PITCH[0],py:DRILL_PITCH[1]};
    Object.assign(m,freeDrillSpot(inst,m,bb));
  }else m={type,x:Math.round(((bb.x0+bb.x1)/2+(n%3-1)*8)*10)/10,y:Math.round(((bb.y0+bb.y1)/2)*10)/10,dia:null};
  pushMark(m);
  toast(type==='drill'?t('slots.030',{0:fmt(m.dia,1)}):t('slots.031'));
}
function pushMark(m){
  unlinkDrill(m);
  m.id=S.markSeq++;S.marks.push(m);pickOpening('mark',m.id);
  refresh();
  if(m.type==='drill'&&!COMPACT.matches)$('#drillEdit').scrollIntoView({block:'nearest'}); // it is below the lists
}
function deleteMark(id){
  pushHistory();
  S.marks=S.marks.filter(q=>q.id!==id);
  if(!S.marks.find(q=>q.id===S.selectedMarkId))
    S.selectedMarkId=S.marks.length?S.marks[S.marks.length-1].id:null;
  refresh();toast(t('slots.039'));
}
// A hole of the chassis (clear3d.js) that is moved or changed on the plate is an ordinary hole from then on.
export function unlinkDrill(m){delete m.drill;delete m.chassis;}
// Change the selected drill item; the next one starts with the same diameter and symmetry.
function editDrill(change){
  const m=selDrill();if(!m)return;
  if(Object.keys(change).every(k=>m[k]===change[k])){renderMarkUI();return;} // nothing to undo
  pushHistory();Object.assign(m,change);unlinkDrill(m);S.drillNext={dia:m.dia,mirror:m.mirror};refresh();
}
export function renderMarkUI(){
  const list=$('#machineList'),inst=auxInst(),statuses=inst?markStatuses(inst,springEffective(inst)):[];
  renderDrillEdit(statuses);
  list.innerHTML=statuses.map((st,i)=>{
    const m=S.marks[i],n=m.type==='drill'?drillHoles(m).length:1;
    const label=m.type==='drill'?t('slots.034')+fmt(m.dia,1)+(n>1?' ×'+n:''):t('slots.035');
    return '<div class="'+rowClass('mark',m.id,st.ok)+'" data-machine-row="'+m.id+'" role="button" tabindex="0">'
      +'<span class="aid" style="color:var(--machine-ink)">M'+(i+1)+'</span>'
      +'<span class="ameta">'+label+t('punct.sep')+'('+fmt(m.x,1)+', '+fmt(m.y,1)+')'+t('punct.sep')
      +(st.ok?t('slots.036')+(st.notes.length?t('slots.105'):''):'⚠ '+listJoin(st.errors))+'</span><span class="sp"></span>'
      +'<button class="mini" data-machine-del="'+m.id+'" aria-label="'+t('slots.038')+'">✕</button></div>';
  }).join('');
  $$('#machineList [data-machine-row]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    pickOpening('mark',parseInt(el.dataset.machineRow));renderOpenings();draw();
  });
  $$('#machineList [data-machine-del]').forEach(b=>b.onclick=()=>deleteMark(parseInt(b.dataset.machineDel)));
}
function renderDrillEdit(statuses){
  const m=selDrill(),note=$('#drillStats');
  $('#drillEdit').style.display=m?'':'none';note.textContent='';
  if(!m)return;
  $$('[data-drill-field]').forEach(el=>{const v=m[el.dataset.drillField];el.value=String(Math.round(v*100)/100);});
  $$('#drillDiaSeg button').forEach(b=>{const on=Math.abs(parseFloat(b.dataset.dia)-m.dia)<1e-9;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  const mir=$('#drillMirror');
  mir.textContent=t('guide.072')+t(m.mirror?'guide.073':'guide.074');mir.classList.toggle('on',m.mirror);
  $('#drillArrayInfo').textContent=m.cols*m.rows>1?m.cols+' × '+m.rows:''; // the fields are folded away
  const st=statuses[S.marks.indexOf(m)],text=!st.ok?listJoin(st.errors):st.warns.length?t('slots.084')+listJoin(st.warns):listJoin(st.notes);
  note.textContent=text;note.classList.toggle('bad',!st.ok);
}

export function drawCutoutsMarks(){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const eff=springEffective(inst);
  S.cutouts.forEach((cut,idx)=>{
    const st=cutoutStatus(inst,cut,eff);
    if(st.ok&&isMerged(st.cut))drawMergedOpening(inst,st.cut.poly,CV.cutout);
    const inside=polyInsidePoly(cut.pts,effOutline(eff,...centroid(cut.pts)));
    const sp=cut.pts.map(p=>W2S(xform(inst,p)));
    ctx.save();
    ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);
    sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();
    ctx.fillStyle=inside?CV.removeFillStrong:CV.warnFill;
    ctx.fill();
    ctx.strokeStyle=inside?CV.cutout:CV.warn;
    ctx.lineWidth=cut.id===S.selectedCutoutId?3:2.2;
    ctx.stroke();
    sp.forEach(p=>{
      ctx.beginPath();ctx.arc(p[0],p[1],5,0,Math.PI*2);
      ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();
      ctx.strokeStyle=CV.cutout;ctx.lineWidth=1.8;ctx.stroke();
    });
    const c=centroid(cut.pts),cp=W2S(xform(inst,c));
    drawItemPill(inst,'cutout',cut.id,{name:'C'+(idx+1),text:t('slots.040'),live:'('+fmt(c[0],1)+', '+fmt(c[1],1)+')',bad:!st.ok},
      cp[0],cp[1],inside?CV.cutoutStrong:CV.warn);
    ctx.restore();
  });
  if(S.cutoutPicking&&S.cutoutDraft.length){
    const sp=S.cutoutDraft.map(p=>W2S(xform(inst,p)));
    ctx.save();
    ctx.strokeStyle=CV.cutout;ctx.lineWidth=2.4;ctx.setLineDash([8,4]);
    ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);
    sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));
    if(sp.length>=3)ctx.closePath();
    ctx.stroke();ctx.setLineDash([]);
    sp.forEach((p,i)=>{
      ctx.beginPath();ctx.arc(p[0],p[1],8,0,Math.PI*2);
      ctx.fillStyle=i===0?CV.cutout:'rgba(255,255,255,.95)';ctx.fill();
      ctx.strokeStyle=CV.cutout;ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle=i===0?'#fff':CV.cutoutStrong;
      ctx.font='700 10px "IBM Plex Mono",monospace';ctx.textAlign='center';
      ctx.fillText(String(i+1),p[0],p[1]+3.5);
    });
    ctx.restore();
  }
  const statuses=markStatuses(inst,eff);
  S.marks.forEach((m,idx)=>{
    const cp=W2S(xform(inst,[m.x,m.y])),st=statuses[idx],drill=m.type==='drill';
    ctx.save();
    if(drill){
      // an opening merged once more with a later hole is drawn in its final form only
      if(st.ok)st.plan.merged.filter(q=>st.plan.slots.includes(q.poly)).forEach(q=>drawMergedOpening(inst,q.poly,CV.machineStrong));
      const holes=drillHoles(m),half=m.rows*m.cols,r=Math.max(m.dia/2*S.view.scale,holes.length>2?2.5:5);
      holes.forEach((h,i)=>{
        const c=W2S(xform(inst,h));
        ctx.beginPath();ctx.arc(c[0],c[1],r,0,Math.PI*2);
        ctx.fillStyle=st.ok?CV.warnFill:CV.removeFillStrong;ctx.fill();
        ctx.strokeStyle=st.ok?CV.warn:CV.removeInk;ctx.lineWidth=m.id===S.selectedMarkId?3:2.2;ctx.stroke();
        if(i%half)return; // a cross where the array starts, on both sides
        ctx.beginPath();
        ctx.moveTo(c[0]-r-5,c[1]);ctx.lineTo(c[0]+r+5,c[1]);
        ctx.moveTo(c[0],c[1]-r-5);ctx.lineTo(c[0],c[1]+r+5);
        ctx.strokeStyle='rgba(255,255,255,.9)';ctx.lineWidth=1.6;ctx.stroke();
      });
    }else{
      ctx.translate(cp[0],cp[1]);ctx.rotate(Math.PI/4);
      ctx.fillStyle=CV.warnFill;
      ctx.strokeStyle=CV.warn;ctx.lineWidth=m.id===S.selectedMarkId?3:2.2;
      ctx.beginPath();ctx.rect(-9,-9,18,18);ctx.fill();ctx.stroke();
      ctx.rotate(-Math.PI/4);ctx.translate(-cp[0],-cp[1]);
    }
    drawItemPill(inst,'mark',m.id,{name:'M'+(idx+1),text:drill?'Ø'+fmt(m.dia,1):t('slots.041'),live:'('+fmt(m.x,1)+', '+fmt(m.y,1)+')',bad:!st.ok},
      cp[0],cp[1]-26,st.ok?CV.machineStrong:CV.removeInk);
    ctx.restore();
  });
}

/* ---------- the pending openings as one group: spring slots, cutouts, drill holes, chamfer notes ---------- */
export function pendingOpenings(){return S.springSlots.length+S.cutouts.length+S.marks.length;}
export function openingStatuses(inst,eff){
  return[...S.springSlots.map(q=>springSlotStatus(inst,q,eff)),...S.cutouts.map(q=>cutoutStatus(inst,q,eff)),...markStatuses(inst,eff)];
}
export function openingFits(inst){return openingStatuses(inst,springEffective(inst)).some(st=>st.ok);}
/* Put every opening of pend that fits into the plate; nothing of S is read or changed. eff and the callbacks
   say where the openings go: the pieces of a cut, or the plate itself when they are left out. addDrilled gets
   each drilled hole that is not merged into an opening (inst.drilled by default, which keeps only the holes
   still of their own once all are in). left: those that do not fit; each kind is compared with what the kind
   before it left over. */
export function bakeInto(inst,pend,eff=inst,addSlot=(poly,merged)=>replaceSlots(inst.slots,merged,poly),addHole=hole=>inst.holes.push(hole),
  addDrilled=hole=>{(inst.drilled??=[]).push(hole);}){
  const count=q=>q.springs.length+q.cutouts.length+q.marks.length;
  const springs=bakeSprings(inst,eff,pend,addSlot),cutouts=bakeCutouts(inst,eff,{...pend,springs},addSlot);
  const left={springs,cutouts,marks:bakeMarks(inst,eff,pend.marks,addSlot,addHole,addDrilled)};
  if(eff===inst&&inst.drilled)inst.drilled=drilledHoles(inst.holes,inst.slots,inst.drilled);
  return{baked:count(pend)-count(left),left};
}
// The openings that did not fit stay pending; the picked ones stay picked while they are there.
export function keepLeft({baked,left}){
  const pick=(list,id)=>list.some(q=>q.id===id)?id:list.length?list[list.length-1].id:null;
  S.springSlots=left.springs;S.selectedSpringId=pick(S.springSlots,S.selectedSpringId);
  S.cutouts=left.cutouts;S.selectedCutoutId=pick(S.cutouts,S.selectedCutoutId);
  S.marks=left.marks;S.selectedMarkId=pick(S.marks,S.selectedMarkId);
  return{baked,left:pendingOpenings()};
}
// All that is pending for the plate, into the plate itself.
export function bakeOpenings(inst){
  const pend=pendingDesign(),done=bakeInto(inst,pend);
  if(done.baked)recordStep(inst,{kind:'design',lines:[],...openingsDone(pend,done.left)});
  return keepLeft(done);
}
// What bakeOpenings() did, for a toast; empty when there was nothing pending.
export function openingsText({baked,left}){
  return[baked&&t('design.applied',{0:baked}),left&&t('design.left',{0:left})].filter(Boolean).join(t('punct.clauseSep'));
}
// Make the plate a jig with the pending openings in it, without cutting its outline. One undo step.
export function applyOpenings(){
  const inst=auxInst();if(!inst||!openingFits(inst))return;
  pushHistory();
  const done=bakeOpenings(inst);
  inst.isJig=true;
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  refresh();
  toast(openingsText(done)+t('guide.105'));
}
/* ---------- chassis holes the plate has no hole for: ticked in a list, added as drill items ---------- */
// The round chassis holes inside the selected plate with no hole of it, nor a drill item, there.
export function chassisHoleList(inst){
  if(!inst||!chassisShown())return[];
  const marks=S.auxForUid===inst.uid?S.marks.filter(q=>q.type==='drill').flatMap(drillHoles):[];
  return missingChassisHoles(inst,S.chassis.holes,marks);
}
function renderChassisHoles(){
  const box=$('#chassisHoles'),inst=sel(),shown=!!inst&&chassisShown();
  box.hidden=!shown;
  if(!shown){S.chassisPick.clear();S.chassisHover=null;return;}
  const list=chassisHoleList(inst);
  S.chassisPick=new Set([...S.chassisPick].filter(i=>list.some(h=>h.idx===i)));
  $('#chassisHoleList').innerHTML=list.length?list.map((h,k)=>
    '<label class="check-row chassis-hole" data-chassis-hole="'+h.idx+'"><input type="checkbox"'+(S.chassisPick.has(h.idx)?' checked':'')+'>'
    +'<span class="n">'+(k+1)+'</span><span>('+fmt(h.local[0],2)+', '+fmt(h.local[1],2)+')</span></label>').join('')
    :noteHTML(t('drill.chassisNone'));
  $('#chassisHoleAll').disabled=!list.length;
  syncChassisAdd();
  $$('#chassisHoleList [data-chassis-hole]').forEach(row=>{
    const idx=Number(row.dataset.chassisHole);
    row.querySelector('input').onchange=e=>{if(e.target.checked)S.chassisPick.add(idx);else S.chassisPick.delete(idx);syncChassisAdd();draw();};
    row.onmouseenter=()=>{S.chassisHover=idx;draw();};
    row.onmouseleave=()=>{if(S.chassisHover===idx){S.chassisHover=null;draw();}};
  });
}
function syncChassisAdd(){
  const b=$('#chassisHoleAdd');b.disabled=!S.chassisPick.size;b.textContent=t('drill.chassisAdd',{0:S.chassisPick.size});
}
// A drill item on each ticked chassis hole, as wide as the drill tool's last one. One undo step.
function addChassisDrills(){
  const inst=sel(),list=chassisHoleList(inst).filter(h=>S.chassisPick.has(h.idx));
  if(!list.length)return;
  setHoleDeleting(false);
  pushHistory();ensureAuxTarget(true);
  list.forEach(h=>{
    const m={type:'drill',x:clamp(h.local[0],...DRILL_RANGE.x),y:clamp(h.local[1],...DRILL_RANGE.y),dia:S.drillNext.dia,mirror:false,cols:1,rows:1,px:DRILL_PITCH[0],py:DRILL_PITCH[1]};
    m.id=S.markSeq++;S.marks.push(m);pickOpening('mark',m.id);
  });
  S.chassisPick.clear();S.chassisHover=null;
  refresh();toast(t('drill.chassisAdded',{0:list.length,1:fmt(S.drillNext.dia,1)}));
}
// The chassis hole of the row under the pointer, and the ticked ones.
export function drawChassisHolePicks(){
  if(!chassisShown()||(!S.chassisPick.size&&S.chassisHover===null))return;
  ctx.save();
  S.chassis.holes.forEach((p,i)=>{
    const on=i===S.chassisHover;if(!on&&!S.chassisPick.has(i))return;
    const c=W2S(p),r=Math.max((S.chassis.holeRadius||1)*S.view.scale,4)+(on?6:3);
    ctx.beginPath();ctx.arc(c[0],c[1],r,0,Math.PI*2);
    ctx.strokeStyle=CV.machineStrong;ctx.lineWidth=on?3:2;ctx.setLineDash(on?[]:[4,3]);ctx.stroke();
  });
  ctx.restore();
}
export function renderOpenings(){
  renderSpringUI();renderCutoutUI();renderMarkUI();renderChassisHoles();
  const inst=sel(),n=pendingOpenings(),note=$('#openingsNote');
  note.textContent=!inst?t('guide.069'):!n?t('design.noOpenings'):auxInst()?'':t('design.otherPlate',{0:inst.srcId});
  note.hidden=!note.textContent;
  $('#paneOpenings').dataset.kind=focusKind();
  syncItemPane('#paneOpenings',auxInst()?n:0);renderToolBar();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initSlots(){
  $$('[data-add-spring]').forEach(b=>b.onclick=()=>addSpringSlot(b.dataset.addSpring));
  $$('#springShapeSeg button').forEach(b=>b.onclick=()=>{
    const slot=selSpring();if(!slot||slot.shape===b.dataset.springShape)return;
    pushHistory();slot.shape=b.dataset.springShape;
    if(slot.shape==='round'&&!(slot.radius>0))slot.radius=Math.min(2.5,slot.wid/2);
    refresh();toast(t('slots.087')+springShapeLabel(slot.shape));
  });
  $$('[data-spring-field]').forEach(el=>el.addEventListener('change',()=>{
    const slot=selSpring();if(!slot)return;
    const v=parseFloat(el.value);if(isNaN(v)){renderSpringUI();return;}
    const field=el.dataset.springField;
    const ranges={len:[1,80],len2:[1,80],wid:[1,40],radius:[0,10],cx:[-90,90],cy:[-90,90],angle:[-180,180]};
    const[lo,hi]=ranges[field]||[-90,90];
    pushHistory();
    slot[field]=Math.round(clamp(v,lo,hi)*100)/100;
    refresh();
  }));
  $('#springSpacing').addEventListener('change',e=>{
    const slot=selSpring();if(!slot)return;
    const v=parseFloat(e.target.value);if(isNaN(v)){renderSpringUI();return;}
    pushHistory();
    slot.cx=Math.round((slot.cx<0?-1:1)*clamp(v,0,120)/2*100)/100;
    refresh();
  });
  $$('[data-spring-nudge]').forEach(b=>b.onclick=()=>{
    const slot=selSpring();if(!slot)return;
    const[dx,dy]=b.dataset.springNudge.split(',').map(Number);
    pushHistory();
    slot.cx=Math.round((slot.cx+dx)*100)/100;
    slot.cy=Math.round((slot.cy+dy)*100)/100;
    refresh();
  });
  $('#springDatum').addEventListener('change',e=>{
    const slot=selSpring();if(!slot)return;
    pushHistory();
    slot.datumIdx=e.target.value===''?null:parseInt(e.target.value);
    refresh();
  });
  $('#springSnapDatum').onclick=()=>{
    const slot=selSpring(),inst=sel();if(!slot||!inst)return;
    const h=(slot.datumIdx!==null&&slot.datumIdx!==undefined)?inst.holes[slot.datumIdx]:null;
    if(!h){toast(t('slots.088'));return;}
    pushHistory();slot.cx=h[0];slot.cy=h[1];refresh();
    toast(t('slots.089')+(slot.datumIdx+1));
  };
  $('#springMirror').onclick=()=>{
    const slot=selSpring();if(!slot)return;
    pushHistory();slot.mirror=!slot.mirror;refresh();
    toast(slot.mirror?t('slots.090'):t('slots.091'));
  };
  $('#springDuplicate').onclick=()=>{
    const slot=selSpring();if(!slot)return;
    pushHistory();
    const copy={...slot,id:S.springSeq++,cy:Math.round((slot.cy+slot.wid+3)*100)/100};
    S.springSlots.push(copy);pickOpening('spring',copy.id);refresh();
    toast(t('slots.092'));
  };
  $('#springDelete').onclick=()=>{
    const slot=selSpring();if(!slot)return;
    pushHistory();
    S.springSlots=S.springSlots.filter(q=>q.id!==slot.id);
    S.selectedSpringId=S.springSlots.length?S.springSlots[S.springSlots.length-1].id:null;
    refresh();toast(t('slots.093'));
  };
  $('#cutoutStart').onclick=()=>{
    const inst=ensureAuxTarget();
    if(!inst){toast(t('guide.067'));return;}
    S.penDraft=null;
    setTool('cut');setCutMode('design');closePanels();
    S.cutoutPicking=true;S.cutoutDraft=[];
    renderCutoutUI();renderToolHint();draw();
    toast(t('slots.021'));
  };
  $('#cutoutCancel').onclick=cancelCutout;
  $('#cutoutFinish').onclick=finishCutout;
  $('#addDrill').onclick=()=>addMark('drill');
  $('#addChamfer').onclick=()=>addMark('chamfer');
  $('#chassisHoleAll').onclick=()=>{
    const list=chassisHoleList(sel()),all=list.length&&list.every(h=>S.chassisPick.has(h.idx));
    S.chassisPick=new Set(all?[]:list.map(h=>h.idx));renderChassisHoles();draw();
  };
  $('#chassisHoleAdd').onclick=addChassisDrills;
  $$('#drillDiaSeg button').forEach(b=>b.onclick=()=>editDrill({dia:parseFloat(b.dataset.dia)}));
  $$('[data-drill-field]').forEach(el=>el.addEventListener('change',()=>{
    const field=el.dataset.drillField,v=parseFloat(el.value);if(isNaN(v)){renderMarkUI();return;}
    const step=field==='cols'||field==='rows'?1:100;
    editDrill({[field]:clamp(Math.round(v*step)/step,...DRILL_RANGE[field])});
  }));
  $('#drillMirror').onclick=()=>{const m=selDrill();if(m)editDrill({mirror:!m.mirror});};
  $('#drillDuplicate').onclick=()=>{
    const m=selDrill();if(!m)return;
    pushHistory();
    // above the original, clear of the whole array
    pushMark({...m,y:Math.round((m.y+Math.abs((m.rows-1)*m.py)+m.dia+2)*100)/100});
  };
  $('#drillDelete').onclick=()=>{const m=selDrill();if(m)deleteMark(m.id);};
  $('#holeDelete').onclick=()=>{
    const on=!S.holeDeleting;
    if(on){
      if(!sel()){toast(t('guide.067'));return;}
      S.penDraft=null;S.cutoutPicking=false;S.cutoutDraft=[];
      setTool('cut');renderCutoutUI(); // ends the drawing of a curve or cutout
    }
    setHoleDeleting(on);
  };
  $('#designTabs').addEventListener('click',()=>{if($('#paneOpenings').hidden)setHoleDeleting(false);});
  document.addEventListener('keydown',e=>{
    if(S.modalOpen||isTypingTarget(e.target)||$('.overlay.open'))return;
    if(e.key==='Escape'&&S.holeDeleting){setHoleDeleting(false);return;}
    if(!cutoutPickActive())return;
    if(e.key==='Escape')cancelCutout();
    else if(e.key==='Enter'&&!(e.target instanceof Element&&e.target.closest('button')))finishCutout();
  });
}

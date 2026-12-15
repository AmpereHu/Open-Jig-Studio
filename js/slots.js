// Open Jig Studio — spring slots, polygon cutouts, drill/chamfer annotations.
import { CV } from './app.js';
import { W2S, canvas, ctx, draw, refresh } from './canvas2d.js';
import { cloneJSON, mergeOpening, pointInPolyInclusive, pointSegDist, polyEdgeDist, polyInsidePoly, polyMinDist, polygonIntersectionLoops, replaceSlots } from './geometry.js';
import { auxInst, defaultJigName, designPreview, ensureAuxTarget, setCutMode, setTool } from './guide-lines.js';
import { $, $$, D2R, S, bboxOf, centroid, clamp, escapeHTML, fmt, pointInPoly, polyArea, pushHistory, sel, toast, xform } from './state.js';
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
function checkOpening(poly,outline,eff,add,st){
  if(!polyInsidePoly(poly,outline)){add(st.errors,t('slots.045'));return{poly,holes:[],slots:[]};}
  const holes=eff.holes||[],slots=eff.slots||[];
  const m=mergeOpening(poly,holes,slots);
  if(m.touch)add(st.errors,t('slots.102'));
  if(m.island)add(st.errors,t('slots.103'));
  if(m.failed)add(st.errors,t('slots.106'));
  if(m.holes.length||m.slots.length){
    add(st.notes,t('slots.104'));
    if(!polyInsidePoly(m.poly,outline))add(st.errors,t('slots.045'));
  }
  if(polyMinDist(m.poly,outline)<0.8)add(st.warns,t('slots.046'));
  slots.forEach((sl,i)=>{if(!m.slots.includes(i)&&polyMinDist(m.poly,sl)<0.8)add(st.warns,t('slots.048'));});
  holes.forEach((h,i)=>{if(!m.holes.includes(i)&&polyEdgeDist(h[0],h[1],m.poly)<h[2]+0.8)add(st.warns,t('slots.050'));});
  return m;
}
// Bake one opening into checkSlots, merged with what it overlaps; pushPoly(poly, mergedSlots).
function bakeOpening(poly,holes,checkSlots,pushPoly){
  const m=mergeOpening(poly,holes,checkSlots),merged=m.slots.map(i=>checkSlots[i]);
  replaceSlots(checkSlots,merged,m.poly);
  pushPoly(m.poly,merged);
}
export function springSlotStatus(inst,slot,eff){
  const st={errors:[],warns:[],notes:[],polys:springSlotPolys(slot),cuts:[]};
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  const overlap=(a,b)=>polygonIntersectionLoops(a,b).some(l=>Math.abs(polyArea(l))>0.05);
  st.polys.forEach(poly=>{
    st.cuts.push(checkOpening(poly,effOutline(eff,...centroid(poly)),eff,add,st));
    S.springSlots.forEach(other=>{
      if(other.id===slot.id)return;
      springSlotPolys(other).forEach(op=>{if(overlap(poly,op))add(st.errors,t('slots.051'));});
    });
  });
  if(st.polys.length===2&&overlap(st.polys[0],st.polys[1]))add(st.errors,t('slots.052'));
  st.ok=!st.errors.length;
  return st;
}
export function bakePendingSpring(inst,eff,pushPoly){
  const checkSlots=(eff.slots||[]).slice();
  let baked=0;const remaining=[];
  S.springSlots.slice().forEach(slot=>{
    const st=springSlotStatus(inst,slot,{...eff,slots:checkSlots});
    if(st.ok){
      st.polys.forEach(poly=>bakeOpening(poly,eff.holes||[],checkSlots,pushPoly));
      baked++;
    }else remaining.push(slot);
  });
  S.springSlots=remaining;
  if(!S.springSlots.find(q=>q.id===S.selectedSpringId))
    S.selectedSpringId=S.springSlots.length?S.springSlots[S.springSlots.length-1].id:null;
  return{baked,left:remaining.length};
}
export function applySpringSlots(){
  const inst=sel();
  if(!inst){toast(t('guide.067'));return;}
  if(!S.springSlots.length){toast(t('slots.053'));return;}
  if(S.auxForUid!==inst.uid){toast(t('slots.054'));return;}
  const eff=springEffective(inst);
  const statuses=S.springSlots.map(q=>springSlotStatus(inst,q,eff));
  if(!statuses.some(st=>st.ok)){
    toast(t('slots.055')+listJoin(statuses.flatMap(st=>st.errors),true));
    return;
  }
  pushHistory();
  const r=bakePendingSpring(inst,eff,(poly,merged)=>replaceSlots(inst.slots,merged,poly));
  inst.isJig=true;
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  refresh();
  toast(t('slots.056')+r.baked+t('slots.057')
    +(r.left?t('punct.clauseSep')+r.left+t('slots.058'):'')
    +t('slots.059'));
}
export function addSpringSlot(shape){
  const inst=ensureAuxTarget();
  if(!inst){toast(t('guide.067'));return;}
  const bb=bboxOf(inst.outline),n=S.springSlots.length;
  const base={id:S.springSeq++,shape,cy:Math.round(((bb.y0+bb.y1)/2-1.6)*10)/10,
    angle:0,mirror:true,datumIdx:null,radius:2};
  if(shape==='trap')Object.assign(base,{cx:10.5+n*1.5,len:8,len2:10,wid:5});
  else if(shape==='round')Object.assign(base,{cx:10.5+n*1.5,len:11,len2:11,wid:5,radius:2.5});
  else Object.assign(base,{cx:10.5+n*1.5,len:10,len2:10,wid:5});
  pushHistory();
  S.springSlots.push(base);S.selectedSpringId=base.id;
  refresh();
  toast(t('slots.060')+springShapeLabel(shape)+t('slots.061'));
}
export function renderSpringUI(){
  const list=$('#springList'),stats=$('#springStats'),edit=$('#springEdit');
  if(!list||!stats||!edit)return;
  const inst=sel(),slot=selSpring();
  const applyBtn=$('#applySpringSlots');
  if(!inst){
    list.innerHTML=t('slots.062');
    stats.innerHTML='';edit.style.display='none';applyBtn.disabled=true;return;
  }
  if(S.auxForUid&&S.auxForUid!==inst.uid){
    list.innerHTML=t('slots.063')+escapeHTML(inst.srcId)+t('slots.064');
    stats.innerHTML='';edit.style.display='none';applyBtn.disabled=true;return;
  }
  const eff=springEffective(inst);
  const statuses=S.springSlots.map(q=>springSlotStatus(inst,q,eff));
  if(!S.springSlots.length){
    list.innerHTML=t('slots.065');
  }else{
    list.innerHTML=S.springSlots.map((q,i)=>{
      const st=statuses[i];
      const dims=q.shape==='trap'
        ?fmt(q.len,1)+'/'+fmt(q.len2,1)+' × '+fmt(q.wid,1)+' mm'
        :fmt(q.len,1)+' × '+fmt(q.wid,1)+' mm';
      return '<button class="aux-row'+(q.id===S.selectedSpringId?' sel':'')+'" data-spring="'+q.id+'">'
        +'<span class="aid">S'+(i+1)+'</span>'
        +'<span class="ameta">'+springShapeLabel(q.shape)+' '+dims
        +t('slots.066')+fmt(q.cx,1)+', '+fmt(q.cy,1)+')'
        +(q.mirror?t('slots.067')+fmt(Math.abs(q.cx)*2,1)+'mm':t('slots.068'))
        +(q.angle?' ・ '+fmt(q.angle,1)+'°':'')
        +'</span><span class="sp"></span>'
        +'<span class="ameta">'+(st.ok?(st.warns.length?t('slots.069'):t('slots.070'))+(st.notes.length?t('slots.105'):''):'✕ '+escapeHTML(st.errors[0]||t('slots.071')))+'</span></button>';
    }).join('');
    $$('#springList [data-spring]').forEach(b=>b.onclick=()=>{
      S.selectedSpringId=parseInt(b.dataset.spring);renderSpringUI();draw();
    });
  }
  edit.style.display=slot?'block':'none';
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
      datumSel.innerHTML=t('slots.075')+inst.holes.map((h,i)=>
        '<option value="'+i+t('slots.076')+(i+1)+t('punct.open')+fmt(h[0],1)+', '+fmt(h[1],1)+t('punct.close')+'</option>').join('');
    }
    if(document.activeElement!==datumSel)
      datumSel.value=(slot.datumIdx===null||slot.datumIdx===undefined)?'':String(slot.datumIdx);
    const dh=(slot.datumIdx!==null&&slot.datumIdx!==undefined)?inst.holes[slot.datumIdx]:null;
    $('#springDatumInfo').textContent=dh
      ?t('guide.047')+(slot.datumIdx+1)+t('punct.open')+fmt(dh[0])+', '+fmt(dh[1])+t('slots.077')
        +fmt(Math.hypot(slot.cx-dh[0],slot.cy-dh[1]),2)+' mm'+t('punct.open')+'Δx '+fmt(slot.cx-dh[0],1)+t('punct.comma')+'Δy '+fmt(slot.cy-dh[1],1)+t('punct.close')
      :t('slots.078');
  }
  const openings=S.springSlots.reduce((n,q)=>n+springSlotPolys(q).length,0);
  const bad=statuses.filter(st=>!st.ok),warn=statuses.filter(st=>st.ok&&st.warns.length);
  const reasons=[...new Set(statuses.flatMap(st=>st.errors))];
  const warnReasons=[...new Set(statuses.flatMap(st=>st.warns))];
  const noteReasons=[...new Set(statuses.filter(st=>st.ok).flatMap(st=>st.notes))];
  stats.innerHTML=S.springSlots.length
    ?t('slots.079')+S.springSlots.length+t('slots.080')+openings+t('slots.081')
      +'<div class="jig-stat'+(bad.length?' warn-stat':'')+t('slots.082')
      +(bad.length?bad.length+t('slots.083')+escapeHTML(listJoin(reasons))
        :warn.length?t('slots.084')+escapeHTML(listJoin(warnReasons))
        :t('slots.085'))
      +(!bad.length&&noteReasons.length?t('punct.clauseSep')+escapeHTML(listJoin(noteReasons)):'')
      +(eff.preview?t('slots.086'):'')+'</div></div>'
    :'';
  applyBtn.disabled=!statuses.some(st=>st.ok);
}
// Dashed outline of the opening a pending item becomes once merged with existing holes/slots.
function drawMergedOpening(inst,m,color){
  if(!m||!(m.holes.length||m.slots.length))return;
  const sp=m.poly.map(p=>W2S(xform(inst,p)));
  ctx.save();ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
  ctx.beginPath();ctx.moveTo(sp[0][0],sp[0][1]);sp.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.closePath();ctx.stroke();
  ctx.restore();
}
export function drawSpringSlots(){
  const inst=auxInst();
  if(!inst||!inst.visible||!S.springSlots.length)return;
  const eff=springEffective(inst);
  S.springSlots.forEach((slot,idx)=>{
    const selected=slot.id===S.selectedSpringId;
    const st=springSlotStatus(inst,slot,eff);
    if(st.ok)st.cuts.forEach(m=>drawMergedOpening(inst,m,CV.removeInk));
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
        const label='S'+(idx+1)+' '+(slot.shape==='trap'?t('slots.001'):slot.shape==='round'?t('slots.002'):t('slots.003'))+' '
          +(slot.shape==='trap'?fmt(slot.len,1)+'/'+fmt(slot.len2,1):fmt(slot.len,1))
          +'×'+fmt(slot.wid,1)+'mm'+(slot.mirror?t('slots.004'):'')+(inside?'':t('slots.005'));
        ctx.font='700 11.5px "IBM Plex Mono",monospace';ctx.textAlign='center';
        const tw=ctx.measureText(label).width+16;
        const lx=clamp(cp[0],tw/2+4,Math.max(tw/2+4,canvas.clientWidth-tw/2-4));
        const ly=clamp(cp[1]-30,14,Math.max(14,canvas.clientHeight-14));
        ctx.fillStyle=inside?CV.removeInk:CV.warn;
        ctx.beginPath();ctx.roundRect(lx-tw/2,ly-10,tw,20,10);ctx.fill();
        ctx.fillStyle='#fff';ctx.fillText(label,lx,ly+4);
      }
      ctx.restore();
    });
  });
}
$$('[data-add-spring]').forEach(b=>b.onclick=()=>addSpringSlot(b.dataset.addSpring));
$('#applySpringSlots').onclick=applySpringSlots;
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
  S.springSlots.push(copy);S.selectedSpringId=copy.id;refresh();
  toast(t('slots.092'));
};
$('#springDelete').onclick=()=>{
  const slot=selSpring();if(!slot)return;
  pushHistory();
  S.springSlots=S.springSlots.filter(q=>q.id!==slot.id);
  S.selectedSpringId=S.springSlots.length?S.springSlots[S.springSlots.length-1].id:null;
  refresh();toast(t('slots.093'));
};

/* ---------- polygon cutouts  + machining annotations  ----------
   Pending cutouts/machines live in plate-local mm (target = auxForUid), like
   spring slots. Cutouts bake into inst.slots; drill annotations bake into
   inst.holes (real holes in 2D/3D/STL); chamfer annotations are text notes
   kept on inst.machiningNotes and in the jig-set README (no chamfer geometry). */
export function polyOverlapArea(a,b){
  return polygonIntersectionLoops(a,b).some(l=>Math.abs(polyArea(l))>0.05);
}
export function cutoutStatus(inst,cut,eff){
  const st={errors:[],warns:[],notes:[],cut:null},poly=cut.pts;
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  if(!poly||poly.length<3||Math.abs(polyArea(poly))<1)add(st.errors,t('slots.094'));
  else{
    st.cut=checkOpening(poly,effOutline(eff,...centroid(poly)),eff,add,st);
    S.cutouts.forEach(other=>{
      if(other.id!==cut.id&&polyOverlapArea(poly,other.pts))add(st.errors,t('slots.095'));
    });
    S.springSlots.forEach(slot=>{
      springSlotPolys(slot).forEach(sp=>{
        if(polyOverlapArea(poly,sp))add(st.errors,t('slots.096'));
      });
    });
  }
  st.ok=!st.errors.length;
  return st;
}
export function bakePendingCutouts(inst,eff,pushPoly){
  const checkSlots=(eff.slots||[]).slice();
  let baked=0;const remaining=[];
  S.cutouts.slice().forEach(cut=>{
    const st=cutoutStatus(inst,cut,{...eff,slots:checkSlots});
    if(st.ok){bakeOpening(cloneJSON(cut.pts),eff.holes||[],checkSlots,pushPoly);baked++;}
    else remaining.push(cut);
  });
  S.cutouts=remaining;
  if(!S.cutouts.find(q=>q.id===S.selectedCutoutId))
    S.selectedCutoutId=S.cutouts.length?S.cutouts[S.cutouts.length-1].id:null;
  return{baked,left:remaining.length};
}
export function applyCutouts(){
  const inst=sel();
  if(!inst){toast(t('guide.067'));return;}
  if(!S.cutouts.length){toast(t('slots.006'));return;}
  if(S.auxForUid!==inst.uid){toast(t('slots.007'));return;}
  const eff=springEffective(inst);
  const statuses=S.cutouts.map(q=>cutoutStatus(inst,q,eff));
  if(!statuses.some(st=>st.ok)){
    toast(t('slots.008')
      +listJoin(statuses.flatMap(st=>st.errors),true));
    return;
  }
  pushHistory();
  const r=bakePendingCutouts(inst,eff,(poly,merged)=>replaceSlots(inst.slots,merged,poly));
  inst.isJig=true;
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  refresh();
  toast(t('slots.009', { 0: r.baked })
    +(r.left?t('slots.010', { 0: r.left }):'')
    +t('slots.011'));
}
export function renderCutoutUI(){
  const list=$('#cutoutList');if(!list)return;
  const inst=sel();
  $('#cutoutStart').disabled=!inst||S.cutoutPicking;
  $('#cutoutFinish').disabled=!S.cutoutPicking||S.cutoutDraft.length<3;
  $('#cutoutCancel').disabled=!S.cutoutPicking;
  $('#cutoutStart').textContent=S.cutoutPicking
    ?t('slots.012', { 0: S.cutoutDraft.length })
    :t('slots.013');
  $('#applyCutouts').disabled=!S.cutouts.length;
  if(!inst){list.innerHTML='<p class="note">'+t('slots.014')+'</p>';return;}
  if(S.auxForUid!==inst.uid&&S.cutouts.length){
    list.innerHTML='<p class="note">'+t('slots.015')+'</p>';return;
  }
  if(!S.cutouts.length){
    list.innerHTML='<p class="note">'+t('slots.016')+'</p>';
    return;
  }
  const eff=springEffective(inst);
  list.innerHTML=S.cutouts.map((cut,i)=>{
    const st=cutoutStatus(inst,cut,eff),bb=bboxOf(cut.pts);
    return '<div class="aux-row'+(cut.id===S.selectedCutoutId?' sel':'')+'" data-cutout-row="'+cut.id+'" role="button" tabindex="0">'
      +'<span class="aid" style="color:var(--cutout-ink)">C'+(i+1)+'</span>'
      +'<span class="ameta">'+cut.pts.length+t('slots.017')+' ・ '+fmt(bb.w,1)+'×'+fmt(bb.h,1)+' mm ・ '
      +(st.ok?t('slots.018')+(st.notes.length?t('slots.105'):''):'⚠ '+listJoin(st.errors))+'</span><span class="sp"></span>'
      +'<button class="mini" data-cutout-del="'+cut.id+'" aria-label="'+t('slots.019')+'" style="border:1px solid var(--line2);background:var(--surface);border-radius:6px;width:36px;height:36px">✕</button></div>';
  }).join('');
  $$('#cutoutList [data-cutout-row]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    S.selectedCutoutId=parseInt(el.dataset.cutoutRow);renderCutoutUI();draw();
  });
  $$('#cutoutList [data-cutout-del]').forEach(b=>b.onclick=()=>{
    pushHistory();
    S.cutouts=S.cutouts.filter(q=>q.id!==parseInt(b.dataset.cutoutDel));
    if(!S.cutouts.find(q=>q.id===S.selectedCutoutId))
      S.selectedCutoutId=S.cutouts.length?S.cutouts[S.cutouts.length-1].id:null;
    refresh();toast(t('slots.020'));
  });
}
$('#cutoutStart').onclick=()=>{
  const inst=ensureAuxTarget();
  if(!inst){toast(t('guide.067'));return;}
  S.cutoutPicking=true;S.cutoutDraft=[];
  setTool('cut');setCutMode('design');
  renderCutoutUI();draw();
  toast(t('slots.021'));
};
$('#cutoutCancel').onclick=()=>{
  S.cutoutPicking=false;S.cutoutDraft=[];renderCutoutUI();draw();
  toast(t('slots.022'));
};
$('#cutoutFinish').onclick=()=>{
  if(S.cutoutDraft.length<3)return;
  pushHistory();
  const cut={id:S.cutoutSeq++,pts:S.cutoutDraft.slice()};
  S.cutouts.push(cut);S.selectedCutoutId=cut.id;
  S.cutoutPicking=false;S.cutoutDraft=[];
  refresh();
  const inst=sel(),st=inst?cutoutStatus(inst,cut,springEffective(inst)):null;
  toast(st&&st.ok
    ?t('slots.023', { 0: S.cutouts.length })
    :t('slots.024', { 0: st?listJoin(st.errors):'' }));
};
$('#applyCutouts').onclick=applyCutouts;

export function machineStatus(inst,m,eff){
  const errors=[],warns=[];
  const add=(arr,msg)=>{if(!arr.includes(msg))arr.push(msg);};
  const r=m.type==='drill'?(m.dia||5)/2:1.5;
  const outline=effOutline(eff,m.x,m.y);
  if(!pointInPolyInclusive(m.x,m.y,outline,1e-7))add(errors,t('slots.045'));
  else{
    let edgeDist=Infinity;
    for(let i=0;i<outline.length;i++)
      edgeDist=Math.min(edgeDist,pointSegDist(m.x,m.y,outline[i],outline[(i+1)%outline.length]));
    if(edgeDist<r-1e-6)add(errors,t('slots.097'));
    else if(edgeDist<r+0.8)add(warns,t('slots.046'));
    (eff.slots||[]).forEach(es=>{
      let d=pointInPoly(m.x,m.y,es)?0:Infinity;
      if(d!==0)for(let i=0;i<es.length;i++)d=Math.min(d,pointSegDist(m.x,m.y,es[i],es[(i+1)%es.length]));
      if(d<r-1e-6)add(errors,t('slots.047'));
      else if(d<r+0.8)add(warns,t('slots.048'));
    });
    (eff.holes||[]).forEach(h=>{
      const d=Math.hypot(m.x-h[0],m.y-h[1]);
      if(d<r+h[2]-1e-6)add(errors,t('slots.049'));
      else if(d<r+h[2]+0.8)add(warns,t('slots.050'));
    });
    S.machines.forEach(other=>{
      if(other.id===m.id||other.type!=='drill'||m.type!=='drill')return;
      if(Math.hypot(m.x-other.x,m.y-other.y)<r+(other.dia||5)/2-1e-6)add(errors,t('slots.098'));
    });
    S.cutouts.forEach(cut=>{
      if(pointInPoly(m.x,m.y,cut.pts))add(errors,t('slots.099'));
    });
  }
  return{ok:!errors.length,errors,warns};
}
export function bakePendingMachines(inst,eff,pushHole){
  const checkHoles=(eff.holes||[]).slice();
  let baked=0;const remaining=[];
  S.machines.slice().forEach(m=>{
    const st=machineStatus(inst,m,{...eff,holes:checkHoles});
    if(st.ok){
      if(m.type==='drill'){
        const hole=[m.x,m.y,(m.dia||5)/2];
        checkHoles.push(hole);
        if(pushHole)pushHole(hole);else inst.holes.push(hole);
      }else{
        inst.machiningNotes=inst.machiningNotes||[];
        inst.machiningNotes.push({type:'chamfer',x:m.x,y:m.y,
          text:t('slots.100')+fmt(m.x,1)+', '+fmt(m.y,1)+t('slots.101')});
      }
      baked++;
    }else remaining.push(m);
  });
  S.machines=remaining;
  if(!S.machines.find(q=>q.id===S.selectedMachineId))
    S.selectedMachineId=S.machines.length?S.machines[S.machines.length-1].id:null;
  return{baked,left:remaining.length};
}
export function applyMachines(){
  const inst=sel();
  if(!inst){toast(t('guide.067'));return;}
  if(!S.machines.length){toast(t('slots.025'));return;}
  if(S.auxForUid!==inst.uid){toast(t('slots.026'));return;}
  const eff=springEffective(inst);
  const statuses=S.machines.map(q=>machineStatus(inst,q,eff));
  if(!statuses.some(st=>st.ok)){
    toast(t('slots.027')
      +listJoin(statuses.flatMap(st=>st.errors),true));
    return;
  }
  pushHistory();
  const r=bakePendingMachines(inst,eff);
  inst.isJig=true;
  if(!inst.jigName)inst.jigName=defaultJigName(inst.srcId);
  refresh();
  toast(t('slots.028', { 0: r.baked })
    +(r.left?t('slots.029', { 0: r.left }):''));
}
export function addMachine(type,dia){
  const inst=ensureAuxTarget();
  if(!inst){toast(t('guide.067'));return;}
  const bb=bboxOf(inst.outline),n=S.machines.length;
  pushHistory();
  const m={id:S.machineSeq++,type,
    x:Math.round(((bb.x0+bb.x1)/2+(n%3-1)*8)*10)/10,
    y:Math.round(((bb.y0+bb.y1)/2)*10)/10,
    dia:type==='drill'?(dia||5):null};
  S.machines.push(m);S.selectedMachineId=m.id;
  refresh();
  toast(type==='drill'
    ?t('slots.030', { 0: m.dia })
    :t('slots.031'));
}
export function renderMachineUI(){
  const list=$('#machineList');if(!list)return;
  const inst=sel();
  $('#applyMachines').disabled=!S.machines.length;
  if(!inst){list.innerHTML='<p class="note">'+t('slots.014')+'</p>';return;}
  if(S.auxForUid!==inst.uid&&S.machines.length){
    list.innerHTML='<p class="note">'+t('slots.032')+'</p>';return;
  }
  if(!S.machines.length){
    list.innerHTML='<p class="note">'+t('slots.033')+'</p>';
    return;
  }
  const eff=springEffective(inst);
  list.innerHTML=S.machines.map((m,i)=>{
    const st=machineStatus(inst,m,eff);
    const label=m.type==='drill'?t('slots.034')+fmt(m.dia,0):t('slots.035');
    return '<div class="aux-row'+(m.id===S.selectedMachineId?' sel':'')+'" data-machine-row="'+m.id+'" role="button" tabindex="0" style="flex-wrap:wrap">'
      +'<span class="aid" style="color:var(--machine-ink)">M'+(i+1)+'</span>'
      +'<span class="ameta">'+label+' ・ ('+fmt(m.x,1)+', '+fmt(m.y,1)+') ・ '
      +(st.ok?t('slots.036'):'⚠ '+listJoin(st.errors))+'</span><span class="sp"></span>'
      +(m.type==='drill'
        ?'<select data-machine-dia="'+m.id+'" aria-label="'+t('slots.037')+'" style="width:auto">'
          +[5,5.5,6].map(d=>'<option value="'+d+'"'+(m.dia===d?' selected':'')+'>Ø'+d+'</option>').join('')+'</select>'
        :'')
      +'<button data-machine-del="'+m.id+'" aria-label="'+t('slots.038')+'" style="border:1px solid var(--line2);background:var(--surface);border-radius:6px;width:36px;height:36px">✕</button></div>';
  }).join('');
  $$('#machineList [data-machine-row]').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button,select'))return;
    S.selectedMachineId=parseInt(el.dataset.machineRow);renderMachineUI();draw();
  });
  $$('#machineList [data-machine-dia]').forEach(el=>el.onchange=()=>{
    const m=S.machines.find(q=>q.id===parseInt(el.dataset.machineDia));if(!m)return;
    pushHistory();m.dia=parseFloat(el.value);refresh();
  });
  $$('#machineList [data-machine-del]').forEach(b=>b.onclick=()=>{
    pushHistory();
    S.machines=S.machines.filter(q=>q.id!==parseInt(b.dataset.machineDel));
    if(!S.machines.find(q=>q.id===S.selectedMachineId))
      S.selectedMachineId=S.machines.length?S.machines[S.machines.length-1].id:null;
    refresh();toast(t('slots.039'));
  });
}
$$('[data-add-drill]').forEach(b=>b.onclick=()=>addMachine('drill',parseFloat(b.dataset.addDrill)));
$('#addChamfer').onclick=()=>addMachine('chamfer');
$('#applyMachines').onclick=applyMachines;

export function drawCutoutsMachines(){
  const inst=auxInst();
  if(!inst||!inst.visible)return;
  const eff=springEffective(inst);
  S.cutouts.forEach((cut,idx)=>{
    const st=cutoutStatus(inst,cut,eff);
    if(st.ok)drawMergedOpening(inst,st.cut,CV.cutout);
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
    const label='C'+(idx+1)+' '+t('slots.040');
    ctx.font='700 11.5px "IBM Plex Mono",monospace';ctx.textAlign='center';
    const tw=ctx.measureText(label).width+16;
    const lx=clamp(cp[0],tw/2+4,Math.max(tw/2+4,canvas.clientWidth-tw/2-4));
    const ly=clamp(cp[1],14,Math.max(14,canvas.clientHeight-14));
    ctx.fillStyle=inside?CV.cutoutStrong:CV.warn;
    ctx.beginPath();ctx.roundRect(lx-tw/2,ly-10,tw,20,10);ctx.fill();
    ctx.fillStyle='#fff';ctx.fillText(label,lx,ly+4);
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
  S.machines.forEach((m,idx)=>{
    const cp=W2S(xform(inst,[m.x,m.y]));
    const st=machineStatus(inst,m,eff);
    ctx.save();
    if(m.type==='drill'){
      const r=Math.max((m.dia||5)/2*S.view.scale,7);
      ctx.beginPath();ctx.arc(cp[0],cp[1],r,0,Math.PI*2);
      ctx.fillStyle=st.ok?CV.warnFill:CV.removeFillStrong;
      ctx.fill();
      ctx.strokeStyle=st.ok?CV.warn:CV.removeInk;
      ctx.lineWidth=m.id===S.selectedMachineId?3:2.2;ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cp[0]-r-5,cp[1]);ctx.lineTo(cp[0]+r+5,cp[1]);
      ctx.moveTo(cp[0],cp[1]-r-5);ctx.lineTo(cp[0],cp[1]+r+5);
      ctx.strokeStyle='rgba(255,255,255,.9)';ctx.lineWidth=1.6;ctx.stroke();
    }else{
      ctx.translate(cp[0],cp[1]);ctx.rotate(Math.PI/4);
      ctx.fillStyle=CV.warnFill;
      ctx.strokeStyle=CV.warn;ctx.lineWidth=m.id===S.selectedMachineId?3:2.2;
      ctx.beginPath();ctx.rect(-9,-9,18,18);ctx.fill();ctx.stroke();
      ctx.rotate(-Math.PI/4);ctx.translate(-cp[0],-cp[1]);
    }
    const label='M'+(idx+1)+' '+(m.type==='drill'?'Ø'+fmt(m.dia,0):t('slots.041'));
    ctx.font='700 11.5px "IBM Plex Mono",monospace';ctx.textAlign='center';
    const tw=ctx.measureText(label).width+16;
    const lx=clamp(cp[0],tw/2+4,Math.max(tw/2+4,canvas.clientWidth-tw/2-4));
    const ly=clamp(cp[1]-26,14,Math.max(14,canvas.clientHeight-14));
    ctx.fillStyle=st.ok?CV.machineStrong:CV.removeInk;
    ctx.beginPath();ctx.roundRect(lx-tw/2,ly-10,tw,20,10);ctx.fill();
    ctx.fillStyle='#fff';ctx.fillText(label,lx,ly+4);
    ctx.restore();
  });
}

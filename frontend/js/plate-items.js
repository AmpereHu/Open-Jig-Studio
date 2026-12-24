// Open Jig Studio — the machining items of a plate (cut lines, holes, openings): listed under its layer, picked and copied onto other plates.
import { CV } from './app.js';
import { W2S, ctx, draw, hitTest, outlineScreenPath, refresh } from './canvas2d.js';
import { recordStep } from './diff.js';
import { closePanels } from './layout.js';
import { currentPage } from './pages.js';
import { cutPaths, linePath, moveLine } from './curves.js';
import { cloneJSON, cutHoles, pointInPolyInclusive, polyEdgeDist, simplifyCollinear } from './geometry.js';
import { auxDescribe, designCut, jigPieces, planNewHoles, renderToolHint, setTool, splitIntoJigs, defaultJigName } from './guide-lines.js';
import { cutSides, pathDist } from './jig-hold.js';
import { isPocket } from './jig-pocket.js';
import { drawOrder, plateLabel } from './objects.js';
import { bakeOpening, checkOpening } from './slots.js';
import { $, $$, S, assignDesignLists, bboxOf, centroid, clearPendingDesign, escapeHTML, fmt, invXform, pointInPoly, polyArea, pushHistory, sel, selCoil, toast, xform } from './state.js';
import { listJoin, t } from './i18n.js';

/* ---------- items ----------
   Holes and openings are read from the geometry of the plate, so they need no record of their own.
   Cut lines come from inst.cuts, written when a cut is applied, and from the guide lines still being
   designed. A straight side of the outline can serve as a cut line as well: the only way to copy a
   cut from a plate that has no record of it.
   Keys: c<n> recorded cut, p<id> pending guide line, e<n> outline side, h<n> hole, s<n> opening. */
const EDGE_MIN=3;        // mm; shorter sides are parts of curves
const SAME_POS=0.01;     // mm; items closer than this are the same one
const CUT_NOTHING=0.01;  // mm²; a line that removes less leaves the plate as it is
export function plateItems(inst){
  const inside=(x,y)=>pointInPoly(x,y,inst.outline),cut=cutHoles(inst.holes,inst.slots);
  const items=(inst.cuts||[]).map((line,i)=>({key:'c'+i,type:'cut',line}));
  if(S.auxForUid===inst.uid)S.auxLines.forEach(line=>items.push({key:'p'+line.id,type:'cut',line,pending:true}));
  inst.holes.forEach((hole,i)=>{if(cut.includes(hole)&&inside(hole[0],hole[1]))items.push({key:'h'+i,type:'hole',hole});});
  inst.slots.forEach((poly,i)=>{if(inside(...centroid(poly)))items.push({key:'s'+i,type:'slot',poly});});
  // sides already covered by a recorded cut are left out
  const loop=simplifyCollinear(inst.outline),keep=polyArea(loop)>0?1:-1,onCut=cutSides(loop,inst.cuts);
  loop.forEach((a,i)=>{
    const b=loop[(i+1)%loop.length];
    if(Math.hypot(b[0]-a[0],b[1]-a[1])<EDGE_MIN||onCut[i])return;
    items.push({key:'e'+i,type:'edge',line:{kind:'line',pts:[a,b],removeSign:keep,mirror:false}});
  });
  return items;
}

/* ---------- copy ----------
   place 'same': the item lands where it is in the world, so stacked plates stay aligned whatever
   their angle or side. 'center': it keeps its coordinates relative to the plate. */
function relocator(source,target,place){
  if(place==='center')return{f:p=>p,flips:false};
  return{f:p=>invXform(target,xform(source,p)),flips:!!source.flip!==!!target.flip};
}
export function relocateLine(line,source,target,place){
  const{f,flips}=relocator(source,target,place),{id,datumIdx,tag,...rest}=line;
  return moveLine(rest,f,flips);
}
const sameLoop=(a,b)=>a.length===b.length&&a.every(p=>b.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<SAME_POS));
/* What copying items onto target would do, without doing it. Every item gets a status: 'add', 'same'
   (the target has it already) or 'bad' (it does not fit; the reason is in errors). pieces is the
   target afterwards, in the form splitIntoJigs() takes. reverse: the cut lines, taken together, keep
   the part they would otherwise remove. */
export function planCopy(source,items,target,place,reverse=false){
  const{f,flips}=relocator(source,target,place),clean=p=>f(p).map(v=>Math.round(v*1e6)/1e6);
  const out=items.map(item=>({key:item.key,type:item.type,status:'bad',
    ...(item.line?{line:relocateLine(item.line,source,target,place)}:{}),
    ...(item.hole?{hole:[...clean(item.hole.slice(0,2)),item.hole[2]]}:{}),
    ...(item.poly?{poly:flips?item.poly.map(clean).reverse():item.poly.map(clean)}:{})}));
  const errors=[],fail=msg=>{if(!errors.includes(msg))errors.push(msg);};
  const cutBy=(list,rev=false)=>designCut(target,list.map((q,i)=>({...q.line,id:i+1})),rev);
  // each line by itself first: it must leave something of the plate, and remove something
  out.filter(q=>q.line).forEach(q=>{
    const cut=cutBy([q]);
    if(cut.invalid.length)fail(t('copy.errLine'));
    else if(cut.area<5&&!reverse)fail(t('copy.errAll'));
    else q.status=cut.removedArea<CUT_NOTHING?'same':'add';
  });
  const withStatus=s=>out.filter(q=>q.line&&q.status===s);
  let lines=withStatus('add'),cut=lines.length?cutBy(lines,reverse):null;
  const drop=(list,status,msg)=>{if(msg)fail(msg);list.forEach(q=>{q.status=status;});lines=[];cut=null;};
  if(!cut){if(reverse&&withStatus('same').length)drop(withStatus('same'),'bad',t('copy.errAll'));} // the lines keep all of it
  else if(cut.ring)drop(lines,'bad',t('copy.errRing'));
  else if(cut.area<5)drop(lines,'bad',t('copy.errAll'));
  else if(cut.removedArea<CUT_NOTHING)drop(lines,'same');
  const pieces=cut?cut.pieces.map(q=>({...q,holes:q.holes.slice(),slots:q.slots.slice()}))
    :[{outline:target.outline,holes:target.holes.slice(),slots:target.slots.slice(),curves:target.curves||[],holeIndices:target.holes.map((_,i)=>i),bbox:bboxOf(target.outline)}];
  const pieceAt=(x,y)=>pieces.find(q=>pointInPolyInclusive(x,y,q.outline,1e-7));
  out.filter(q=>q.poly).forEach(q=>{
    if(target.slots.some(s=>sameLoop(q.poly,s))){q.status='same';return;}
    const pc=pieceAt(...centroid(q.poly));if(!pc){fail(t('slots.045'));return;}
    const st={errors:[],warns:[],notes:[]};
    checkOpening(q.poly,pc.outline,pc,(list,msg)=>{if(!list.includes(msg))list.push(msg);},st);
    if(st.errors.length){st.errors.forEach(fail);return;}
    bakeOpening(q.poly,pc.holes,pc.slots,()=>{});q.status='add';
  });
  out.filter(q=>q.hole).forEach(q=>{
    const[x,y,r]=q.hole;
    if(target.holes.some(h=>Math.hypot(h[0]-x,h[1]-y)<SAME_POS&&Math.abs(h[2]-r)<SAME_POS)){q.status='same';return;}
    const pc=pieceAt(x,y);if(!pc){fail(t('slots.097'));return;}
    const plan=planNewHoles(pc,[q.hole]);
    if(plan.errors.length){plan.errors.forEach(fail);return;}
    pc.holes=plan.holes;pc.slots=plan.slots;q.status='add';
  });
  const count=status=>out.filter(q=>q.status===status).length;
  return{items:out,pieces,cut,reverse:reverse&&!!cut,lines:lines.map(({line})=>reverse?{...line,removeSign:-line.removeSign}:line),add:count('add'),same:count('same'),bad:count('bad'),errors};
}
// The result in words: what is added, how many items are already there or do not fit, and why.
function planText(plan){
  const n=type=>plan.items.filter(q=>q.status==='add'&&q.type===type).length,cuts=n('cut')+n('edge');
  const parts=[cuts&&t('copy.cuts',{0:cuts}),n('hole')&&t('copy.holes',{0:n('hole')}),n('slot')&&t('copy.slots',{0:n('slot')})].filter(Boolean);
  return [parts.length?t('copy.adds',{0:listJoin(parts)}):t('copy.nothing'),
    plan.reverse&&t('copy.reversed'),
    plan.pieces.length>1&&t('copy.pieces',{0:plan.pieces.length}),
    plan.same&&t('copy.same',{0:plan.same}),
    plan.bad&&t('copy.bad',{0:plan.bad})+t('punct.open')+listJoin(plan.errors)+t('punct.close')].filter(Boolean).join(t('punct.clauseSep'));
}
// A copy of the plate with what planCopy() worked out for it, when that leaves it in one piece.
export function pastedPlate(plate,plan){
  if(plan.cut)return jigPieces(plate,plan.pieces,plan.lines)[0];
  const[{holes,slots}]=plan.pieces;
  return{...cloneJSON(plate),holes,slots,isJig:!!plate.isJig||plan.items.some(q=>q.poly&&q.status==='add')};
}
export function applyPaste(target,{place,reverse}=S.paste){
  const source=pickSource();if(!source||!target||target===source)return;
  const plan=planCopy(source,pickedItems(),target,place,reverse);
  if(!plan.add){toast(planText(plan));return;}
  if(plan.cut&&isPocket(target)){toast(t('pocket.fixed'));return;}
  pushHistory();
  // over: the plate now shows the result; pointing at it again asks for a new preview
  S.paste.over=null;S.paste.last=plan.cut?{uid:target.uid,was:cloneJSON(target),place,reverse,before:S.undoStack[S.undoStack.length-1]}:null;
  const label=plateLabel(target);
  let dropped=false;
  recordStep(target,{kind:'paste',reverse:!!reverse,items:plan.items.filter(q=>q.status==='add').map(({type,line,hole,poly})=>({type,...(line?{line}:hole?{hole}:{poly})}))});
  if(plan.cut){
    // the pieces get new origins and hole numbers, which a design pending on this plate refers to
    dropped=S.auxForUid===target.uid&&!!(S.auxLines.length||S.springSlots.length||S.cutouts.length||S.marks.length);
    if(S.auxForUid===target.uid)clearPendingDesign();
    splitIntoJigs(target,plan.pieces,plan.lines);
  }else{
    const[pc]=plan.pieces;
    target.holes=pc.holes;target.slots=pc.slots; // added at the end: existing hole numbers stay valid
    if(plan.items.some(q=>q.poly&&q.status==='add')){target.isJig=true;if(!target.jigName)target.jigName=defaultJigName(target.srcId);}
  }
  refresh();
  toast(label+t('punct.colon')+planText(plan)+(dropped?t('punct.clauseSep')+t('guide.066'):''));
}
/* The cut copied last, while it can still be changed over: nothing was edited or undone since, and no
   other plate is being previewed. */
function lastCut(){
  const{last,over}=S.paste;
  if(!last||S.undoStack[S.undoStack.length-1]!==last.before)return null;
  return over===null||over===last.uid&&!pastePlan()?.add?last:null;
}
/* Keep the other side. Right after a cut was copied this changes that plate, worked out from the
   plate as it was before, and stays one undo step; otherwise it is a setting for the next plate. */
export function flipCopy(){
  if(!S.paste)return;
  const last=lastCut();
  if(!last){S.paste.reverse=!S.paste.reverse;renderCopyBar();draw();return;}
  const reverse=!last.reverse,plan=planCopy(pickSource(),pickedItems(),last.was,last.place,reverse);
  if(!plan.cut){toast(planText(plan));return;}
  S.undoStack.pop();assignDesignLists(JSON.parse(last.before));S.paste.reverse=reverse;
  applyPaste(S.instances.find(i=>i.uid===last.uid),{place:last.place,reverse});
}

/* ---------- picking ---------- */
function itemsSig(inst){return JSON.stringify([inst.outline,inst.holes,inst.slots,inst.cuts,S.auxForUid===inst.uid?S.auxLines:0]);}
function pickSource(){return S.pick&&S.instances.find(i=>i.uid===S.pick.uid)||null;}
function pickedItems(){
  const source=pickSource();
  return source?plateItems(source).filter(q=>S.pick.keys.includes(q.key)):[];
}
// Keys are positions in lists: drop the pick when its plate changed or is no longer the selected one.
export function syncPick(){
  const source=pickSource();
  if(!source||!S.pick.keys.length||S.selectedUid!==source.uid||(S.pick.sig??=itemsSig(source))!==itemsSig(source)){S.pick=null;S.paste=null;}
}
// The layers of a phone open over any tool; copying belongs to the move tool.
function leaveTool(){if(S.tool!=='move')setTool('move');}
export function pickItems(inst,keys){
  S.selectedCoilId=null;
  S.pick=keys.length?{uid:inst.uid,keys,sig:itemsSig(inst)}:null;
  refresh();
}
export function togglePick(inst,key){
  leaveTool();
  const keys=S.pick&&S.pick.uid===inst.uid?S.pick.keys:[];
  pickItems(inst,keys.includes(key)?keys.filter(k=>k!==key):[...keys,key]);
}
export function startPaste(){
  S.paste={place:'same',reverse:false,over:null,last:null};S.penDraft=null;S.itemHover=null;S.colorFor=null;
  closePanels();refresh();
}
export function endCopy(){
  if(!S.pick&&!S.paste)return;
  S.pick=S.paste=null;refresh();
}

/* ---------- pointer ---------- */
const PICK_PX=8;
// The item of the selected plate under a screen point, unless a plate on top of it covers the spot.
export function itemAt(x,y,wx,wy){
  const inst=sel();if(!inst||!inst.visible||S.paste||S.penDraft)return null;
  const top=hitTest(wx,wy),order=drawOrder();
  if(top&&order.indexOf(top)>order.indexOf(inst))return null;
  const p=invXform(inst,[wx,wy]),reach=PICK_PX/S.view.scale,items=plateItems(inst);
  const near=(list,dist)=>list.reduce((best,item)=>{const d=dist(item);return d<=(best?best.d:reach)?{item,d}:best;},null);
  const hit=near(items.filter(q=>q.hole),({hole:h})=>Math.hypot(p[0]-h[0],p[1]-h[1])-h[2])
    ||near(items.filter(q=>q.poly),q=>pointInPoly(p[0],p[1],q.poly)?0:Infinity)
    ||near(items.filter(q=>q.pending),q=>pathDist(p,linePath(q.line)))
    // a recorded cut shows as the part of the outline it made
    ||(polyEdgeDist(p[0],p[1],inst.outline)<=reach?near(items.filter(q=>q.line&&!q.pending),q=>Math.min(...cutPaths(q.line,q.type==='cut'?1000:0).map(path=>pathDist(p,path)))):null);
  return hit?hit.item.key:null;
}
// The plate a click would copy onto: the topmost one there, looking through the source.
export function pasteTargetAt(wx,wy){return hitTest(wx,wy,i=>i!==pickSource());}
export function setItemHover(key){
  if(key===S.itemHover)return;
  S.itemHover=key;markHover();draw();
}
export function setPasteOver(uid){
  if(!S.paste||uid===S.paste.over)return;
  S.paste.over=uid;markHover();renderCopyBar();draw();
}
// A click shows the preview first unless the pointer already did: on touch screens the first tap previews.
export function pasteClick(uid){
  const target=S.instances.find(i=>i.uid===uid);
  if(!target||target===pickSource())return;
  if(!target.visible){toast(t('copy.hidden'));return;}
  if(S.paste.over!==uid)setPasteOver(uid);else applyPaste(target);
}
export function pasteReady(){const plan=pastePlan();return !!plan&&plan.add>0;}

/* ---------- drawing ---------- */
const pasteMemo={key:'',plan:null};
function pasteTarget(){return S.paste&&S.instances.find(i=>i.uid===S.paste.over&&i.visible)||null;}
// The plan for the previewed plate; asked for on every frame, worked out when something changed.
function pastePlan(){
  const source=pickSource(),target=pasteTarget();if(!source||!target)return null;
  const pose=i=>[i.uid,i.x,i.y,i.rot,i.flip];
  const key=JSON.stringify([S.locale,S.paste.place,S.paste.reverse,S.pick.keys,pose(source),itemsSig(source),pose(target),itemsSig(target)]);
  if(pasteMemo.key!==key){pasteMemo.key=key;pasteMemo.plan=planCopy(source,pickedItems(),target,S.paste.place,S.paste.reverse);}
  return pasteMemo.plan;
}
function strokeLoop(inst,pts,closed=true){
  ctx.beginPath();
  pts.forEach((p,i)=>{const s=W2S(xform(inst,p));if(i)ctx.lineTo(s[0],s[1]);else ctx.moveTo(s[0],s[1]);});
  if(closed)ctx.closePath();
}
// A cut line, hole or opening on inst: a light rim under the colour keeps it readable on any plate.
function drawItem(inst,item,color,{width=3,dash=[],fill=false}={}){
  const paths=item.line?cutPaths(item.line,item.type==='edge'?0:6/S.view.scale):[item.poly];
  const trace=k=>{
    if(!item.hole){strokeLoop(inst,paths[k],!item.line);return;}
    const c=W2S(xform(inst,item.hole));
    ctx.beginPath();ctx.arc(c[0],c[1],Math.max(item.hole[2]*S.view.scale,3),0,Math.PI*2);
  };
  (item.hole?[0]:paths).forEach((_,k)=>{
    trace(k);
    if(fill&&!item.line){ctx.save();ctx.globalAlpha=0.45;ctx.fillStyle=color;ctx.fill();ctx.restore();}
    ctx.setLineDash([]);ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=width+2.5;ctx.stroke();
    ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  });
}
function drawCross(inst,item,color){
  const at=item.hole||item.poly&&centroid(item.poly);if(!at)return;
  const c=W2S(xform(inst,at)),a=6;
  ctx.setLineDash([]);ctx.strokeStyle=color;ctx.lineWidth=2.4;
  ctx.beginPath();ctx.moveTo(c[0]-a,c[1]-a);ctx.lineTo(c[0]+a,c[1]+a);ctx.moveTo(c[0]+a,c[1]-a);ctx.lineTo(c[0]-a,c[1]+a);ctx.stroke();
}
// Above all plates: the hovered and picked items of the source, and the preview on the target.
export function drawPlateItems(){
  const source=sel();if(!source||!source.visible||S.penDraft)return;
  ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
  if(S.pick||S.itemHover){
    const keys=S.pick?S.pick.keys:[];
    plateItems(source).forEach(item=>{
      const hover=item.key===S.itemHover;
      if(hover||keys.includes(item.key))drawItem(source,item,CV.pillAccent,{width:hover?4:3,fill:keys.includes(item.key)});
    });
  }
  const target=pasteTarget(),plan=pastePlan();
  if(plan){
    if(plan.cut){ // removed part
      const path=outlineScreenPath(target);
      plan.pieces.forEach(q=>{q.outline.forEach((p,i)=>{const s=W2S(xform(target,p));if(i)path.lineTo(s[0],s[1]);else path.moveTo(s[0],s[1]);});path.closePath();});
      ctx.fillStyle='rgba('+CV.removeRGB+',0.45)';ctx.fill(path,'evenodd');
    }
    ctx.strokeStyle=CV.pillAccent;ctx.lineWidth=2.4;ctx.setLineDash([7,5]);ctx.stroke(outlineScreenPath(target));
    plan.items.forEach(q=>{
      const look={add:[q.line?CV.removeInk:CV.keepPill,{fill:true}],same:['#6b737c',{width:2,dash:[4,5]}],bad:[CV.removeInk,{width:2}]}[q.status];
      drawItem(target,q,...look);if(q.status==='bad')drawCross(target,q,CV.removeInk);
    });
  }
  ctx.restore();
}
// The name labels would cover the middle of the two plates being compared; the bar names the target.
// They would cover the springs as well; the panel names what moves.
export function plateLabelHidden(inst){return S.tool==='motion'&&(S.motions.length>0||S.coils.length>0)||!!S.paste&&(inst.uid===S.pick.uid||inst.uid===S.paste.over);}
// While copying, the source is see-through: the target often lies right below it.
export function plateAlpha(inst){return S.paste&&S.pick&&inst.uid===S.pick.uid?0.3:1;}

/* ---------- layer list ---------- */
function itemLabel(item,i){
  if(item.hole)return{text:String(i+1),title:t('item.hole',{0:i+1,1:fmt(item.hole[2]*2,1),2:fmt(item.hole[0],1),3:fmt(item.hole[1],1)})};
  if(item.poly){
    const bb=bboxOf(item.poly);
    return{text:String(i+1),title:t('item.slot',{0:i+1,1:fmt(bb.w,1),2:fmt(bb.h,1),3:fmt((bb.x0+bb.x1)/2,1),4:fmt((bb.y0+bb.y1)/2,1)})};
  }
  const text=auxDescribe(item.line).canvas;
  return{text,title:text+(item.pending?t('punct.open')+t('item.pending')+t('punct.close'):'')};
}
// The items of the selected plate, below its row: with the move tool, which picks them on the canvas too.
// Hidden while copying, so the targets are close at hand.
export function itemsHTML(inst){
  if(inst.uid!==S.selectedUid||selCoil()||S.paste||S.tool!=='move'&&currentPage()!=='layers')return '';
  const items=plateItems(inst),picked=k=>!!S.pick&&S.pick.keys.includes(k);
  const group=(type,title)=>{
    const list=items.filter(q=>q.type===type);if(!list.length)return '';
    const all=list.every(q=>picked(q.key));
    return '<div class="item-group"><div class="item-head"><span>'+t(title)+' <small>'+list.length+'</small></span>'
      +(list.length>1?'<button class="item-all" data-item-all="'+type+'">'+t(all?'item.none':'item.all')+'</button>':'')+'</div><div class="item-chips">'
      +list.map((q,i)=>{
        const{text,title:tip}=itemLabel(q,i);
        return '<button class="item-chip'+(q.pending?' pending':'')+'" data-item="'+q.key+'" aria-pressed="'+picked(q.key)+'" aria-label="'+escapeHTML(tip)+'" title="'+escapeHTML(tip)+'">'+escapeHTML(text)+'</button>';
      }).join('')+'</div></div>';
  };
  const body=group('cut','item.cuts')+group('hole','item.holes')+group('slot','item.slots');
  return '<div class="items">'+body+'<p class="note">'+t(items.some(q=>q.type==='cut')||!inst.isJig?'item.hint':'item.hintEdge')+'</p></div>';
}
export function bindItems(){
  $$('#layerList [data-item]').forEach(b=>{
    const key=b.dataset.item;
    b.onclick=()=>{togglePick(sel(),key);const again=$('#layerList [data-item="'+key+'"]');if(again)again.focus();};
    b.onpointerenter=b.onfocus=()=>setItemHover(key);
    b.onpointerleave=b.onblur=()=>setItemHover(null);
  });
  $$('#layerList [data-item-all]').forEach(b=>b.onclick=()=>{
    const inst=sel(),type=b.dataset.itemAll,keys=plateItems(inst).filter(q=>q.type===type).map(q=>q.key),have=S.pick?S.pick.keys:[];
    const rest=have.filter(k=>!keys.includes(k));
    leaveTool();
    pickItems(inst,keys.every(k=>have.includes(k))?rest:[...rest,...keys]);
    const again=$('#layerList [data-item-all="'+type+'"]');if(again)again.focus();
  });
  if(S.paste)$$('#layerList [data-layer]').forEach(el=>{
    const uid=parseInt(el.dataset.layer);if(uid===S.pick.uid)return;
    el.onpointerenter=e=>{if(e.pointerType!=='touch')setPasteOver(uid);};
    el.onpointerleave=e=>{if(e.pointerType!=='touch')setPasteOver(null);};
  });
  markHover();
}
// Show in the list what the pointer is on, without rendering it again.
function markHover(){
  $$('#layerList [data-item]').forEach(b=>b.classList.toggle('hot',b.dataset.item===S.itemHover));
  $$('#layerList [data-layer]').forEach(el=>el.classList.toggle('target',!!S.paste&&parseInt(el.dataset.layer)===S.paste.over));
}

/* ---------- bar on the canvas ---------- */
export function renderCopyBar(){
  const bar=$('#copyBar'),show=!!S.pick&&!S.penDraft,paste=S.paste;
  bar.style.display=show?'':'none';bar.classList.toggle('pasting',!!paste);
  if(!show)return;
  const items=pickedItems(),n=types=>items.filter(q=>types.includes(q.type)).length;
  const cuts=n(['cut','edge']),holes=n(['hole']),slots=n(['slot']);
  const what=listJoin([cuts&&t('copy.cuts',{0:cuts}),holes&&t('copy.holes',{0:holes}),slots&&t('copy.slots',{0:slots})].filter(Boolean));
  const plan=pastePlan(),last=paste&&lastCut(),side=on=>on?[t('copy.reversed')]:[],say=list=>list.join(t('punct.clauseSep'));
  const info=!paste?t('copy.picked',{0:what})
    :last?plateLabel(last.was)+t('punct.colon')+say([t('copy.cutDone'),...side(last.reverse),t('copy.cutNext')])
    :plan?plateLabel(pasteTarget())+t('punct.colon')+planText(plan):say([t('copy.choose',{0:what}),...side(paste.reverse&&cuts)]);
  if($('#copyInfo').textContent!==info)$('#copyInfo').textContent=info;
  $('#copyStart').style.display=paste?'none':'';
  $('#copyPlace').style.display=paste?'':'none';
  $('#copyFlip').style.display=paste&&cuts?'':'none';
  $$('#copyPlace button').forEach(b=>{const on=!!paste&&b.dataset.place===paste.place;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  $('#copyEnd').textContent=t(paste?'html.228':'html.230');
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initPlateItems(){
  $('#copyStart').onclick=()=>{
    if(S.instances.length<2){toast(t('copy.noTarget'));return;}
    startPaste();
  };
  $('#copyEnd').onclick=endCopy;$('#copyFlip').onclick=flipCopy;
  $$('#copyPlace button').forEach(b=>b.onclick=()=>{if(S.paste){S.paste.place=b.dataset.place;renderCopyBar();draw();}});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||S.modalOpen||S.penDraft||!S.pick||$('.overlay.open'))return;
    endCopy();
  });
}

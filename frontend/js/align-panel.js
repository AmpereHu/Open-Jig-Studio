// Open Jig Studio — lining a plate up with the chassis: the list of suggested positions, choosing two
// pairs of holes by hand, and the preview on the canvas. The plate panel shows it in place of its fields.
import { CV } from './app.js';
import { W2S, ctx, pressTap, refresh } from './canvas2d.js';
import { CHASSIS_ALIGN, alignCandidates, alignPlates, matchHoles, twoHoleFit } from './chassis-align.js';
import { chassisAnchors, chassisShown } from './chassis.js';
import { nearestHole } from './guide-lines.js';
import { objectName } from './objects.js';
import { $, $$, S, escapeHTML, fmt, isTypingTarget, normDeg, noteHTML, objectPlates, pushHistory, sel, toast, xform } from './state.js';
import { t } from './i18n.js';

/* S.align, while the list is open: {uid, anchors, cands, pick, manual, steps, flip}. anchors: the chassis
   holes (world) when it opened; cands: alignCandidates(), null while it is still searching; pick: index of the candidate shown, or null;
   manual: choosing two pairs of holes by hand, steps being [plate hole, chassis hole, plate hole,
   chassis hole] as far as chosen (indices) and flip whether the plate is turned over for it. Not saved. */
export function alignOpen(){
  const a=S.align,inst=sel();
  return !!a&&!!inst&&inst.uid===a.uid&&S.tool==='move'&&chassisShown();
}
// The button of the plate panel, or why it cannot be used.
export function alignButtonHTML(inst){
  if(!chassisShown())return'';
  const ok=chassisAnchors().length>=2;
  return'<button class="btn" id="alignOpen"'+(ok?'':' disabled')+'>'+t('align.open')+'</button>'
    +(ok?'':noteHTML(t('align.noHoles')));
}
export function bindAlignButton(inst){
  const b=$('#alignOpen');if(!b)return;
  b.onclick=()=>{
    const anchors=chassisAnchors().map(p=>p.slice()),loose=(inst.objId??null)===null,flip=!!inst.flip;
    const a=S.align={uid:inst.uid,anchors,cands:null,pick:null,manual:false,steps:[],flip};
    refresh(); // paints the searching state before the search blocks the page
    requestAnimationFrame(()=>setTimeout(()=>{
      if(S.align!==a||a.uid!==inst.uid)return; // closed, or another plate, meanwhile
      a.cands=alignCandidates(inst.holes,anchors,{canFlip:loose,flip});
      a.pick=a.cands.length?0:null;
      refresh();
    },0));
  };
}
export function closeAlign(){if(!S.align)return;S.align=null;refresh();}
// The manual fit once both pairs are chosen: twoHoleFit() with the plate's holes that it matches.
function manualFit(inst){
  const a=S.align,s=a.steps;if(s.length<4)return null;
  const fit=twoHoleFit([{hole:inst.holes[s[0]],anchor:a.anchors[s[1]]},{hole:inst.holes[s[2]],anchor:a.anchors[s[3]]}],a.flip);
  return{...fit,pairs:matchHoles(inst.holes,a.anchors,fit)};
}
// Where the preview puts the plate: {x, y, rot, flip, pairs}, or null.
function alignPose(inst){
  const a=S.align;if(!a)return null;
  if(a.manual)return manualFit(inst);
  return a.pick===null||!a.cands?null:a.cands[a.pick]||null;
}
const ALIGN_STEPS=['align.step0','align.step1','align.step2','align.step1'];
export function renderAlignPanel(inst){
  const a=S.align,body=$('#selBody'),loose=(inst.objId??null)===null,pose=alignPose(inst);
  let html='<div class="sel-head"><span class="name">'+t('align.open')+'</span></div>'
    +(loose?'':noteHTML(t('align.object',{0:escapeHTML(objectName(S.objects.find(o=>o.id===inst.objId)))})))
    +'<div class="seg" id="alignMode"><button data-align-mode="auto" class="'+(a.manual?'':'on')+'" aria-pressed="'+!a.manual+'">'+t('align.auto')+'</button>'
    +'<button data-align-mode="manual" class="'+(a.manual?'on':'')+'" aria-pressed="'+a.manual+'">'+t('align.manual')+'</button></div>';
  if(!a.manual){
    html+=!a.cands?noteHTML(t('align.searching'))
      :a.cands.length?'<div class="align-list">'+a.cands.map((c,i)=>
      '<button class="align-row'+(i===a.pick?' on':'')+'" data-align-pick="'+i+'" aria-pressed="'+(i===a.pick)+'"><span class="n">'+(i+1)+'</span>'
      +'<span>'+t('align.row',{0:c.pairs.length,1:fmt(c.mean,3)})+(c.flip!==!!inst.flip?t('punct.clauseSep')+t('align.turned'):'')+'</span></button>').join('')+'</div>'
      :noteHTML(t('align.none'));
  }else{
    const s=a.steps,fit=manualFit(inst);
    html+=(loose?'<label class="check-row"><input type="checkbox" id="alignFlip"'+(a.flip?' checked':'')+'><span>'+t('align.flip')+'</span></label>':'')
      +noteHTML(s.length<4?t(ALIGN_STEPS[s.length]):t('align.picked'))
      +(fit?'<p class="'+(fit.d>CHASSIS_ALIGN.tol?'warn':'note')+'">'+t('align.diff',{0:fmt(fit.d,3)})+t('punct.clauseSep')+t('align.others',{0:Math.max(0,fit.pairs.length-2)})+'</p>':'');
  }
  html+='<div class="grid2"><button class="btn primary" id="alignApply"'+(pose?'':' disabled')+'>'+t('align.apply')+'</button>'
    +'<button class="btn" id="alignDone">'+t('align.done')+'</button></div>'
    +'<details class="help"><summary>'+t('align.help')+'</summary><p>'+t('align.helpMore',{0:CHASSIS_ALIGN.tol})+'</p></details>';
  body.innerHTML=html;
  $$('#alignMode [data-align-mode]').forEach(b=>b.onclick=()=>{a.manual=b.dataset.alignMode==='manual';refresh();});
  $$('#selBody [data-align-pick]').forEach(b=>b.onclick=()=>{a.pick=+b.dataset.alignPick;refresh();});
  const flip=$('#alignFlip');if(flip)flip.onchange=()=>{a.flip=flip.checked;refresh();};
  $('#alignApply').onclick=()=>applyAlign(inst);
  $('#alignDone').onclick=closeAlign;
}
function applyAlign(inst){
  const pose=alignPose(inst);if(!pose)return;
  pushHistory();
  const obj=(inst.objId??null)===null?null:S.objects.find(o=>o.id===inst.objId);
  const turn=alignPlates(obj?objectPlates(obj.id):[inst],inst,obj?{...pose,flip:inst.flip}:pose);
  if(obj)obj.rot=normDeg((obj.rot||0)+turn);
  S.align=null;
  refresh();toast(t('align.applied',{0:pose.pairs.length,1:fmt(turn,1)}));
}
/* A press on the canvas while choosing holes by hand: a plate hole or a chassis hole, whichever is
   next, picked on release; elsewhere the board pans. false when the list is not choosing. */
export function alignPress(x,y,wx,wy){
  if(!alignOpen()||!S.align.manual||S.align.steps.length>=4)return false;
  const a=S.align,inst=sel(),s=a.steps;
  if(s.length%2===0){
    const hit=nearestHole(inst,[wx,wy],22);
    if(!hit||s.length===2&&hit.idx===s[0])return false;
    pressTap(x,y,()=>{s.push(hit.idx);refresh();});
    return true;
  }
  let best=null;
  a.anchors.forEach((p,i)=>{const q=W2S(p),d=Math.hypot(q[0]-x,q[1]-y);if(d<=22&&(i!==s[1])&&(!best||d<best.d))best={i,d};});
  if(!best)return false;
  pressTap(x,y,()=>{s.push(best.i);refresh();});
  return true;
}
// The plate where the chosen position puts it, its matched holes green and the others grey; while
// choosing by hand, the holes chosen so far.
export function drawAlignPreview(){
  if(!alignOpen())return;
  const a=S.align,inst=sel(),pose=alignPose(inst);
  ctx.save();
  if(pose){
    const at={...inst,x:pose.x,y:pose.y,rot:pose.rot,flip:pose.flip},pts=inst.outline.map(p=>W2S(xform(at,p)));
    ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();
    ctx.fillStyle=CV.selBox;ctx.globalAlpha=0.18;ctx.fill();ctx.globalAlpha=1;
    ctx.strokeStyle=CV.sel;ctx.lineWidth=2;ctx.setLineDash([7,4]);ctx.stroke();ctx.setLineDash([]);
    const matched=new Set(pose.pairs.map(q=>q.hole));
    inst.holes.forEach((h,i)=>{
      const c=W2S(xform(at,h)),r=Math.max(h[2]*S.view.scale,3);
      ctx.beginPath();ctx.arc(c[0],c[1],r,0,Math.PI*2);
      ctx.fillStyle=matched.has(i)?CV.keep:CV.pillNeutral;ctx.globalAlpha=matched.has(i)?0.85:0.6;ctx.fill();ctx.globalAlpha=1;
    });
  }
  if(a.manual){
    a.steps.forEach((idx,k)=>{
      const c=W2S(k%2===0?xform(inst,inst.holes[idx]):a.anchors[idx]),label=k<2?'A':'B';
      ctx.beginPath();ctx.arc(c[0],c[1],9,0,Math.PI*2);
      ctx.strokeStyle=k%2===0?CV.sel:CV.chassis;ctx.lineWidth=2.4;ctx.stroke();
      ctx.fillStyle=k%2===0?CV.sel:CV.chassis;ctx.font='700 11px "IBM Plex Mono",monospace';ctx.textAlign='center';
      ctx.fillText(label,c[0]+(k%2===0?-14:14),c[1]-12);
    });
  }
  ctx.restore();
}
function onAlignKey(e){
  if(e.key!=='Escape'||!alignOpen()||S.modalOpen||isTypingTarget(e.target)||$('.overlay.open'))return;
  const a=S.align;
  if(a.manual&&a.steps.length)a.steps.pop();
  else if(a.manual)a.manual=false;
  else{closeAlign();return;}
  refresh();
}
export function initAlignPanel(){
  document.addEventListener('keydown',onAlignKey);
}

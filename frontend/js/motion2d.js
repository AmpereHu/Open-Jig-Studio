// Open Jig Studio — the motion tool of the 2D canvas: the pivot, the travel and the springs are drawn on the board
// and put in their places there. The panel is the one of the 3D view, where the movement is tried.
import { CV } from './app.js';
import { S2W, W2S, canvas, ctx, drawPill, hitTest, pressTap, refresh } from './canvas2d.js';
import { nearestHoleAny } from './fit-tools.js';
import { renderToolHint } from './guide-lines.js';
import { boardToPlate, coilAt, coilEnds, movedPlates, movedPoint, openingAt } from './motion.js';
import { bindMotionPanel, changeMotion, motionNow, motionOf, motionPanelHTML, putCoil, selMotion, selMotionCoil } from './motion-panel.js';
import { $, D2R, S, fmt, isTypingTarget, pushHistory, selectObject, selectPlate, toast, worldOutline, xform } from './state.js';
import { t } from './i18n.js';
import { renderToolBar } from './tool-bar.js';
import { setTool3D } from './tools3d.js';
import { open3D } from './view3d.js';

const COIL_REACH=9; // px around a spring that count as it
const in3D=()=>$('#glOverlay').classList.contains('open');
// S.motionAsk: what the next tap on the board gives, 'pivot', 'coil' or null; not saved
export function askMotion(what){S.motionAsk=what;renderMotion2D();renderToolHint();renderToolBar();}

/* ---------- panel ---------- */
// The 3D view has the same fields with the same ids: only the panel in sight has them.
export function renderMotion2D(){
  if(!selMotion())S.motionAsk=null;
  const box=$('#motionBody'),on=S.tool==='motion'&&!in3D(),held=on&&box.contains(document.activeElement)?document.activeElement.id:'';
  if(!in3D())$('#glMotionBody').innerHTML='';
  box.innerHTML=on?motionPanelHTML(S.motionAsk):'';$('#motionTry').disabled=!selMotion();
  if(held&&document.getElementById(held))document.getElementById(held).focus({preventScroll:true});
  if(on)box.querySelectorAll('[data-coil-now]').forEach(el=>{const q=selMotion().coils.find(c=>c.id===Number(el.dataset.coilNow));el.textContent=fmt(q.len,1)+' mm';});
}

/* ---------- drawing ---------- */
const trace=pts=>{ctx.beginPath();pts.forEach((p,i)=>{const s=W2S(p);if(i)ctx.lineTo(s[0],s[1]);else ctx.moveTo(s[0],s[1]);});};
function drawCoil(coil,picked){
  const inst=S.instances.find(i=>i.uid===coil.uid),spec=S.springTable.coils.find(s=>s.key===coil.spec);if(!inst||!inst.visible||!spec)return;
  const ends=coilEnds(coil),a=xform(inst,ends.a),b=xform(inst,ends.b),l=Math.hypot(b[0]-a[0],b[1]-a[1])||1,u=[(b[0]-a[0])/l,(b[1]-a[1])/l];
  const at=(k,v)=>[a[0]+u[0]*l*k-u[1]*v,a[1]+u[1]*l*k+u[0]*v],n=2*Math.max(4,Math.round(spec.solid/spec.wire));
  const half=k=>((spec.shape==='barrel'?spec.end+(spec.od-spec.end)*Math.sin(Math.PI*k):spec.od)-spec.wire)/2,r=spec.od/2;
  trace([at(0,-r),at(1,-r),at(1,r),at(0,r)]);ctx.closePath();ctx.fillStyle='rgba(255,255,255,.82)';ctx.fill(); // a black spring shows on carbon too
  ctx.lineWidth=picked?2.4:1;ctx.strokeStyle=picked?CV.sel:'rgba(0,0,0,.45)';ctx.stroke();
  trace(Array.from({length:n+1},(_,k)=>at(k/n,k%2?half(k/n):-half(k/n))));ctx.lineWidth=Math.max(1.2,spec.wire*S.view.scale);ctx.strokeStyle=spec.color;ctx.lineJoin='round';ctx.stroke();
}
// The pivot with the angle it turns through, or the way it slides, and where the plates get to.
function drawTravel(m,model){
  const ends=[model.lo,model.hi].filter(q=>q);
  ctx.strokeStyle=CV.keep;ctx.fillStyle=CV.keep;
  ctx.save();ctx.setLineDash([5,4]);ctx.lineWidth=1.2;ctx.globalAlpha=0.75;
  movedPlates(m,S.instances).filter(i=>i.visible).forEach(i=>ends.forEach(q=>{trace(worldOutline(i).map(p=>movedPoint(model,p,q)));ctx.closePath();ctx.stroke();}));
  ctx.restore();
  if(model.turn){
    const c=W2S(model.pivot),r=34;
    if(ends.length){ctx.save();ctx.globalAlpha=0.35;ctx.beginPath();ctx.moveTo(c[0],c[1]);ctx.arc(c[0],c[1],r,-model.hi,-model.lo);ctx.closePath();ctx.fill();ctx.restore();}
    ctx.lineWidth=2.4;ctx.beginPath();ctx.arc(c[0],c[1],8,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(c[0],c[1],2.4,0,Math.PI*2);ctx.fill();
    return;
  }
  const plates=movedPlates(m,S.instances),o=[0,1].map(k=>plates.reduce((n,i)=>n+[i.x,i.y][k],0)/plates.length),p=[model.lo,model.hi].map(q=>W2S(movedPoint(model,o,q)));
  const c=W2S(o),d=[model.dir[0],-model.dir[1]];ctx.lineWidth=2.4;
  ctx.beginPath();ctx.moveTo(p[0][0],p[0][1]);ctx.lineTo(p[1][0],p[1][1]);ctx.stroke();
  [...p,c].forEach((s,i)=>{const h=i<2?8:4;ctx.beginPath();ctx.moveTo(s[0]-d[1]*h,s[1]+d[0]*h);ctx.lineTo(s[0]+d[1]*h,s[1]-d[0]*h);ctx.stroke();});
}
// With the other tools the springs are only hinted at.
export function drawMotions(){
  if(!S.motions.length)return;
  const on=S.tool==='motion',now=selMotion(),coil=selMotionCoil();
  ctx.save();
  S.motions.forEach(m=>{
    if(!movedPlates(m,S.instances).some(i=>i.visible))return;
    const mine=on&&m===now,model=mine&&motionNow(m);
    ctx.globalAlpha=mine?1:on?0.6:0.35;
    if(mine&&!model.problem)drawTravel(m,model);
    m.coils.forEach(q=>drawCoil(q,mine&&q===coil));
  });
  ctx.restore();
  if(on&&S.motionHover){
    const c=W2S(S.motionHover);ctx.save();ctx.strokeStyle=CV.sel;ctx.lineWidth=2.4;ctx.beginPath();ctx.arc(c[0],c[1],9,0,Math.PI*2);ctx.stroke();ctx.restore();
  }
  if(S.drag&&S.drag.type==='coil'&&S.drag.moved&&coil){const s=W2S(xform(S.instances.find(i=>i.uid===coil.uid),[coil.x,coil.y]));drawPill(fmt(coil.x,1)+', '+fmt(coil.y,1),s[0],s[1]-34,CV.pillAccent,{clamp:true});}
}

/* ---------- pointer ---------- */
function coilUnder(x,y){
  const w=S2W(x,y),pad=COIL_REACH/S.view.scale,first=selMotion();
  for(const m of[first,...S.motions.filter(o=>o!==first)].filter(Boolean))for(const q of m.coils){
    const inst=S.instances.find(i=>i.uid===q.uid),spec=S.springTable.coils.find(s=>s.key===q.spec);if(!inst||!inst.visible||!spec)continue;
    const p=boardToPlate(inst,w),c=Math.cos(q.deg*D2R),s=Math.sin(q.deg*D2R),dx=p[0]-q.x,dy=p[1]-q.y;
    if(Math.abs(dx*c+dy*s)<=q.len/2+pad&&Math.abs(dy*c-dx*s)<=spec.od/2+pad)return{m,q,inst};
  }
  return null;
}
const pan=(x,y)=>{S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};};
// True when the tool is in use: it then has dealt with the press.
export function motionPress(x,y,wx,wy){
  if(S.tool!=='motion')return false;
  if(S.motionAsk==='pivot'){
    pressTap(x,y,()=>{
      const hit=nearestHoleAny([wx,wy],26);if(!hit){toast(t('motion.noHole'));return;}
      const h=hit.inst.holes[hit.idx];S.motionAsk=S.motionHover=null;changeMotion(m=>{m.pivot={uid:hit.uid,x:h[0],y:h[1]};});
    });
    return true;
  }
  if(S.motionAsk==='coil'){
    pressTap(x,y,()=>{
      const inst=hitTest(wx,wy);if(!inst){toast(t('motion.noPlace'));return;}
      S.motionAsk=null;putCoil(inst,boardToPlate(inst,[wx,wy]));
    });
    return true;
  }
  const hit=coilUnder(x,y);
  if(hit){
    S.selectedMotionId=hit.m.id;S.motionCoil=hit.q.id;refresh();
    S.drag={type:'coil',start:boardToPlate(hit.inst,[wx,wy]),orig:{...hit.q},histPushed:false,moved:false};
    return true;
  }
  const inst=hitTest(wx,wy);if(!inst){pan(x,y);return true;}
  pressTap(x,y,()=>{ // the object moves as a whole, unless the plate was picked on its own
    const m=motionOf(inst.uid);if(m){S.selectedMotionId=m.id;S.motionCoil=null;}
    if((inst.objId??null)!==null&&inst.uid!==S.selectedUid)selectObject(inst.objId);else selectPlate(inst.uid);
    refresh();
  });
  return true;
}
// The spring stays on its plate; over an opening it fills that.
export function dragCoil(x,y){
  const q=selMotionCoil(),d=S.drag,inst=q&&S.instances.find(i=>i.uid===q.uid);if(!inst)return;
  const p=boardToPlate(inst,S2W(x,y)),dx=p[0]-d.start[0],dy=p[1]-d.start[1];
  if(!d.histPushed){if(Math.abs(dx)+Math.abs(dy)<=0.05)return;pushHistory();d.histPushed=d.moved=true;}
  const to=[d.orig.x+dx,d.orig.y+dy],spec=S.springTable.coils.find(s=>s.key===q.spec),grid=v=>S.snapOn?Math.round(v*2)/2:Math.round(v*100)/100;
  Object.assign(q,openingAt(inst,to)?coilAt(inst,to,spec):{x:grid(to[0]),y:grid(to[1]),deg:d.orig.deg,len:d.orig.len});
}
// The pointer over the board: what a press would take.
export function motionHover(x,y){
  if(S.tool!=='motion')return false;
  const hole=S.motionAsk==='pivot'&&nearestHoleAny(S2W(x,y),26),changed=!!hole!==!!S.motionHover||hole&&hole.world.join()!==S.motionHover.join();
  S.motionHover=hole?hole.world:null;
  canvas.style.cursor=S.motionAsk?hole||S.motionAsk==='coil'?'crosshair':'':coilUnder(x,y)?'move':hitTest(...S2W(x,y))?'pointer':'';
  return changed;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initMotion2D(){
  bindMotionPanel($('#motionBody'),what=>askMotion(S.motionAsk===what?null:what));
  $('#motionTry').onclick=async()=>{askMotion(null);await open3D();if(in3D())setTool3D('motion');};
  document.addEventListener('keydown',e=>{
    if(S.modalOpen||S.tool!=='motion'||in3D()||isTypingTarget(e.target))return;
    if(e.key==='Escape'&&S.motionAsk){askMotion(null);return;}
    if((e.key==='Delete'||e.key==='Backspace')&&selMotionCoil()){e.preventDefault();$('#motionBody [data-motion-do=delCoil]').click();}
  });
}

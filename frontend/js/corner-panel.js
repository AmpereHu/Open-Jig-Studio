// Open Jig Studio — the dialog of the cornering simulation: what the user gives, the picture of the run and its results.
// The car is put together in corner-car.js and run in corner-sim.js. Nothing here changes the design but S.corner and
// the faces of the rollers.
import { CV } from './app.js';
import { refresh } from './canvas2d.js';
import { coilTitle } from './coils.js';
import { cornerBalance, cornerRollers, cornerSetup } from './corner-car.js';
import { CORNER_CASES, cornerCase, cornerPose, cornerSummary, cornerTrack, runCorner } from './corner-sim.js';
import { CORNER_LIMITS, ROLLER_FACES, TIRE_GRIPS, cleanCorner, cleanFace, faceOf, gripOf, isFirstTrack } from './corner-specs.js';
import { ROLLER_COLORS } from './fit-tools.js';
import { listJoin, t } from './i18n.js';
import { plateFill } from './plate-colors.js';
import { rollerName } from './roller-fit.js';
import { $, $$, D2R, S, bindModal, clamp, escapeHTML, fmt, foldHTML, openModal, pushHistory, statHTML, toast, worldOutline } from './state.js';

const CORNER_SPEEDS=[0.1,0.03,0.01]; // how fast the run is shown
// The run in the picture: {setup, track, runs, sum}, frame: number of the one shown, live: it plays, last: time of the last tick
const cornerRun={now:null,frame:0,live:false,last:0,job:0,speed:0.1};
const cornerOpen=()=>S.modalOpen===$('#cornerOverlay');

/* ---------- what the user gives ---------- */
const cornerField=(id,label,value,key,step,origin='')=>'<div class="field"><label for="'+id+'">'+label+(origin?' <span class="origin '+origin+'">'+t('coilSpec.'+origin)+'</span>':'')+'</label><input type="number" inputmode="decimal" id="'+id+'" step="'+step+'" min="'+CORNER_LIMITS[key][0]+'" max="'+CORNER_LIMITS[key][1]+'" value="'+(value??'')+'"></div>';
const cornerPick=(id,label,names,value)=>'<div class="field"><label for="'+id+'">'+label+'</label><select id="'+id+'">'+names.map(([k,text])=>'<option value="'+k+'"'+(k===value?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
const shortNumber=v=>String(Math.round(v*1000)/1000);
function cornerFormHTML(){
  const C=S.corner,balance=cornerBalance(),own=v=>v?'changed':'estimate',rollers=cornerRollers(),{track}=C;
  const tire=end=>{const q=C.tires[end];return cornerPick('cornerTire-'+end,t('corner.tire.'+end),Object.keys(TIRE_GRIPS).map(k=>[k,t('corner.grip.'+k)]),q.kind)+cornerField('cornerGrip-'+end,t('corner.grip'),shortNumber(gripOf(q)),'grip','any',own(q.grip!==null));};
  const row=({r,at})=>{
    const face=faceOf(r),n=rollerName(r);
    return'<fieldset class="corner-roller"><legend>'+n+' Ø'+r.dia+(at?t('punct.sep')+t('corner.at.'+at):'')+'</legend>'+cornerPick('cornerFace-'+r.id,t('corner.face'),Object.keys(ROLLER_FACES).map(k=>[k,t('corner.face.'+k)]),face.kind)
      +cornerField('cornerBounce-'+r.id,t('corner.bounce'),shortNumber(face.bounce),'bounce','any',own(face.own.bounce))+cornerField('cornerDrag-'+r.id,t('corner.drag'),shortNumber(face.drag),'drag','any',own(face.own.drag))+'</fieldset>';
  };
  const mark=k=>!isFirstTrack(k,track[k])?'changed':k==='radius'?'estimate':'';
  const calc=(id,label,a,b)=>'<div class="grid2 corner-calc" data-calc="'+id+'"><div class="field"><label for="calc-'+id+'-a">'+t(a)+'</label><input type="number" inputmode="decimal" step="any" min="0" id="calc-'+id+'-a"></div>'
    +(b?'<div class="field"><label for="calc-'+id+'-b">'+t(b)+'</label><input type="number" inputmode="decimal" step="any" min="0" id="calc-'+id+'-b"></div>':'')+'</div><p class="note"><b>'+t(label)+t('punct.colon')+'</b><output id="calc-'+id+'">—</output></p>';
  return'<h3>'+t('corner.car')+'</h3><div class="grid3">'+cornerField('cornerFront',t('corner.front'),C.front,'load','any')+cornerField('cornerRear',t('corner.rear'),C.rear,'load','any')+cornerField('cornerSpeed',t('corner.speed'),C.speed,'speed','any')+'</div>'
    +'<p class="note">'+(balance?t(balance.behind===null?'corner.total':'corner.balance',{0:fmt(balance.m,0),1:balance.behind===null?'':fmt(balance.behind,1)}):t('corner.loadHow'))+'</p>'
    +'<h3>'+t('corner.tires')+'</h3><div class="grid2">'+tire('front')+tire('rear')+'</div>'
    +'<h3>'+t('corner.rollers')+'</h3>'+(rollers.length?rollers.map(row).join('')+(rollers.length>1?'<button class="btn" id="cornerFaceAll">'+t('corner.faceAll',{0:rollerName(rollers[0].r)})+'</button>':''):'<p class="note">'+t('corner.needRollers')+'</p>')
    +'<div class="corner-folds">'+foldHTML('cornerTrack',t('corner.track'),'<div class="grid2">'+cornerPick('cornerTurn',t('corner.turn'),[['left',t('corner.left')],['right',t('corner.right')]],track.turn)
      +['radius','angle','width','wall'].map(k=>cornerField('cornerTrack-'+k,t('corner.'+k),track[k],k,'any',mark(k))).join('')+'</div><p class="note">'+t('corner.trackNote')+'</p>')
    +foldHTML('cornerCalc',t('corner.calc'),'<p class="note">'+t('corner.calcGrip')+'</p>'+calc('grip','corner.grip','corner.slipAngle')+'<p class="note">'+t('corner.calcBounce')+'</p>'+calc('bounce','corner.bounce','corner.dropFrom','corner.dropBack')
      +'<p class="note">'+t('corner.calcDrag')+'</p>'+calc('drag','corner.drag','corner.rollAngle')+'<p class="note">'+t('corner.calcSpeed')+'</p>'+calc('speed','corner.speed','corner.way','corner.time'))+'</div>';
}
// Changes the settings as one undo step; focus: id of the field to go back to.
function setCorner(change,focus){
  pushHistory();change();S.corner=cleanCorner(S.corner);forgetRun();refresh();renderCorner();
  const el=document.getElementById(focus);if(el)el.focus({preventScroll:true});
}
// The number of a field, null for an empty one, or undefined (and the reason is shown) when it cannot be used.
function cornerNumber(el,key){
  if(el.value.trim()===''&&!el.validity.badInput)return null;
  const v=parseFloat(el.value),[lo,hi]=CORNER_LIMITS[key];if(v>=lo&&v<=hi)return v;
  toast(t('coilSpec.range',{0:el.closest('.field').querySelector('label').firstChild.textContent.trim(),1:lo,2:hi}));renderCorner();
}
function bindCornerForm(){
  const num=(id,key,set)=>{const el=document.getElementById(id);el.onchange=()=>{const v=cornerNumber(el,key);if(v!==undefined)setCorner(()=>set(v),id);};};
  const choose=(id,set)=>{const el=document.getElementById(id);el.onchange=()=>setCorner(()=>set(el.value),id);},C=S.corner;
  num('cornerFront','load',v=>{C.front=v;});num('cornerRear','load',v=>{C.rear=v;});num('cornerSpeed','speed',v=>{C.speed=v;});
  ['front','rear'].forEach(end=>{choose('cornerTire-'+end,kind=>{C.tires[end]={kind,grip:null};});num('cornerGrip-'+end,'grip',v=>{C.tires[end].grip=v;});});
  choose('cornerTurn',v=>{C.track.turn=v;});['radius','angle','width','wall'].forEach(k=>num('cornerTrack-'+k,k,v=>{C.track[k]=v;}));
  const rollers=cornerRollers(),give=(r,q)=>{['face','bounce','drag'].forEach(k=>delete r[k]);Object.assign(r,cleanFace(q));};
  rollers.forEach(({r})=>{
    choose('cornerFace-'+r.id,face=>give(r,{face}));
    [['cornerBounce-','bounce'],['cornerDrag-','drag']].forEach(([id,k])=>num(id+r.id,k,v=>give(r,{...r,[k]:v})));
  });
  const all=$('#cornerFaceAll');if(all)all.onclick=()=>setCorner(()=>rollers.slice(1).forEach(({r})=>give(r,rollers[0].r)),'cornerFaceAll');
  $$('[data-fold^="corner"]').forEach(el=>el.ontoggle=()=>{S.openFolds[el.dataset.fold]=el.open;});
  const read=id=>{const v=parseFloat(document.getElementById(id)?.value);return v>=0?v:NaN;},worth={
    grip:()=>Math.tan(clamp(read('calc-grip-a'),0,70)*D2R),drag:()=>Math.tan(clamp(read('calc-drag-a'),0,70)*D2R),
    bounce:()=>Math.sqrt(read('calc-bounce-b')/read('calc-bounce-a')),speed:()=>read('calc-speed-a')/read('calc-speed-b')};
  $$('[data-calc]').forEach(el=>el.oninput=()=>{const k=el.dataset.calc,v=worth[k]();$('#calc-'+k).textContent=Number.isFinite(v)?fmt(v,k==='drag'?3:2):'—';});
}

/* ---------- drawing ----------
   The lane runs from left to right, the car stays near the middle. */
const screenOf=(place,scale,w,h)=>{const{at,along}=place;return([x,y])=>[w/2+((x-at[0])*along[0]+(y-at[1])*along[1])*scale,h/2+((x-at[0])*along[1]-(y-at[1])*along[0])*scale];};
// The canvas at this size, empty, to be drawn on in CSS pixels.
function cornerPaper(canvas,w,h){
  const dpr=devicePixelRatio||1,W=Math.round(w*dpr),H=Math.round(h*dpr),ctx=canvas.getContext('2d');
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;canvas.style.height=h+'px';}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);return ctx;
}
function drawCorner(){
  const{now,frame}=cornerRun;if(!now)return;
  const canvas=$('#cornerCanvas'),w=canvas.clientWidth;if(!w)return;
  const{setup,track}=now,run=now.runs[0],f=run.frames[frame],high=track.half*2+46,scale=Math.min(w/clamp(w/1.7,205,330),Math.max(180,innerHeight*0.55)/high),reach=w/scale,h=Math.round(high*scale);
  const ctx=cornerPaper(canvas,w,h),at=track.at(f.s,0),to=screenOf({at,along:track.place(...at).along},scale,w,h),{at:here,turned}=cornerPose(setup.car,f);
  ctx.fillStyle=CV.mat;ctx.fillRect(0,0,w,h);ctx.lineJoin='round';
  const path=(pts,close=true)=>{ctx.beginPath();pts.forEach((p,i)=>{const q=to(p);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});if(close)ctx.closePath();};
  const line=(n,a,b)=>{const pts=[];for(let s=a;s<=b;s+=6)pts.push(track.at(s,n));return pts;},a=f.s-reach*0.8,b=f.s+reach*0.8;
  for(const side of[-1,1]){path([...line(side*track.half,a,b),...line(side*(track.half+40),a,b).reverse()]);ctx.fillStyle=CV.pillNeutral;ctx.globalAlpha=0.35;ctx.fill();ctx.globalAlpha=1;path(line(side*track.half,a,b),false);ctx.strokeStyle=CV.plateStroke;ctx.lineWidth=2;ctx.stroke();}
  ctx.lineWidth=1;ctx.strokeStyle=CV.gridMajor; // marks on the floor show that it moves
  for(let s=Math.ceil(a/50)*50;s<=b;s+=50){path([track.at(s,-track.half),track.at(s,track.half)],false);ctx.stroke();}
  for(const s of[0,track.length])if(s>a&&s<b){path([track.at(s,-track.half),track.at(s,track.half)],false);ctx.strokeStyle=CV.axis;ctx.lineWidth=2;ctx.stroke();}
  setup.wheels.forEach(pts=>{path(pts.map(p=>here(-1,0,p)));ctx.fillStyle=CV.tire3d;ctx.fill();ctx.strokeStyle=CV.plateStroke;ctx.lineWidth=1;ctx.stroke();});
  path(S.chassis.outline.map(p=>here(-1,0,p)));ctx.fillStyle=CV.labelBg;ctx.globalAlpha=0.25;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=CV.chassis;ctx.lineWidth=1.2;ctx.stroke();
  setup.plates.slice().sort((p,q)=>p.inst.z-q.inst.z).forEach(({inst,sim,i})=>{
    path(worldOutline(inst).map(p=>here(sim,i,p)));ctx.fillStyle=plateFill(inst)||CV.jigFill;ctx.globalAlpha=0.75;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=sim<0?CV.jigStroke:CV.sel;ctx.lineWidth=sim<0?1:1.8;ctx.stroke();
  });
  const words=[];
  setup.car.rollers.forEach((r,k)=>{
    const p=here(r.sim,r.i,r.p),[x,y]=to(p),push=f.push[k],on=Math.abs(push)>=0.05;
    ctx.beginPath();ctx.arc(x,y,r.r*scale,0,Math.PI*2);ctx.fillStyle=ROLLER_COLORS[Math.round(r.r*2)]||CV.sel;ctx.fill();ctx.strokeStyle=on?CV.remove:CV.labelBg;ctx.lineWidth=on?2.5:1;ctx.stroke();
    if(!on)return;
    const{out}=track.place(...p),d=Math.sign(push),edge=[p[0]+out[0]*d*r.r,p[1]+out[1]*d*r.r],far=[p[0]-out[0]*d*(r.r+6),p[1]-out[1]*d*(r.r+6)],[ex,ey]=to(edge),[fx,fy]=to(far),l=Math.hypot(fx-ex,fy-ey),u=[(fx-ex)/l,(fy-ey)/l],long=clamp(Math.sqrt(Math.abs(push))*9,8,48)*Math.min(1,scale/2.4);
    const tip=[ex+u[0]*long,ey+u[1]*long];ctx.strokeStyle=ctx.fillStyle=CV.remove;ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(...tip);ctx.stroke();
    ctx.beginPath();ctx.moveTo(tip[0]+u[0]*6,tip[1]+u[1]*6);ctx.lineTo(tip[0]-u[1]*5,tip[1]+u[0]*5);ctx.lineTo(tip[0]+u[1]*5,tip[1]-u[0]*5);ctx.fill();
    words.push([fmt(Math.abs(push),1)+' N',ex-u[0]*11,ey-u[1]*11]);
  });
  ctx.font='600 12px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  const tag=(text,x,y,color)=>{const q=ctx.measureText(text).width+10;ctx.fillStyle=CV.labelBg;ctx.fillRect(x-q/2,y-9,q,18);ctx.fillStyle=color;ctx.fillText(text,x,y+1);};
  words.forEach(([text,x,y])=>tag(text,clamp(x,30,w-30),clamp(y,10,h-10),CV.remove));
  drawTrackMap(track,f,turned(-1,0)-Math.PI/2+Math.atan2(setup.car.f[1],setup.car.f[0]));
  $('#cornerTime').value=frame;$('#cornerSay').textContent=cornerWords(run,f);
}
// The whole corner, small, with the car on it.
function drawTrackMap(track,f,turn){
  const pts=[];for(let s=track.from;s<=track.to;s+=15)pts.push(track.at(s,0));
  const x0=Math.min(...pts.map(p=>p[0])),x1=Math.max(...pts.map(p=>p[0])),y0=Math.min(...pts.map(p=>p[1])),y1=Math.max(...pts.map(p=>p[1])),side=64,k=(side-14)/Math.max(x1-x0,y1-y0),ctx=cornerPaper($('#cornerMap'),side,side);
  const to=([x,y])=>[side/2+(x-(x0+x1)/2)*k,side/2-(y-(y0+y1)/2)*k];
  ctx.beginPath();pts.forEach((p,i)=>{if(i)ctx.lineTo(...to(p));else ctx.moveTo(...to(p));});ctx.strokeStyle=CV.pillNeutral;ctx.lineWidth=Math.max(5,track.half*2*k);ctx.stroke();
  const[x,y]=to([f.x,f.y]);ctx.save();ctx.translate(x,y);ctx.rotate(-turn);ctx.fillStyle=CV.warn;ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(4.5,5);ctx.lineTo(-4.5,5);ctx.fill();ctx.restore();
}
const angleText=v=>Math.abs(v)<0.05?t('corner.straight'):t(v>0?'corner.inward':'corner.outward',{0:fmt(Math.abs(v),1)});
function cornerWords(run,f){
  const{setup,track}=cornerRun.now,on={};setup.car.rollers.forEach((r,k)=>{if(Math.abs(f.push[k])<0.05)return;const o=setup.car.o,d=setup.car.f,front=(r.p[0]-o[0])*d[0]+(r.p[1]-o[1])*d[1]>=0;on[(front?'front':'rear')+(f.push[k]>0?'Out':'In')]=true;});
  const what=on.frontIn||on.rearIn?on.frontOut||on.rearOut?'both':'inner':on.frontOut&&on.rearOut?'outer':on.frontOut?'frontOut':on.rearOut?'rearOut':'none';
  return t(f.s<0?'corner.before':f.s<track.length?'corner.within':'corner.after')+t('punct.sep')+t('corner.say.'+what)+t('punct.sep')+t('corner.head',{0:angleText(f.yaw)});
}

/* ---------- results ---------- */
const span=(v,d,unit)=>v?fmt(v[0],d)===fmt(v[1],d)?fmt(v[0],d)+unit:fmt(v[0],d)+'–'+fmt(v[1],d)+unit:'—';
function anglesText(v){
  if(!v)return'—';const[lo,hi]=v;
  if(fmt(lo,1)===fmt(hi,1))return angleText(lo);
  if(lo>=0)return t('corner.inward',{0:fmt(lo,1)+'–'+fmt(hi,1)});
  if(hi<=0)return t('corner.outward',{0:fmt(-hi,1)+'–'+fmt(-lo,1)});
  return t('corner.bothWays',{0:fmt(-lo,1),1:fmt(hi,1)});
}
function renderCornerResult(){
  const{now}=cornerRun;if(!now)return;
  const{setup,sum}=now,all=CORNER_CASES.length,bad=[],most=sum.peak.map((v,k)=>[v,k]).sort((a,b)=>b[0][1]-a[0][1])[0],name=k=>rollerName(S.rollers.find(r=>r.id===setup.car.rollers[k].id));
  if(sum.stuck)bad.push(t('corner.stuck',{0:sum.stuck,1:sum.n}));if(sum.spun)bad.push(t('corner.spun',{0:sum.spun,1:sum.n}));
  if(sum.hit)bad.push(t('corner.hitWall',{0:sum.hit,1:sum.n,2:listJoin(sum.hits)}));
  const moves=sum.travel.filter(m=>m.hi-m.lo>1e-9).map(m=>{
    const q=S.motions.find(o=>o.id===m.id),turn=q.kind==='turn',far=Math.max(-m.lo,m.hi);
    return statHTML(escapeHTML(t('corner.gave',{0:q.name})),fmt(turn?far/D2R:far,1)+(turn?'°':' mm')+(m.stop?t('punct.sep')+t('corner.atStop',{0:m.stop,1:sum.n}):''));
  });
  const coils=[...sum.coils].map(([id,l])=>{const q=S.coils.find(o=>o.id===id);return statHTML(escapeHTML(coilTitle(q)),t('corner.pressed',{0:fmt(q.len,1),1:fmt(l,1)}));});
  $('#cornerResult').innerHTML=(sum.n<all?'<p class="note" role="status">'+t('corner.working',{0:sum.n,1:all})+'</p>':'')
    +bad.map(s=>'<p class="note bad">'+escapeHTML(s)+'</p>').join('')
    +'<div class="jig-stats corner-stats">'+statHTML(t('corner.exitAngle'),anglesText(sum.exit))+statHTML(t('corner.mostAngle'),anglesText(sum.most))
    +statHTML(t('corner.exitSpeed'),span(sum.out,2,' m/s'))+statHTML(t('corner.mostPush',{0:name(most[1])}),span(most[0],1,' N'))+moves.join('')+coils.join('')+'</div>'
    +(sum.n===all&&!sum.stuck&&!sum.spun?'<p class="note">'+(sum.main?t('corner.main',{0:t('corner.by.'+sum.main.key),1:fmt(sum.main.by,1)}):t('corner.noMain'))+'</p>':'')+'<p class="note">'+t('corner.estimate')+'</p>';
}

/* ---------- running ---------- */
function forgetRun(){cornerRun.job++;cornerRun.now=null;cornerRun.live=false;}
function startCorner(){
  const setup=cornerSetup();if(!setup.car)return;
  forgetRun();const job=cornerRun.job,track=cornerTrack(S.corner.track),runs=[];
  const more=()=>{
    if(job!==cornerRun.job)return;
    const until=performance.now()+40;
    do runs.push(runCorner(cornerCase(setup.car,CORNER_CASES[runs.length]),track));while(runs.length<CORNER_CASES.length&&runs.length>1&&performance.now()<until);
    const first=!cornerRun.now;cornerRun.now={setup,track,runs,sum:cornerSummary(runs)};
    if(first){cornerRun.frame=0;renderCorner();$('#cornerOverlay .disc-body').scrollTop=0;if(!matchMedia('(prefers-reduced-motion:reduce)').matches)playCorner(true);}else renderCornerResult();
    if(runs.length<CORNER_CASES.length)setTimeout(more,0);
  };
  $('#cornerStart').disabled=true;setTimeout(more,0);
}
function syncCornerPlay(){
  const b=$('#cornerPlay');b.textContent=t(cornerRun.live?'corner.pause':'corner.play');
}
function playCorner(on){
  if(!cornerRun.now)return;
  const frames=cornerRun.now.runs[0].frames;if(on&&cornerRun.frame>=frames.length-1)cornerRun.frame=0;
  const was=cornerRun.live;cornerRun.live=on;cornerRun.last=0;cornerRun.left=0;syncCornerPlay();if(on&&!was)requestAnimationFrame(tickCorner);
}
function tickCorner(now){
  if(!cornerRun.live||!cornerRun.now||!cornerOpen()){cornerRun.live=false;syncCornerPlay();return;}
  const{frames}=cornerRun.now.runs[0];
  if(cornerRun.last){ // a frame is 1 ms of the run
    cornerRun.left+=Math.min(100,now-cornerRun.last)*cornerRun.speed;const n=Math.floor(cornerRun.left);cornerRun.left-=n;
    if(n){cornerRun.frame=Math.min(frames.length-1,cornerRun.frame+n);drawCorner();}
  }
  cornerRun.last=now;
  if(cornerRun.frame>=frames.length-1){cornerRun.live=false;syncCornerPlay();return;}
  requestAnimationFrame(tickCorner);
}
function renderCorner(){
  const{now}=cornerRun,setup=now?now.setup:cornerSetup(),{missing}=setup;
  $('#cornerMissing').innerHTML=missing.length?'<b>'+t('corner.missing')+'</b><ul>'+missing.map(s=>'<li>'+escapeHTML(s)+'</li>').join('')+'</ul>':'';
  $('#cornerMissing').hidden=!missing.length;$('#cornerStart').disabled=!!missing.length;
  $('#cornerView').hidden=!now;
  if(now){$('#cornerTime').max=now.runs[0].frames.length-1;$('#cornerPace').innerHTML=CORNER_SPEEDS.map(v=>'<option value="'+v+'"'+(v===cornerRun.speed?' selected':'')+'>'+t('corner.pace',{0:Math.round(1/v)})+'</option>').join('');syncCornerPlay();drawCorner();renderCornerResult();}
  $('#cornerForm').innerHTML=cornerFormHTML();bindCornerForm();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initCornerPanel(){
  const overlay=$('#cornerOverlay');bindModal([],overlay,$('#cornerClose'));
  $('#cornerBtn').onclick=$('#cornerMenu').onclick=()=>{forgetRun();renderCorner();openModal(overlay,$('#cornerClose'));};
  $('#cornerStart').onclick=startCorner;
  $('#cornerPlay').onclick=()=>playCorner(!cornerRun.live);
  $('#cornerTime').oninput=e=>{playCorner(false);cornerRun.frame=Number(e.target.value);drawCorner();};
  $('#cornerPace').onchange=e=>{cornerRun.speed=Number(e.target.value);};
  new ResizeObserver(()=>{if(cornerOpen())drawCorner();}).observe($('#cornerView'));
}

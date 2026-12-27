// Open Jig Studio — the dialog of the cornering simulation: what the user gives, the picture of the run and its results.
// The car is put together in corner-car.js and run in corner-sim.js. Nothing here changes the design but S.corner and
// the faces of the rollers; the track (S.track) is no part of the design: it stays in the browser and has files of its own.
import { CV } from './app.js';
import { refresh } from './canvas2d.js';
import { coilTitle } from './coils.js';
import { closeStage, drawStage, openStage, setStageView } from './corner-3d.js';
import { cornerBalance, cornerRollers, cornerSetup, cornerTread } from './corner-car.js';
import { CORNER_CASES, cornerCase, cornerPose, cornerSummary, startCar } from './corner-sim.js';
import { CORNER_LIMITS, PULL, ROLLER_FACES, TIRE_GRIPS, cleanCorner, cleanFace, faceOf, gripOf, reboundOf } from './corner-specs.js';
import { TRACK_FIRST, TRACK_LIMITS, TRACK_ROOM, TRACK_STARTS, cleanTrack, freshPart, isTrackFile, layTrack, readTrackFile, steepAngle, trackFile, trackFrom, trackGap } from './corner-track.js';
import { download, jsonErrorLine } from './exporters.js';
import { ROLLER_COLORS } from './fit-tools.js';
import { listJoin, t } from './i18n.js';
import { plateFill } from './plate-colors.js';
import { rollerName } from './roller-fit.js';
import { $, $$, D2R, S, bindModal, clamp, escapeHTML, fmt, foldHTML, openModal, pushHistory, statHTML, toast, worldOutline } from './state.js';
import { needThree } from './view3d.js';

const TRACK_STORE='open-jig-studio-track';
const CORNER_SPEEDS=[0.1,0.03,0.01]; // how fast the run is shown
// The run in the picture: {setup, track, runs, sum}, frame: number of the one shown, live: it plays, last: time of the last tick
// view: 'back', 'side', 'whole' (corner-3d.js) or 'plan', the drawing from above, which every browser can show
const cornerRun={now:null,frame:0,live:false,last:0,job:0,speed:0.1,view:'back'};
const cornerOpen=()=>S.modalOpen===$('#cornerOverlay');

/* ---------- what the user gives ---------- */
const limitsOf=key=>CORNER_LIMITS[key]||TRACK_LIMITS[key];
const cornerField=(id,label,value,key,step,origin='')=>'<div class="field"><label for="'+id+'">'+label+(origin?' <span class="origin '+origin+'">'+t('coilSpec.'+origin)+'</span>':'')+'</label><input type="number" inputmode="decimal" id="'+id+'" step="'+step+'" min="'+limitsOf(key)[0]+'" max="'+limitsOf(key)[1]+'" value="'+(value??'')+'"></div>';
const cornerPick=(id,label,names,value)=>'<div class="field"><label for="'+id+'">'+label+'</label><select id="'+id+'">'+names.map(([k,text])=>'<option value="'+k+'"'+(k===value?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
const shortNumber=v=>String(Math.round(v*1000)/1000);
function cornerFormHTML(){
  const C=S.corner,balance=cornerBalance(),own=v=>v?'changed':'estimate',rollers=cornerRollers();
  const tire=end=>{const q=C.tires[end];return cornerPick('cornerTire-'+end,t('corner.tire.'+end),Object.keys(TIRE_GRIPS).map(k=>[k,t('corner.grip.'+k)]),q.kind)+cornerField('cornerGrip-'+end,t('corner.grip'),shortNumber(gripOf(q)),'grip','any',own(q.grip!==null))+cornerField('cornerRebound-'+end,t('corner.bounce'),shortNumber(reboundOf(q)),'bounce','any',own(q.bounce!==null));};
  const row=({r,at})=>{
    const face=faceOf(r),n=rollerName(r);
    return'<fieldset class="corner-roller"><legend>'+n+' Ø'+r.dia+(at?t('punct.sep')+t('corner.at.'+at):'')+'</legend>'+cornerPick('cornerFace-'+r.id,t('corner.face'),Object.keys(ROLLER_FACES).map(k=>[k,t('corner.face.'+k)]),face.kind)
      +cornerField('cornerBounce-'+r.id,t('corner.bounce'),shortNumber(face.bounce),'bounce','any',own(face.own.bounce))+cornerField('cornerDrag-'+r.id,t('corner.drag'),shortNumber(face.drag),'drag','any',own(face.own.drag))
      +cornerField('cornerSlide-'+r.id,t('corner.slide'),shortNumber(face.slide),'slide','any',own(face.own.slide))+cornerField('cornerThrust-'+r.id,t('corner.thrust'),shortNumber(r.thrust||0),'thrust','any')+'</fieldset>';
  };
  const calc=(id,label,a,b)=>'<div class="grid2 corner-calc" data-calc="'+id+'"><div class="field"><label for="calc-'+id+'-a">'+t(a)+'</label><input type="number" inputmode="decimal" step="any" min="0" id="calc-'+id+'-a"></div>'
    +(b?'<div class="field"><label for="calc-'+id+'-b">'+t(b)+'</label><input type="number" inputmode="decimal" step="any" min="0" id="calc-'+id+'-b"></div>':'')+'</div><p class="note"><b>'+t(label)+t('punct.colon')+'</b><output id="calc-'+id+'">—</output></p>';
  return'<h3>'+t('corner.car')+'</h3><div class="grid3">'+cornerField('cornerFront',t('corner.front'),C.front,'load','any')+cornerField('cornerRear',t('corner.rear'),C.rear,'load','any')+cornerField('cornerHeight',t('corner.height'),C.height,'height','any')+cornerField('cornerSpeed',t('corner.speed'),C.speed,'speed','any')+cornerField('cornerPull',t('corner.pull'),shortNumber(C.pull??PULL),'pull','any',own(C.pull!==null))+'</div>'
    +'<p class="note">'+(balance?t(balance.behind===null?'corner.total':'corner.balance',{0:fmt(balance.m,0),1:balance.behind===null?'':fmt(balance.behind,1)}):t('corner.loadHow'))+'</p>'
    +'<h3>'+t('corner.tires')+'</h3><div class="grid3">'+tire('front')+tire('rear')+'</div>'
    +'<h3>'+t('corner.rollers')+'</h3>'+(rollers.length?'<p class="note">'+t('corner.thrustNote')+'</p>'+rollers.map(row).join('')+(rollers.length>1?'<button class="btn" id="cornerFaceAll">'+t('corner.faceAll',{0:rollerName(rollers[0].r)})+'</button>':''):'<p class="note">'+t('corner.needRollers')+'</p>')
    +trackFormHTML()+'<div class="corner-folds">'+foldHTML('cornerCalc',t('corner.calc'),'<p class="note">'+t('corner.calcHeight')+'</p>'+calc('height','corner.height','corner.tireSpan','corner.tipAngle')+'<p class="note">'+t('corner.calcGrip')+'</p>'+calc('grip','corner.grip','corner.slipAngle')+'<p class="note">'+t('corner.calcBounce')+'</p>'+calc('bounce','corner.bounce','corner.dropFrom','corner.dropBack')
      +'<p class="note">'+t('corner.calcDrag')+'</p>'+calc('drag','corner.drag','corner.rollAngle')+'<p class="note">'+t('corner.calcSlide')+'</p>'+calc('slide','corner.slide','corner.slipAngle')+'<p class="note">'+t('corner.calcSpeed')+'</p>'+calc('speed','corner.speed','corner.way','corner.time'))+'</div>';
}
/* the track: a start, its parts one below the other, and its file */
const cornerButton=(act,i,text,label,off)=>'<button class="btn" data-track="'+act+'" data-part="'+i+'"'+(label?' aria-label="'+label+'" title="'+label+'"':'')+(off?' disabled':'')+'>'+text+'</button>';
const slantName=q=>q.to==='left'?'slantLeft':'slantRight';
function trackFormHTML(){
  const{track}=S,{parts}=track,full=parts.length>=TRACK_LIMITS.parts[1],laid=layTrack(track),gap=trackGap(laid),tops=highestOf(laid);
  const row=(q,i)=>{
    const id='trackPart-'+i,kinds=['line','left','right','slantLeft','slantRight','wave'].map(k=>[k,t('track.'+k)]),steep=steepAngle(q),field=(k,origin='')=>cornerField(id+'-'+k,t('track.'+k),shortNumber(q[k]),k,k==='count'?'1':'any',origin);
    const fields=q.kind==='slant'?field('radius',q.radius===TRACK_FIRST.radius?'estimate':'')+field('slant')+field('approach',q.approach===TRACK_FIRST.approach?'estimate':''):q.kind==='wave'?field('length')+field('height')+field('count'):(q.kind==='line'?field('length'):field('radius',q.radius===TRACK_FIRST.radius?'estimate':'')+field('angle')+field('bank'))+field('rise')+(q.rise||q.bank?field('ease',q.ease===TRACK_FIRST.ease?'estimate':''):'');
    return'<fieldset class="track-part"><legend>'+t('track.part',{0:i+1})+(steep>0.05?t('punct.sep')+t('track.steep',{0:fmt(steep,1)}):'')+'</legend>'+cornerPick(id+'-kind',t('track.kind'),kinds,q.kind==='turn'?q.to:q.kind==='slant'?slantName(q):q.kind)+fields
      +'<div class="track-acts">'+cornerButton('up',i,'↑',t('track.up',{0:i+1}),!i)+cornerButton('down',i,'↓',t('track.down',{0:i+1}),i===parts.length-1)+cornerButton('remove',i,'✕',t('track.remove',{0:i+1}),parts.length===1)+'</div></fieldset>';
  };
  return'<h3>'+t('track.title')+'</h3><div class="track-head"><canvas id="trackMap" role="img" aria-label="'+t('track.picture')+'"></canvas><div><div class="field"><label for="trackName">'+t('track.name')+'</label><input type="text" id="trackName" maxlength="60" value="'+escapeHTML(track.name)+'"></div>'
    +'<div class="field"><label for="trackStart">'+t('track.start')+'</label><select id="trackStart"><option value="">'+t('track.pickStart')+'</option>'+Object.keys(TRACK_STARTS).map(k=>'<option value="'+k+'">'+t('track.start.'+k)+'</option>').join('')+'</select></div>'+'<div class="track-files"><button class="btn" id="trackOpen">'+t('track.open')+'</button><button class="btn" id="trackSave">'+t('track.save')+'</button></div></div></div>'
    +(tops?'<canvas id="trackSide" class="track-side" role="img" aria-label="'+t('track.side')+'"></canvas>':'')+'<p class="note">'+[t('track.sum',{0:fmt(laid.length/1000,2),1:laid.turns.length}),...tops?[t('track.high',{0:fmt(tops,0)})]:[],...gap===null?[]:[t('track.gap',{0:fmt(gap,0)})]].join(t('punct.sep'))+'</p>'
    +(gap!==null&&gap<TRACK_ROOM?'<p class="note bad">'+t(gap<1?'track.meets':'track.lowGap',{0:TRACK_ROOM})+'</p>':'')
    +foldHTML('cornerTrack',t('track.parts'),parts.map(row).join('')+'<div class="track-add">'+['line','left','right','slantLeft','slantRight','wave'].map(k=>cornerButton('add-'+k,parts.length,t('track.add',{0:t('track.'+k)}),'',full)).join('')+'</div><div class="grid2">'
      +cornerField('track-width',t('track.width'),track.width,'width','any',track.width===TRACK_FIRST.width?'':'changed')+cornerField('track-wall',t('track.wall'),track.wall,'wall','any',track.wall===TRACK_FIRST.wall?'':'changed')+'</div><p class="note">'+t('track.note')+'</p>');
}
// How far the floor goes up and down, mm; 0 for a level track.
function highestOf(laid){let lo=0,hi=0;for(let s=0;s<=laid.length;s+=10){const z=laid.at(s,0)[2];lo=Math.min(lo,z);hi=Math.max(hi,z);}return hi-lo<0.5?0:hi-lo;}
const trackProblem=e=>e?.key?t(e.key,{...e.params,...(e.params?.key?{key:undefined,3:t(e.params.key)}:{})}):t('track.notTrack');
// Puts a track in the place of the one there; one that cannot be used is refused with the reason. focus: id of a field.
function setTrack(track,focus){
  let next;try{next=cleanTrack(track);}catch(e){toast(trackProblem(e),6000);if(cornerOpen())renderCorner();return false;}
  S.track=next;try{localStorage.setItem(TRACK_STORE,JSON.stringify(trackFile(next)));}catch(e){/* storage blocked: this visit only */}
  forgetRun();if(cornerOpen())renderCorner();
  const el=focus&&document.getElementById(focus);if(el)el.focus({preventScroll:true});
  return true;
}
// Opens the content of a file if it is a track: true when it is one, usable or not.
export function openedAsTrack(data){
  if(!isTrackFile(data))return false;
  let track;try{track=readTrackFile(data);}catch(e){toast(trackProblem(e),6000);return true;}
  if(setTrack(track))toast(t('track.opened',{0:track.name||t('track.unnamed')}));
  return true;
}
async function openTrackFile(file){
  if(file.size>1e6){toast(t('track.notTrack'));return;}
  const text=await file.text();let data;
  try{data=JSON.parse(text);}catch(e){toast(t('exporters.033',{0:t('project.syntax',{0:jsonErrorLine(text)})}),6000);return;}
  if(!openedAsTrack(data))toast(t('track.notTrack'),6000);
}
function bindTrackForm(){
  const{track}=S,change=(i,q,focus)=>setTrack({...track,parts:track.parts.map((p,k)=>k===i?{...p,...q}:p)},focus);
  const num=(id,key,set)=>{const el=document.getElementById(id);if(el)el.onchange=()=>{const v=cornerNumber(el,key);if(v===null)renderCorner();else if(v!==undefined)set(v);};};
  track.parts.forEach((q,i)=>{
    const id='trackPart-'+i,el=document.getElementById(id+'-kind');
    el.onchange=()=>{const turns=['left','right'].includes(el.value),next=turns&&q.kind==='turn'?{...q,to:el.value}:freshPart(el.value);setTrack({...track,parts:track.parts.map((p,k)=>k===i?next:p)},id+'-kind');};
    ['length','radius','angle','rise','ease','bank','height','count','slant','approach'].forEach(k=>num(id+'-'+k,k,v=>change(i,{[k]:v},id+'-'+k)));
  });
  ['width','wall'].forEach(k=>num('track-'+k,k,v=>setTrack({...track,[k]:v},'track-'+k)));
  $('#trackName').onchange=e=>setTrack({...track,name:e.target.value},'trackName');
  $('#trackStart').onchange=e=>{if(e.target.value)setTrack({...trackFrom(e.target.value,t('track.start.'+e.target.value)),width:track.width,wall:track.wall},'trackStart');};
  $('#trackOpen').onclick=()=>$('#trackFile').click();
  $('#trackSave').onclick=()=>{const name=(track.name||t('track.unnamed')).replace(/[\\/:*?"<>|\x00-\x1f]+/g,'-');download(name+'.track.json',JSON.stringify(trackFile(track),null,1),'application/json');toast(t('track.saved',{0:name+'.track.json'}));};
  $$('[data-track]').forEach(b=>b.onclick=()=>{
    const i=Number(b.dataset.part),act=b.dataset.track,parts=track.parts.slice();let to=i;
    if(act.startsWith('add-'))parts.push(freshPart(act.slice(4)));else if(act==='remove'){parts.splice(i,1);to=Math.min(i,parts.length-1);}
    else{to=act==='up'?i-1:i+1;[parts[i],parts[to]]=[parts[to],parts[i]];}
    setTrack({...track,parts},'trackPart-'+to+'-kind');
  });
  const laid=layTrack(track),map=$('#trackMap');drawTrackMap(map,map.clientWidth||120,laid);const sideways=$('#trackSide');if(sideways)drawTrackSide(sideways,56,laid);
}
// Changes the settings as one undo step; focus: id of the field to go back to.
function setCorner(change,focus){
  pushHistory();change();S.corner=cleanCorner(S.corner);forgetRun();refresh();renderCorner();
  const el=document.getElementById(focus);if(el)el.focus({preventScroll:true});
}
// The number of a field, null for an empty one, or undefined (and the reason is shown) when it cannot be used.
function cornerNumber(el,key){
  if(el.value.trim()===''&&!el.validity.badInput)return null;
  const v=parseFloat(el.value),[lo,hi]=limitsOf(key);if(v>=lo&&v<=hi)return v;
  toast(t('coilSpec.range',{0:el.closest('.field').querySelector('label').firstChild.textContent.trim(),1:lo,2:hi}));renderCorner();
}
function bindCornerForm(){
  const num=(id,key,set)=>{const el=document.getElementById(id);el.onchange=()=>{const v=cornerNumber(el,key);if(v!==undefined)setCorner(()=>set(v),id);};};
  const choose=(id,set)=>{const el=document.getElementById(id);el.onchange=()=>setCorner(()=>set(el.value),id);},C=S.corner;
  num('cornerHeight','height',v=>{C.height=v;});num('cornerPull','pull',v=>{C.pull=v;});
  num('cornerFront','load',v=>{C.front=v;});num('cornerRear','load',v=>{C.rear=v;});num('cornerSpeed','speed',v=>{C.speed=v;});
  ['front','rear'].forEach(end=>{choose('cornerTire-'+end,kind=>{C.tires[end]={kind,grip:null,bounce:null};});num('cornerGrip-'+end,'grip',v=>{C.tires[end].grip=v;});num('cornerRebound-'+end,'bounce',v=>{C.tires[end].bounce=v;});});
  const rollers=cornerRollers(),give=(r,q)=>{['face','bounce','drag','slide','thrust'].forEach(k=>delete r[k]);Object.assign(r,cleanFace(q));};
  rollers.forEach(({r})=>{
    choose('cornerFace-'+r.id,face=>give(r,{face,thrust:r.thrust}));
    [['cornerBounce-','bounce'],['cornerDrag-','drag'],['cornerSlide-','slide'],['cornerThrust-','thrust']].forEach(([id,k])=>num(id+r.id,k,v=>give(r,{...r,[k]:v})));
  });
  bindTrackForm();
  const all=$('#cornerFaceAll');if(all)all.onclick=()=>setCorner(()=>rollers.slice(1).forEach(({r})=>give(r,rollers[0].r)),'cornerFaceAll');
  $$('#cornerForm [data-fold]').forEach(el=>el.ontoggle=()=>{S.openFolds[el.dataset.fold]=el.open;});
  const read=id=>{const v=parseFloat(document.getElementById(id)?.value);return v>=0?v:NaN;},worth={
    grip:()=>Math.tan(clamp(read('calc-grip-a'),0,70)*D2R),drag:()=>Math.tan(clamp(read('calc-drag-a'),0,70)*D2R),slide:()=>Math.tan(clamp(read('calc-slide-a'),0,70)*D2R),height:()=>read('calc-height-a')/2/Math.tan(clamp(read('calc-height-b'),1,89)*D2R),
    bounce:()=>Math.sqrt(read('calc-bounce-b')/read('calc-bounce-a')),speed:()=>read('calc-speed-a')/read('calc-speed-b')};
  if(cornerTread())$('[data-calc=height] input').value=fmt(cornerTread(),1);
  $$('[data-calc]').forEach(el=>el.oninput=()=>{const k=el.dataset.calc,v=worth[k]();$('#calc-'+k).textContent=Number.isFinite(v)?fmt(v,k==='drag'?3:k==='height'?1:2):'—';});
}

/* ---------- drawing ----------
   In space (corner-3d.js), or from above: then the lane runs from left to right and the car stays near the middle. */
const screenOf=(at,a,scale,w,h)=>{const c=-Math.sin(a),s=Math.cos(a);return([x,y])=>[w/2+((x-at[0])*c+(y-at[1])*s)*scale,h/2+((x-at[0])*s-(y-at[1])*c)*scale];};
// The canvas at this size, empty, to be drawn on in CSS pixels.
function cornerPaper(canvas,w,h){
  const dpr=devicePixelRatio||1,W=Math.round(w*dpr),H=Math.round(h*dpr),ctx=canvas.getContext('2d');
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;canvas.style.height=h+'px';}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);return ctx;
}
function drawCorner(){
  const{now,frame,view}=cornerRun;if(!now)return;
  const run=now.runs[0],f=run.frames[frame],w=$('#cornerView').clientWidth;if(!w)return;
  const space=view!=='plan'&&openStage($('#cornerGl'),$('#cornerMarks'),now);if(!space&&view!=='plan')setCornerView('plan',false);
  $('#cornerStage').hidden=!space;$('#cornerCanvas').hidden=space;
  if(space){const h=Math.round(clamp(w*0.58,Math.min(300,w),Math.max(240,innerHeight*0.52)));$('#cornerStage').style.height=h+'px';drawStage(f,w,h);}else drawPlan(now,f,w);
  drawTrackMap($('#cornerMap'),64,now.track,f,cornerHeading(now.setup.car,f));
  const side=$('#cornerSide');side.hidden=!highestOf(now.track)&&run.fly.high<=1;if(!side.hidden)drawTrackSide(side,56,now.track,run,f);
  $('#cornerTime').value=frame;$('#cornerSay').textContent=cornerWords(run,f);
}
const cornerHeading=(car,f)=>{const{turn:A}=cornerPose(car,f);return Math.atan2(-(A[0]*car.f[0]+A[1]*car.f[1]),A[3]*car.f[0]+A[4]*car.f[1]);};
function setCornerView(view,draw=true){
  cornerRun.view=view;if(view!=='plan')setStageView(view);
  $$('#cornerViews button').forEach(b=>{const on=b.dataset.cornerView===view;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  if(draw)drawCorner();
}
function drawPlan({setup,track,runs},f,w){
  const canvas=$('#cornerCanvas'),high=track.half*2+46,scale=Math.min(w/clamp(w/1.7,205,330),Math.max(180,innerHeight*0.55)/high),reach=w/scale,h=Math.round(high*scale);
  const ctx=cornerPaper(canvas,w,h),lane=track.frame(f.s,{leg:0}),to=screenOf([lane.x,lane.y],lane.a,scale,w,h),{at:here}=cornerPose(setup.car,f);
  ctx.fillStyle=CV.mat;ctx.fillRect(0,0,w,h);ctx.lineJoin='round';
  const path=(pts,close=true)=>{ctx.beginPath();pts.forEach((p,i)=>{const q=to(p);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});if(close)ctx.closePath();};
  const line=(n,a,b)=>{const pts=[];for(let s=a;s<=b;s+=6)pts.push(track.at(s,n));return pts;},a=f.s-reach*0.8,b=f.s+reach*0.8;
  for(const side of[-1,1]){path([...line(side*track.half,a,b),...line(side*(track.half+40),a,b).reverse()]);ctx.fillStyle=CV.pillNeutral;ctx.globalAlpha=0.35;ctx.fill();ctx.globalAlpha=1;path(line(side*track.half,a,b),false);ctx.strokeStyle=CV.plateStroke;ctx.lineWidth=2;ctx.stroke();}
  ctx.lineWidth=1;ctx.strokeStyle=CV.gridMajor; // marks on the floor show that it moves
  for(let s=Math.ceil(a/50)*50;s<=b;s+=50){path([track.at(s,-track.half),track.at(s,track.half)],false);ctx.stroke();}
  for(const s of track.turns.flatMap(q=>[q.from,q.to]))if(s>a&&s<b){path([track.at(s,-track.half),track.at(s,track.half)],false);ctx.strokeStyle=CV.axis;ctx.lineWidth=2;ctx.stroke();}
  setup.wheels.forEach(pts=>{path(pts.map(p=>here(-1,0,p,setup.axle)));ctx.fillStyle=CV.tire3d;ctx.fill();ctx.strokeStyle=CV.plateStroke;ctx.lineWidth=1;ctx.stroke();});
  path(S.chassis.outline.map(p=>here(-1,0,p,setup.axle)));ctx.fillStyle=CV.labelBg;ctx.globalAlpha=0.25;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=CV.chassis;ctx.lineWidth=1.2;ctx.stroke();
  setup.plates.slice().sort((p,q)=>p.inst.z-q.inst.z).forEach(({inst,sim,i})=>{
    path(worldOutline(inst).map(p=>here(sim,i,p,inst.z)));ctx.fillStyle=plateFill(inst)||CV.jigFill;ctx.globalAlpha=0.75;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=sim<0?CV.jigStroke:CV.sel;ctx.lineWidth=sim<0?1:1.8;ctx.stroke();
  });
  const words=[];
  setup.car.rollers.forEach((r,k)=>{
    const p=here(r.sim,r.i,r.p,r.z),[x,y]=to(p),push=f.push[k],on=Math.abs(push)>=0.05;
    ctx.beginPath();ctx.arc(x,y,r.r*scale,0,Math.PI*2);ctx.fillStyle=ROLLER_COLORS[Math.round(r.r*2)]||CV.sel;ctx.fill();ctx.strokeStyle=on?CV.remove:CV.labelBg;ctx.lineWidth=on?2.5:1;ctx.stroke();
    if(!on)return;
    const spot=track.find(...p,f.s,{leg:0},3),d=Math.sign(push),long2=Math.hypot(spot.Rx,spot.Ry)||1,out=[spot.Rx/long2,spot.Ry/long2],edge=[p[0]+out[0]*d*r.r,p[1]+out[1]*d*r.r],far=[p[0]-out[0]*d*(r.r+6),p[1]-out[1]*d*(r.r+6)],[ex,ey]=to(edge),[fx,fy]=to(far),l=Math.hypot(fx-ex,fy-ey),u=[(fx-ex)/l,(fy-ey)/l],long=clamp(Math.sqrt(Math.abs(push))*9,8,48)*Math.min(1,scale/2.4);
    const tip=[ex+u[0]*long,ey+u[1]*long];ctx.strokeStyle=ctx.fillStyle=CV.remove;ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(...tip);ctx.stroke();
    ctx.beginPath();ctx.moveTo(tip[0]+u[0]*6,tip[1]+u[1]*6);ctx.lineTo(tip[0]-u[1]*5,tip[1]+u[0]*5);ctx.lineTo(tip[0]+u[1]*5,tip[1]-u[0]*5);ctx.fill();
    words.push([fmt(Math.abs(push),1)+' N',ex-u[0]*11,ey-u[1]*11]);
  });
  ctx.font='600 12px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  const tag=(text,x,y,color)=>{const q=ctx.measureText(text).width+10;ctx.fillStyle=CV.labelBg;ctx.fillRect(x-q/2,y-9,q,18);ctx.fillStyle=color;ctx.fillText(text,x,y+1);};
  words.forEach(([text,x,y])=>tag(text,clamp(x,30,w-30),clamp(y,10,h-10),CV.remove));
}
// The whole track, small, what is higher over what is lower, with the car on it once there is a run.
function drawTrackMap(canvas,side,track,f,turn){
  const pts=[];for(let s=track.from;s<=track.to;s+=20)pts.push(track.at(s,0));
  const x0=Math.min(...pts.map(p=>p[0])),x1=Math.max(...pts.map(p=>p[0])),y0=Math.min(...pts.map(p=>p[1])),y1=Math.max(...pts.map(p=>p[1])),k=(side-14)/Math.max(x1-x0,y1-y0),ctx=cornerPaper(canvas,side,side);
  const to=([x,y])=>[side/2+(x-(x0+x1)/2)*k,side/2-(y-(y0+y1)/2)*k],wide=clamp(track.half*2*k,3,14),bits=[];
  for(let i=0;i+1<pts.length;i+=8)bits.push(pts.slice(i,i+9));
  bits.sort((a,b)=>a[0][2]-b[0][2]).forEach(bit=>{for(const[color,more]of[[CV.labelBg,2.5],[CV.pillNeutral,0]]){ctx.beginPath();bit.forEach((p,i)=>{if(i)ctx.lineTo(...to(p));else ctx.moveTo(...to(p));});ctx.strokeStyle=color;ctx.lineWidth=wide+more;ctx.lineCap=more?'butt':'round';ctx.stroke();}});
  if(!f)return;
  const[x,y]=to([f.x,f.y]);ctx.save();ctx.translate(x,y);ctx.rotate(-turn);ctx.fillStyle=CV.warn;ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(4.5,5);ctx.lineTo(-4.5,5);ctx.fill();ctx.restore();
}
// The track from the side, stretched upwards: its floor with the numbers of its parts, and how high the car went.
function drawTrackSide(canvas,h,track,run,f){
  const w=canvas.clientWidth||300,ctx=cornerPaper(canvas,w,h),pts=[];for(let s=track.from;s<=track.to;s+=20)pts.push([s,track.at(s,0)[2]]);
  const way=run?run.frames.map(q=>[q.s,q.z]):[],all=[...pts,...way].map(p=>p[1]),lo=Math.min(...all),hi=Math.max(...all,lo+20),to=([s,z])=>[4+(s-track.from)/(track.to-track.from)*(w-8),h-16-(z-lo)/(hi-lo)*(h-24)];
  const line=(list,color,wide)=>{ctx.beginPath();list.forEach((p,i)=>{if(i)ctx.lineTo(...to(p));else ctx.moveTo(...to(p));});ctx.strokeStyle=color;ctx.lineWidth=wide;ctx.stroke();};
  ctx.font='600 10px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='alphabetic';let last=-Infinity;
  track.legs.forEach(g=>{const[x]=to([g.from,lo]);ctx.fillStyle=CV.gridMajor;ctx.fillRect(x,4,1,h-18);if(g.part<0||g.side)return;const[a]=to([(g.from+g.to)/2,lo]);if(a-last>14){ctx.fillStyle=CV.plateStroke;ctx.fillText(String(g.part+1),a,h-3);last=a;}});
  line(pts,CV.plateStroke,2.5);if(way.length)line(way,CV.warn,1.5);
  if(f){const[x,y]=to([f.s,f.z]);ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle=CV.remove;ctx.fill();}
}
const partText=part=>part<0?t('track.lead'):t('track.part',{0:part+1});
const angleText=v=>Math.abs(v)<0.05?t('corner.straight'):t(v>0?'corner.inward':'corner.outward',{0:fmt(Math.abs(v),1)});
function cornerWords(run,f){
  const{setup,track}=cornerRun.now,on={},turn=track.turns.findLast(q=>f.s>=q.from)||track.turns[0],leg=track.legs.findLast(g=>f.s>=g.from)||track.legs[0];
  setup.car.rollers.forEach((r,k)=>{if(Math.abs(f.push[k])<0.05)return;const o=setup.car.o,d=setup.car.f,front=(r.p[0]-o[0])*d[0]+(r.p[1]-o[1])*d[1]>=0;on[(front?'front':'rear')+(f.push[k]*(turn?turn.dir:1)>0?'Out':'In')]=true;});
  const what=on.frontIn||on.rearIn?on.frontOut||on.rearOut?'both':'inner':on.frontOut&&on.rearOut?'outer':on.frontOut?'frontOut':on.rearOut?'rearOut':'none',said=[];
  said.push(S.track.parts.length>1||!turn?leg.part<0?t(leg===track.legs[0]?'track.leadIn':'track.leadOut'):partText(leg.part):t(f.s<turn.from?'corner.before':f.s<turn.to?'corner.within':'corner.after'));
  if(f.air>1)said.push(t('corner.flying',{0:fmt(f.air,0)}));
  if(f.air<=1||what!=='none')said.push(t('corner.say.'+(turn||what==='none'?what:'wall')));
  said.push(turn&&f.s>=turn.from?t('corner.head',{0:angleText(f.yaw*turn.dir)}):t('corner.head',{0:Math.abs(f.yaw)<0.05?t('corner.straight'):t(f.yaw>0?'corner.toLeft':'corner.toRight',{0:fmt(Math.abs(f.yaw),1)})}));
  if(Math.abs(f.pitch)>=1)said.push(t(f.pitch>0?'corner.noseUp':'corner.noseDown',{0:fmt(Math.abs(f.pitch),0)}));if(Math.abs(f.roll)>=1)said.push(t(f.roll>0?'corner.leanRight':'corner.leanLeft',{0:fmt(Math.abs(f.roll),0)}));
  return said.join(t('punct.sep'));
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
const turnStats=q=>statHTML(t('corner.exitAngle'),anglesText(q.exit))+statHTML(t('corner.mostAngle'),anglesText(q.most))+statHTML(t('corner.exitSpeed'),span(q.speed,2,' m/s'));
function turnBlock(q,i){
  const{setup,track}=cornerRun.now,part=S.track.parts[track.turns[i].part],name=rollerName(S.rollers.find(r=>r.id===setup.car.rollers[q.by].id));
  return'<div class="track-turn"><h4>'+t('track.turn',{0:i+1})+t('punct.sep')+t('track.'+(part.kind==='slant'?slantName(part):part.to))+' R'+shortNumber(part.radius)+t('punct.sep')+shortNumber(part.angle||180)+'°</h4><button class="btn" data-see-turn="'+i+'">'+t('track.see')+'</button></div><div class="jig-stats corner-stats">'+turnStats(q)+statHTML(t('corner.mostPush',{0:name}),span(q.push,1,' N'))+'</div>';
}
function renderCornerResult(){
  const{now}=cornerRun;if(!now)return;
  const{setup,sum}=now,all=CORNER_CASES.length,bad=[],most=sum.peak.map((v,k)=>[v,k]).sort((a,b)=>b[0][1]-a[0][1])[0],name=k=>rollerName(S.rollers.find(r=>r.id===setup.car.rollers[k].id));
  sum.ends.forEach(q=>bad.push(t('corner.'+q.end,{0:q.n,1:sum.n})+(now.track.legs.length>3?t('punct.open')+listJoin(q.parts.map(partText))+t('punct.close'):'')));
  if(sum.hit)bad.push(t('corner.hitWall',{0:sum.hit,1:sum.n,2:listJoin(sum.hits)}));
  const moves=sum.travel.filter(m=>m.hi-m.lo>1e-9).map(m=>{
    const q=S.motions.find(o=>o.id===m.id),turn=q.kind==='turn',far=Math.max(-m.lo,m.hi);
    return statHTML(escapeHTML(t('corner.gave',{0:q.name})),fmt(turn?far/D2R:far,1)+(turn?'°':' mm')+(m.stop?t('punct.sep')+t('corner.atStop',{0:m.stop,1:sum.n}):''));
  });
  const coils=[...sum.coils].map(([id,l])=>{const q=S.coils.find(o=>o.id===id);return statHTML(escapeHTML(coilTitle(q)),t('corner.pressed',{0:fmt(q.len,1),1:fmt(l,1)}));});
  const flew=sum.high&&sum.high[1]>1?statHTML(t('corner.mostHigh',{0:partText(sum.fly.part)}),span(sum.high,0,' mm'))+statHTML(t('corner.mostLong'),span(sum.long.map(v=>v/10),0,' cm')):'';
  $('#cornerResult').innerHTML=(sum.n<all?'<p class="note" role="status">'+t('corner.working',{0:sum.n,1:all})+'</p>':'')
    +bad.map(s=>'<p class="note bad">'+escapeHTML(s)+'</p>').join('')
    +'<div class="jig-stats corner-stats">'+(sum.turns.length===1?turnStats(sum.turns[0]):'')+statHTML(t('corner.mostPush',{0:name(most[1])}),span(most[0],1,' N'))+flew+moves.join('')+coils.join('')+'</div>'+(sum.scrapes.length?'<p class="note bad">'+escapeHTML(t('corner.scrapes',{0:listJoin(sum.scrapes)}))+'</p>':'')+(sum.turns.length>1?sum.turns.map(turnBlock).join(''):'')
    +(sum.n===all&&!sum.ends.length&&sum.turns.length?'<p class="note">'+(sum.main?t('corner.main',{0:t('corner.by.'+sum.main.key),1:fmt(sum.main.by,1)}):t('corner.noMain'))+'</p>':'')+'<p class="note">'+t('corner.estimate')+'</p>';
  $$('[data-see-turn]').forEach(b=>b.onclick=()=>{const{frames}=now.runs[0],from=now.track.turns[Number(b.dataset.seeTurn)].from,i=frames.findIndex(f=>f.s>=from-60);cornerRun.frame=i<0?frames.length-1:i;$('#cornerOverlay .disc-body').scrollTop=0;drawCorner();playCorner(true);});
}

/* ---------- running ---------- */
function forgetRun(){closeStage();cornerRun.job++;cornerRun.now=null;cornerRun.live=false;}
function startCorner(){
  const setup=cornerSetup();if(!setup.car)return;
  forgetRun();const job=cornerRun.job,track=layTrack(S.track),runs=[];let going=null;
  const more=async()=>{
    if(!runs.length&&!going&&cornerRun.view!=='plan'&&!await needThree())toast(t('corner.no3D'),5000);if(job!==cornerRun.job)return;
    const until=performance.now()+30,had=runs.length;
    do{going??=startCar(cornerCase(setup.car,CORNER_CASES[runs.length]),track,!runs.length);const{done,value}=going.next();if(done){runs.push(value);going=null;}}while(runs.length<CORNER_CASES.length&&(performance.now()<until&&!(!had&&runs.length)));
    if(runs.length>had){
      const first=!cornerRun.now;cornerRun.now={setup,track,runs,sum:cornerSummary(runs)};
      if(first){cornerRun.frame=0;renderCorner();$('#cornerOverlay .disc-body').scrollTop=0;if(!matchMedia('(prefers-reduced-motion:reduce)').matches)playCorner(true);}else renderCornerResult();
    }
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
  try{const kept=JSON.parse(localStorage.getItem(TRACK_STORE)||'null');if(kept)S.track=readTrackFile(kept);}catch(e){/* cannot be read: the first track */}
  $('#trackFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)openTrackFile(file);};
  const overlay=$('#cornerOverlay');bindModal([],overlay,$('#cornerClose'));
  $('#cornerBtn').onclick=$('#cornerMenu').onclick=()=>{forgetRun();renderCorner();openModal(overlay,$('#cornerClose'));};
  $('#cornerStart').onclick=startCorner;$('#cornerViews').onclick=e=>{const b=e.target.closest('[data-corner-view]');if(b)setCornerView(b.dataset.cornerView);};setCornerView(cornerRun.view,false);
  $('#cornerPlay').onclick=()=>playCorner(!cornerRun.live);
  $('#cornerTime').oninput=e=>{playCorner(false);cornerRun.frame=Number(e.target.value);drawCorner();};
  $('#cornerPace').onchange=e=>{cornerRun.speed=Number(e.target.value);};
  new ResizeObserver(()=>{if(cornerOpen())drawCorner();}).observe($('#cornerView'));
}

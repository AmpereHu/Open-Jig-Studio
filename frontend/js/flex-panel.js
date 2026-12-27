// Open Jig Studio — two parts of the dialog of the cornering simulation (corner-panel.js): a chassis cut in three with its
// springs, and the weights added to the car, which are dragged on a drawing of it. What they mean is in flex-car.js.
import { CV } from './app.js';
import { carAxes, cornerBalance, wheelOutlines } from './corner-car.js';
import { cornerField, cornerPaper, cornerPick, renderCorner, setCorner, shortNumber } from './corner-panel.js';
import { BALLAST_MAX, CORNER_LIMITS, FLEX_COILS, FLEX_CUTS, FLEX_SEATS } from './corner-specs.js';
import { chassisHasModel } from './chassis.js';
import { FLEX_ENDS, ballastSeat, flexFacts, sawnPieces } from './flex-car.js';
import { listJoin, t } from './i18n.js';
import { isPocket } from './jig-pocket.js';
import { coilName, oilName } from './spring-dialog.js';
import { openChassisCuts } from './move3d.js';
import { plateLabel } from './objects.js';
import { $, $$, S, clamp, closeModal, escapeHTML, fmt, foldHTML, statHTML, worldOutline } from './state.js';

const MIDLINE_PULL=1.5,DOT_REACH=22; // mm: a weight goes onto the middle of the car from there; px: how near a press has to be
/* ---------- the chassis ---------- */
const flexEndHTML=(end,facts)=>{
  const q=S.corner.flex[end],f=facts?.ends[end];
  return'<fieldset class="corner-roller"><legend>'+t('flex.'+end)+'</legend>'+cornerField('flexTravel-'+end,t('flex.travel'),shortNumber(q.travel),'flexTravel','any')
    +cornerPick('flexSpec-'+end,t('flex.spec'),S.springTable.coils.map(s=>[s.key,coilName(s)]),(f?f.springs.spec:S.springTable.coils.find(s=>s.key===q.spec)||S.springTable.coils[0]).key)
    +cornerPick('flexN-'+end,t('flex.count'),Array.from({length:FLEX_COILS},(_,i)=>[i+1,String(i+1)]),q.n)+cornerPick('flexCut-'+end,t('flex.cut'),FLEX_CUTS.map(k=>[k,t(k===1?'flex.whole':'flex.part',{0:Math.round(k*100)})]),q.cut)
    +cornerField('flexPreload-'+end,t('flex.preload'),shortNumber(q.preload),'flexPreload','any')+cornerPick('flexGrease-'+end,t('flex.grease'),S.springTable.oils.map(o=>[o.key,oilName(o)]),q.grease)
    +cornerField('flexMass-'+end,t('flex.mass'),q.mass??f?.auto??'','flexMass','any',q.mass===null?'estimate':'changed')+'</fieldset>'+(f?flexSay(end,q,f):'');
};
function flexSay(end,q,{springs:s,sag,slide}){
  const said=[t('flex.lengths',{0:fmt(s.len,1),1:fmt(s.len-s.hi,1)})];if(sag!==null)said.unshift(t('flex.sag',{0:fmt(sag,1),1:fmt(s.hi-sag,1)}));
  return'<p class="note">'+said.join(t('punct.clauseSep'))+t('punct.period')+'</p>'+(s.hi<q.travel-0.05?'<p class="note bad">'+t('flex.solid',{0:fmt(s.hi,1),1:shortNumber(q.travel)})+'</p>':'')
    +(slide.room!==null&&slide.room<q.travel-0.05?'<p class="note bad">'+t(slide.room<0.3?'saw.stuck':'saw.short',{0:t('flex.'+end),1:fmt(slide.room,1),2:shortNumber(q.travel)})+'</p>':'');
}
export function flexFormHTML(){
  const{flex}=S.corner,facts=flex.on?flexFacts():null;
  const seg='<div class="seg" role="group" aria-label="'+t('flex.title')+'">'+[false,true].map(on=>'<button type="button" data-flex-on="'+on+'" class="'+(on===flex.on?'on':'')+'" aria-pressed="'+(on===flex.on)+'">'+t(on?'flex.cutInThree':'flex.onePiece')+'</button>').join('')+'</div>';
  if(!flex.on)return'<h3>'+t('flex.title')+'</h3>'+seg;
  const least=facts?Math.min(...FLEX_ENDS.map(e=>facts.ends[e].springs.hi)):0,seatName=k=>t('flex.'+k);
  const sawn=!!sawnPieces(),model=chassisHasModel(),seats=!facts?'':(sawn?'':'<div class="grid2">'+FLEX_ENDS.map(end=>cornerField('flexSplit-'+end,t('flex.split.'+end),shortNumber(facts.split[end]),'flexSplit','any',flex.split[end]===null?'estimate':'changed')).join('')+'</div>')
    +facts.groups.map((g,i)=>'<div class="field"><label for="flexSeat-'+i+'">'+escapeHTML(listJoin(g.plates.map(plateLabel)))+'</label><select id="flexSeat-'+i+'"><option value="">'+t('flex.auto',{0:seatName(g.auto)})+'</option>'+FLEX_SEATS.map(k=>'<option value="'+k+'"'+(g.plates.some(p=>flex.seats[p.uid])&&g.seat===k?' selected':'')+'>'+seatName(k)+'</option>').join('')+'</select></div>').join('');
  return'<h3>'+t('flex.title')+'</h3>'+seg+'<p class="note">'+t('flex.how')+'</p>'+(model&&facts?(sawn?'':'<p class="note must">'+t('saw.notYet')+'</p>')+'<button class="btn" id="flexSaw">'+t('saw.open')+'</button>':'')+FLEX_ENDS.map(end=>flexEndHTML(end,facts)).join('')
    +(facts&&facts.clear!==null?'<p class="note'+(facts.clear<least?' bad':'')+'">'+t(facts.clear<least?'flex.clearShort':'flex.clear',{0:fmt(facts.clear,1),1:fmt(least,1)})+'</p>':'')
    +'<p class="note">'+t('flex.travelNote')+'</p><button class="btn" id="flexSame">'+t('flex.same')+'</button>'
    +(facts?'<div class="corner-folds">'+foldHTML('flexSeats',t('flex.seats'),'<p class="note">'+t('flex.seatsNote')+'</p>'+seats)+'</div>':'');
}
/* ---------- the weights ---------- */
export function ballastFormHTML(){
  const{ballast,flex}=S.corner,b=cornerBalance(),axes=carAxes(),facts=flex.on?flexFacts():null;
  const row=(q,i)=>'<fieldset class="corner-roller"><legend>'+t('ballast.name',{0:i+1})+'</legend>'+cornerField('ballastG-'+i,t('ballast.grams'),shortNumber(q.g),'loadGrams','any')+cornerField('ballastAlong-'+i,t('ballast.along'),shortNumber(q.along),'loadAlong','any')
    +cornerField('ballastRight-'+i,t('ballast.right'),shortNumber(q.right),'loadRight','any')+cornerField('ballastHigh-'+i,t('ballast.high'),shortNumber(q.high),'loadHigh','any')
    +(facts?cornerPick('ballastOn-'+i,t('ballast.on'),[['',t('flex.auto',{0:t('flex.'+ballastSeat({...q,on:undefined},axes,facts.split))})],...FLEX_SEATS.map(k=>[k,t('flex.'+k)])],q.on||''):'')
    +'<div class="field"><button class="btn danger" data-ballast-del="'+i+'">'+t('ballast.del')+'</button></div></fieldset>';
  const sum=!b||!axes?'<p class="note">'+t('ballast.needLoad')+'</p>':'<div class="jig-stats corner-stats">'+statHTML(t('ballast.total'),fmt(b.m,1)+' g'+(b.added?t('punct.open')+t('ballast.added',{0:fmt(b.added,1)})+t('punct.close'):''))+statHTML(t('ballast.split'),fmt(b.front,1)+'／'+fmt(b.rear,1)+' g')
    +statHTML(t('ballast.middle'),t('ballast.behind',{0:fmt(b.behind,1)})+(Math.abs(b.right)>=0.05?t('punct.comma')+t(b.right>0?'ballast.toRight':'ballast.toLeft',{0:fmt(Math.abs(b.right),1)}):''))+statHTML(t('corner.height'),b.high===null?'—':fmt(b.high,1))+'</div>';
  return'<h3>'+t('ballast.title')+'</h3><p class="note">'+t('ballast.how')+'</p>'+(axes?'<canvas id="ballastMap" role="img" aria-label="'+t('ballast.picture')+'"></canvas>':'')+sum+ballast.map(row).join('')
    +(axes&&ballast.length<BALLAST_MAX?'<button class="btn" id="ballastAdd">'+t('ballast.add')+'</button>':'');
}
/* The car from above, its front to the right, with the weights. drag: {i, along, right} while one is moved.
   Returns {to, from} between the car (mm ahead, mm to the right) and the canvas. */
function drawBallast(drag=null){
  const canvas=$('#ballastMap'),axes=carAxes(),w=canvas?.clientWidth;if(!w||!axes)return null;
  const plates=S.instances.filter(i=>i.visible&&!isPocket(i)).map(worldOutline),rings=[S.chassis.outline,...plates],far=Math.min(CORNER_LIMITS.loadAlong[1]+8,Math.max(80,...rings.flat().map(p=>Math.abs(axes.ahead(p))+8))),k=Math.min(w/2/far,3),h=Math.round(124*k),ctx=cornerPaper(canvas,w,h);
  const to=(a,r)=>[w/2+a*k,h/2+r*k],path=pts=>{ctx.beginPath();pts.forEach((p,i)=>{const q=to(axes.ahead(p),axes.right(p));if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});ctx.closePath();};
  ctx.fillStyle=CV.mat;ctx.fillRect(0,0,w,h);ctx.lineWidth=1;
  wheelOutlines(axes).forEach(pts=>{path(pts);ctx.fillStyle=CV.tire3d;ctx.fill();ctx.strokeStyle=CV.plateStroke;ctx.stroke();});
  path(S.chassis.outline);ctx.globalAlpha=0.3;ctx.fillStyle=CV.labelBg;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=CV.chassis;ctx.stroke();
  plates.forEach(pts=>{path(pts);ctx.globalAlpha=0.35;ctx.fillStyle=CV.jigFill;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=CV.jigStroke;ctx.stroke();});
  const line=(a,b,color)=>{ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle=color;ctx.stroke();};
  ctx.setLineDash([5,4]);line([0,h/2],[w,h/2],CV.axis);
  if(S.corner.flex.on){const{split}=flexFacts(axes);[axes.base/2-split.front,split.rear-axes.base/2].forEach(a=>{const[x]=to(a,0);line([x,6],[x,h-6],CV.sel);});}
  ctx.setLineDash([]);ctx.font='600 11px "IBM Plex Mono",monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  const b=cornerBalance();if(b){const[x,y]=to(b.along,b.right);ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fillStyle=CV.labelBg;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=CV.remove;ctx.stroke();line([x-10,y],[x+10,y],CV.remove);line([x,y-10],[x,y+10],CV.remove);}
  S.corner.ballast.forEach((q,i)=>{
    const on=drag?.i===i,[x,y]=to(on?drag.along:q.along,on?drag.right:q.right);ctx.beginPath();ctx.arc(x,y,on?13:11,0,Math.PI*2);ctx.fillStyle=CV.warn;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=on?CV.sel:CV.labelBg;ctx.stroke();ctx.fillStyle='#1b1d21';ctx.fillText(String(i+1),x,y+1);
  });
  ctx.fillStyle=CV.plateStroke;ctx.textAlign='right';ctx.fillText(t('flex.ahead')+' →',w-8,h-10);
  return{to,from:(x,y)=>[(x-w/2)/k,(y-h/2)/k]};
}
function bindBallastMap(){
  const canvas=$('#ballastMap');if(!canvas)return;let map=drawBallast(),drag=null;
  const at=e=>{const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];};
  const hit=p=>{let best=null;S.corner.ballast.forEach((q,i)=>{const[x,y]=map.to(q.along,q.right),d=Math.hypot(x-p[0],y-p[1]);if(d<=DOT_REACH&&(!best||d<=best.d))best={i,d,off:[x-p[0],y-p[1]]};});return best;};
  canvas.addEventListener('touchstart',e=>{map=drawBallast()||map;if(map&&e.touches.length===1&&hit(at(e.touches[0])))e.preventDefault();},{passive:false}); // elsewhere the page scrolls
  canvas.onpointerdown=e=>{
    map=drawBallast()||map;const q=map&&hit(at(e));if(!q)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);
    const from=S.corner.ballast[q.i];drag={i:q.i,off:q.off,along:from.along,right:from.right};drawBallast(drag);
  };
  canvas.onpointermove=e=>{
    if(!drag){canvas.style.cursor=map&&hit(at(e))?'grab':'';return;}
    const p=at(e),[a,r]=map.from(p[0]+drag.off[0],p[1]+drag.off[1]),half=v=>Math.round(v*2)/2;
    drag.along=clamp(half(a),...CORNER_LIMITS.loadAlong);drag.right=clamp(Math.abs(r)<MIDLINE_PULL?0:half(r),...CORNER_LIMITS.loadRight);drawBallast(drag);
    [['Along',drag.along],['Right',drag.right]].forEach(([id,v])=>{const key='ballast'+id+'-'+drag.i;document.getElementById(key).value=v;});
  };
  const end=keep=>{const q=drag;drag=null;if(!q)return;const own=S.corner.ballast[q.i];if(!keep||own.along===q.along&&own.right===q.right){renderCorner();return;}setCorner(()=>{own.along=q.along;own.right=q.right;});};
  canvas.onpointerup=()=>end(true);canvas.onpointercancel=()=>end(false);
}
/* num(id, key of the limits, set) and choose(id, set) of corner-panel.js */
export function bindFlexForm(num,choose){
  const{flex,ballast}=S.corner,facts=flex.on?flexFacts():null;
  $$('[data-flex-on]').forEach(b=>b.onclick=()=>{const on=b.dataset.flexOn==='true';if(on!==flex.on)setCorner(()=>{flex.on=on;});$('[data-flex-on="'+on+'"]').focus({preventScroll:true});});
  if(flex.on){
    FLEX_ENDS.forEach(end=>{
      const q=flex[end];num('flexTravel-'+end,'flexTravel',v=>{q.travel=v;});num('flexPreload-'+end,'flexPreload',v=>{q.preload=v;});num('flexMass-'+end,'flexMass',v=>{q.mass=v;});
      choose('flexSpec-'+end,v=>{q.spec=v;});choose('flexN-'+end,v=>{q.n=Number(v);});choose('flexCut-'+end,v=>{q.cut=Number(v);});choose('flexGrease-'+end,v=>{q.grease=v;});
      if(facts&&!sawnPieces())num('flexSplit-'+end,'flexSplit',v=>{flex.split[end]=v;});
    });
    const saw=$('#flexSaw');if(saw)saw.onclick=()=>{closeModal($('#cornerOverlay'));openChassisCuts();};
    $('#flexSame').onclick=()=>setCorner(()=>{const{mass,shaftX,shaftY}=flex.rear;flex.rear={...flex.front,mass,shaftX,shaftY};},'flexSame');
    facts?.groups.forEach((g,i)=>choose('flexSeat-'+i,v=>{g.plates.forEach(p=>{if(v)flex.seats[p.uid]=v;else delete flex.seats[p.uid];});}));
  }
  ballast.forEach((q,i)=>{
    [['G','loadGrams','g'],['Along','loadAlong','along'],['Right','loadRight','right'],['High','loadHigh','high']].forEach(([id,key,k])=>num('ballast'+id+'-'+i,key,v=>{if(v!==null)q[k]=v;}));
    if(facts)choose('ballastOn-'+i,v=>{q.on=v||undefined;});
  });
  $$('[data-ballast-del]').forEach(b=>b.onclick=()=>setCorner(()=>{ballast.splice(Number(b.dataset.ballastDel),1);},'ballastAdd'));
  const add=$('#ballastAdd');if(add)add.onclick=()=>setCorner(()=>{ballast.push({g:2,along:0,right:0,high:S.corner.height??15});},'ballastG-'+ballast.length);
  bindBallastMap();
}

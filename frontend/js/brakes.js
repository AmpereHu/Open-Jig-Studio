// Open Jig Studio — the brakes of the design: put under a plate, dragged, copied, deleted and set, on the board and in the 3D view.
// Their shape is worked out in brake-shape.js; S.brakes is described there. Neither cuts nor STL have any of it.
import { CV } from './app.js';
import { BRAKE_CLEAR, BRAKE_COLORS, BRAKE_FIRST, BRAKE_LIMITS, BRAKE_MAX, BRAKE_SPONGES, GROOVES, GROOVE_FIRST, PRESSES, PRESS_FIRST, brakeCorners, brakeFirm, brakeGain, brakeGrid, brakeGrip, brakePlace, brakeProfile, brakeReach, cleanBrake, stripes } from './brake-shape.js';
import { W2S, S2W, canvas, ctx, drawPill, pressTap, refresh } from './canvas2d.js';
import { carAxes, carGround } from './corner-car.js';
import { shortNumber } from './corner-panel.js';
import { layTrack } from './corner-track.js';
import { listJoin, t } from './i18n.js';
import { isPocket } from './jig-pocket.js';
import { boardToPlate } from './motion.js';
import { drawOrder, plateLabel } from './objects.js';
import { $, D2R, S, bboxOf, clamp, escapeHTML, fmt, foldHTML, invXform, isTypingTarget, normDeg, pointInPoly, pushHistory, signedDeg, toast } from './state.js';
import { partTitle } from './track-editor.js';

const BRAKE_COPY=6,MIDDLE_PULL=4; // mm a copy lies beside the first one; from how near the middle of the car is taken
const cents=v=>Math.round(v*100)/100;
export function selBrake(){return S.brakes.find(b=>b.id===S.selectedBrakeId)||null;}
export function brakePlate(b){return S.instances.find(i=>i.uid===b.uid);}
export function brakeName(b){return t('brake.no',{0:S.brakes.indexOf(b)+1});}
export function brakeAbout(b){return t('brake.sponge.'+b.sponge)+' '+fmt(b.thick,1)+' mm';}
// What is done to it, for the instructions.
export function brakeWork(b){
  const{cut,groove:g,press:p}=b;return[p&&p.to<b.thick&&t('brake.press.'+seenAs(b,p.kind))+' → '+fmt(p.to,1)+' mm',cut&&t('brake.cut')+' '+fmt(cut.deg,1)+'°'+t('punct.open')+t('brake.thin')+t('punct.colon')+t('brake.'+seenAs(b,cut.thin))+t('punct.close'),g&&t('brake.groove.'+g.kind)+' '+[g.wide,g.gap,g.deep].map(v=>fmt(v,1)).join(' / ')+' mm'].filter(Boolean);
}
export function settleBrakes(){
  if(!S.brakes.length)return;const n=S.brakes.length;S.brakes=S.brakes.filter(b=>S.instances.some(i=>i.uid===b.uid&&!isPocket(i)));
  if(!selBrake())S.selectedBrakeId=null;if(S.brakes.length<n)toast(t('brake.gone',{0:n-S.brakes.length}));
}
// With a copy of their plate.
export function copyBrakesTo(from,to){S.brakes.push(...S.brakes.filter(b=>b.uid===from).slice(0,Math.max(0,BRAKE_MAX-S.brakes.length)).map(b=>({...JSON.parse(JSON.stringify(b)),id:S.brakeSeq++,uid:to})));}
// A plate was cut into pieces: each brake stays where it is, under the piece at its middle. was: the plate before
export function brakesToPieces(was,pieces){
  S.brakes.forEach(b=>{if(b.uid!==was.uid)return;const at=brakePlace(b,was).at,to=pieces.find(i=>pointInPoly(...invXform(i,at),i.outline))||pieces[0],p=invXform(to,at);b.uid=to.uid;[b.x,b.y]=p.map(cents);});
}

/* ---------- where it is on the car ---------- */
// Its own front is the front of the car, or 1 without a car: 1 or −1.
const facingOf=(b,axes=carAxes())=>{const i=brakePlate(b),f=axes?axes.f:[0,1],q=brakePlace(b,i).front;return q[0]*f[0]+q[1]*f[1]<-1e-6?-1:1;};
// How to turn its picture, drawn with its own x to the right and y up, for the look from below with the front of the car on top: [x, y].
export function seenBelow(b){const axes=carAxes(),f=axes?axes.f:[0,1],r=brakePlace(b,brakePlate(b)).right;return[r[0]*f[1]-r[1]*f[0]<-1e-6?1:-1,facingOf(b,axes)];}
const swapped=name=>name.replace(/front|back/i,k=>({front:'back',back:'front',Front:'Back',Back:'Front'})[k]);
const seenAs=(b,name)=>facingOf(b)<0?swapped(name):name; // as the car sees it; the same way back
// So that it lies across the car.
function crossways(inst){const f=carAxes()?.f||[0,1],p=invXform(inst,[inst.x+f[0],inst.y+f[1]]);return cents(signedDeg(normDeg(Math.atan2(p[1],p[0])/D2R-90)));}
const reachHeld={key:null,parts:null};
/* What there is to say about its place: {clear: mm to the ground, or null, reach: [{part, deep, slope}] where it touches when the car
   rolls through the track, tip: {deg, thin} the slope there, or null}. */
export function brakeSpot(b){
  const inst=brakePlate(b),axes=carAxes(),ground=axes&&carGround(axes),grid=brakeGrid(b),place=brakePlace(b,inst,grid);if(!axes)return{clear:null,reach:null,tip:null};
  const clear=place.low-ground,along=place.front[0]*axes.f[0]+place.front[1]*axes.f[1],mid=axes.ahead(place.at),bottom=brakeProfile(b,grid).map(([y,deep])=>[mid+y*along,place.top-deep-ground]);
  const key=JSON.stringify([S.track,axes.base,bottom]);if(reachHeld.key!==key)Object.assign(reachHeld,{key,parts:[...brakeReach(layTrack(S.track),axes.base,bottom)].map(([part,q])=>({part,...q}))});
  const reach=reachHeld.parts.filter(q=>q.deep>0.05).sort((p,q)=>p.part-q.part),most=reachHeld.parts.reduce((m,q)=>!m||q.rise>m.rise?q:m,null),deg=most?Math.round(Math.abs(most.slope)*2)/2:0;
  return{clear,reach,tip:deg>=1&&most.rise>0.5?{deg,thin:most.slope>0?'front':'back'}:null,behind:mid<0?-mid-axes.base/2:null,ahead:mid>=0?mid-axes.base/2:null};
}
export function partNamed(part){return t('track.part',{0:part+1})+t('punct.sep')+partTitle(S.track.parts[part]);}

/* ---------- use ---------- */
export function selectBrake(id){S.selectedBrakeId=id;}
// Under the lowest plate at a point of the board, or under that one. False when there is no plate.
export function putBrake([x,y],inst=drawOrder().find(i=>i.visible&&!isPocket(i)&&pointInPoly(...invXform(i,[x,y]),i.outline))){
  if(!inst)return false;if(S.brakes.length>=BRAKE_MAX){toast(t('brake.max',{0:BRAKE_MAX}));return true;}
  const last=S.brakes.at(-1),{w}=bboxOf(inst.outline),p=boardToPlate(inst,middled([x,y]));pushHistory();
  const b={...last?JSON.parse(JSON.stringify(last)):{...BRAKE_FIRST,w:Math.floor(clamp(w,20,BRAKE_FIRST.w))},id:S.brakeSeq++,uid:inst.uid,x:p[0],y:p[1],deg:crossways(inst)}; // set up like the one before
  if(last&&facingOf(last)<0){if(b.cut)b.cut.thin=swapped(b.cut.thin);if(b.press)b.press.kind=swapped(b.press.kind);}
  S.brakes.push(b);selectBrake(b.id);refresh();toast(t('brake.added',{0:plateLabel(inst)}));return true;
}
// Near the middle of the car it goes onto it.
function middled(p){
  const axes=carAxes(),grid=v=>S.snapOn?Math.round(v*2)/2:cents(v);if(!axes)return[S.snapOn&&Math.abs(p[0])<MIDDLE_PULL?0:grid(p[0]),grid(p[1])];
  const n=axes.right(p);return axes.at(grid(axes.ahead(p)),S.snapOn&&Math.abs(n)<MIDDLE_PULL?0:grid(n));
}
export function deleteBrake(){const b=selBrake();if(!b)return;const name=brakeName(b);pushHistory();S.brakes=S.brakes.filter(o=>o!==b);S.selectedBrakeId=null;refresh();toast(t('brake.deleted',{0:name}));}
function duplicateBrake(){
  const b=selBrake();if(S.brakes.length>=BRAKE_MAX){toast(t('brake.max',{0:BRAKE_MAX}));return;}
  pushHistory();const copy={...JSON.parse(JSON.stringify(b)),id:S.brakeSeq++,y:cents(clamp(b.y-BRAKE_COPY,...BRAKE_LIMITS.y))};S.brakes.push(copy);selectBrake(copy.id);refresh();
}
export function brakeAt([x,y]){
  const inside=b=>{const i=brakePlate(b);return!!i&&i.visible&&pointInPoly(x,y,brakeCorners(b,brakePlace(b,i)));},now=selBrake();
  return now&&inside(now)?now:S.brakes.findLast(inside)||null;
}
export function brakeDrag(b,p){return{id:b.id,start:p,from:brakePlace(b,brakePlate(b)).at,saved:false,moved:false};}
export function dragBrakeTo(d,p){
  const b=S.brakes.find(o=>o.id===d.id);if(!b)return;const by=[p[0]-d.start[0],p[1]-d.start[1]];
  if(!d.saved){if(Math.hypot(...by)<=0.05)return;pushHistory();d.saved=d.moved=true;}
  const q=invXform(brakePlate(b),middled([d.from[0]+by[0],d.from[1]+by[1]]));[b.x,b.y]=[cents(clamp(q[0],...BRAKE_LIMITS.x)),cents(clamp(q[1],...BRAKE_LIMITS.y))];
}
// True when the tool is in use: it then has dealt with the press.
export function brakePress(x,y,wx,wy){
  if(S.tool!=='brake')return false;
  const b=brakeAt([wx,wy]);if(b){selectBrake(b.id);S.drag={type:'brake',...brakeDrag(b,[wx,wy])};refresh();return true;}
  if(selBrake()||!drawOrder().some(i=>i.visible&&pointInPoly(...invXform(i,[wx,wy]),i.outline))){
    if(selBrake()){S.selectedBrakeId=null;refresh();}S.drag={type:'pan',startX:x,startY:y,origOx:S.view.ox,origOy:S.view.oy};return true;
  }
  pressTap(x,y,()=>{if(!putBrake([wx,wy]))toast(t('brake.noPlate'));});return true;
}
export function brakeHover(x,y){if(S.tool==='brake')canvas.style.cursor=brakeAt(S2W(x,y))?'move':'';}

/* ---------- pictures ---------- */
const rgbOf=hex=>[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16));
// Each field of the sponge as one dot: darker where it is thinner. heat: how much each cell did, 0 to 1, over it
export function brakeBitmap(b,grid=brakeGrid(b)){
  const{nx,ny,t:thick,high}=grid,low=Math.min(...thick),cv=document.createElement('canvas'),c=cv.getContext('2d');cv.width=nx;cv.height=ny;
  const img=c.createImageData(nx,ny),base=rgbOf(BRAKE_COLORS[b.sponge]),dark=(base[0]+base[1]+base[2])/3<90,to=dark?[190,196,204]:[20,24,30];
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const k=(high-thick[j*nx+i])/Math.max(0.6,high-low)*0.62,o=((ny-1-j)*nx+i)*4;for(let q=0;q<3;q++)img.data[o+q]=base[q]+(to[q]-base[q])*k;img.data[o+3]=255;}
  c.putImageData(img,0,0);return cv;
}
export function drawBrakes(){
  if(!S.brakes.length)return;const on=S.tool==='brake';ctx.save();
  S.brakes.forEach(b=>{
    const i=brakePlate(b);if(!i||!i.visible)return;const place=brakePlace(b,i),pts=brakeCorners(b,place).map(W2S),now=on&&b.id===S.selectedBrakeId,k=S.view.scale;
    ctx.save();ctx.globalAlpha=on?0.88:0.3;const at=W2S(place.at),{right:r,front:f}=place;ctx.transform(r[0]*k,-r[1]*k,-f[0]*k,f[1]*k,at[0],at[1]);ctx.imageSmoothingEnabled=false;ctx.drawImage(brakeBitmap(b),-b.w/2,-b.l/2,b.w,b.l);ctx.restore();
    ctx.globalAlpha=on?1:0.55;ctx.beginPath();pts.forEach((p,n)=>n?ctx.lineTo(...p):ctx.moveTo(...p));ctx.closePath();ctx.setLineDash(now?[]:[6,4]);ctx.lineWidth=now?3:1.8;ctx.strokeStyle=now?CV.sel:CV.warn;ctx.stroke();ctx.setLineDash([]); // dashed: it is under the plate
    if(on)drawPill(brakeName(b),at[0],Math.min(...pts.map(p=>p[1]))-13,now?CV.pillAccent:CV.labelBg,{clamp:true});
  });
  ctx.restore();
}
// Its underside with the front of the car on top, and below it the cut from back to front, three times as high as it is.
function drawBrakePicture(cv,b){
  const dpr=devicePixelRatio||1,w=cv.clientWidth;if(!w)return;const grid=brakeGrid(b),turn=facingOf(b)<0,k=Math.min((w-8)/b.w,90/b.l),bw=b.w*k,bh=b.l*k,sk=Math.min((w-60)/b.l,14),up=Math.min(sk*3,34/Math.max(b.thick,1)),h=Math.round(bh+22+b.thick*up+14);
  cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);cv.style.height=h+'px';const c=cv.getContext('2d'),ink=getComputedStyle(cv).color;c.scale(dpr,dpr);
  c.save();c.translate(w/2,4+bh/2);c.scale(...seenBelow(b));c.imageSmoothingEnabled=false;c.drawImage(brakeBitmap(b,grid),-bw/2,-bh/2,bw,bh);c.strokeStyle=ink;c.globalAlpha=0.6;c.strokeRect(-bw/2,-bh/2,bw,bh);c.restore();
  // through the place where most of it is left
  const{nx,ny,t:thick}=grid;let best=0,most=-1;for(let i=0;i<nx;i++){let n=0;for(let j=0;j<ny;j++)n+=thick[j*nx+i];if(n>most+1e-9){most=n;best=i;}}
  const x0=(w-b.l*sk)/2,y0=bh+18,side=j=>x0+(turn?ny-j:j)/ny*b.l*sk;c.beginPath();c.moveTo(side(0),y0);for(let j=0;j<ny;j++){const y=y0+thick[j*nx+best]*up;c.lineTo(side(j),y);c.lineTo(side(j+1),y);}c.lineTo(side(ny),y0);c.closePath();c.fillStyle=BRAKE_COLORS[b.sponge];c.fill();c.strokeStyle=ink;c.lineWidth=1;c.stroke();
  c.fillStyle=ink;c.font='11px sans-serif';c.textBaseline='middle';c.textAlign='right';c.fillText(t('brake.rear'),x0-6,y0+5);c.textAlign='left';c.fillText(t('brake.ahead'),x0+b.l*sk+6,y0+5);
}

/* ---------- the panel, drawn in both places ---------- */
const FIELD_LIMIT={cutDeg:'cutDeg',groWide:'wide',groGap:'gap',groDeep:'deep',preTo:'to',prePart:'part',preWide:'wide',preGap:'gap'};
export function brakePaneHTML(pre){
  const b=selBrake(),list=S.brakes.length?'<div class="gl-cuts brake-list">'+S.brakes.map(o=>'<button class="btn'+(o===b?' on':'')+'" data-brake="'+o.id+'" aria-pressed="'+(o===b)+'">'+brakeName(o)+'</button>').join('')+'</div>':'';
  if(!b)return list+'<p class="note must">'+t(S.brakes.length?'brake.how':'brake.none')+'</p>';
  const id=k=>pre+k,num=(k,label,value,step,more='')=>{const[lo,hi]=BRAKE_LIMITS[FIELD_LIMIT[k]||k];return'<div class="field"><label for="'+id(k)+'">'+label+more+'</label><input type="number" inputmode="decimal" id="'+id(k)+'" data-bk="'+k+'" value="'+shortNumber(value)+'" step="'+step+'" min="'+lo+'" max="'+hi+'"></div>';};
  const pick=(k,label,items,now)=>'<div class="field"><label for="'+id(k)+'">'+label+'</label><select id="'+id(k)+'" data-bk="'+k+'">'+items.map(([v,text])=>'<option value="'+v+'"'+(v===now?' selected':'')+'>'+escapeHTML(text)+'</option>').join('')+'</select></div>';
  const tag=own=>' <span class="origin '+(own?'changed':'estimate')+'">'+t(own?'coilSpec.changed':'coilSpec.estimate')+'</span>',btn=(act,text,cls='')=>'<button class="btn'+cls+'" data-bk-do="'+act+'">'+text+'</button>';
  const spot=brakeSpot(b),g=b.groove,p=b.press,thin=b.cut?seenAs(b,b.cut.thin):'front',tip=spot.tip,said=[];
  if(spot.clear===null)said.push('<p class="note must">'+t('brake.needCar')+'</p>');
  else{
    said.push('<p class="note must">'+t(spot.behind===null?spot.ahead>=0?'brake.aheadOf':'brake.between':spot.behind>=0?'brake.behind':'brake.between',{0:fmt(Math.abs(spot.behind??spot.ahead),0),1:fmt(spot.clear,1)})+'</p>');
    if(spot.clear<BRAKE_CLEAR-0.005)said.push('<p class="note bad" role="status">'+t(spot.clear<0?'brake.inGround':'brake.tooLow',{0:BRAKE_CLEAR})+'</p>');
    said.push('<p class="note must">'+(spot.reach.length?t('brake.reach',{0:listJoin(spot.reach.map(q=>partNamed(q.part)+t('punct.open')+fmt(q.deep,1)+' mm'+t('punct.close')))}):t('brake.reachNone'))+'</p>');
  }
  const G=g&&[stripes(b.w,g),stripes(b.l,g)],count=!g||g.kind==='slant'?'':g.kind==='grid'?G[0]+' × '+G[1]:String(G[g.kind==='along'?0:1]);
  return list+'<canvas class="brake-pic" role="img" aria-label="'+t('brake.picture')+'"></canvas>'+said.join('')
    +'<div class="grid2">'+pick('sponge',t('brake.sponge'),Object.keys(BRAKE_SPONGES).map(k=>[k,t('brake.sponge.'+k)]),b.sponge)+num('thick',t('brake.thick'),b.thick,0.5)+num('w',t('brake.w'),b.w,1)+num('l',t('brake.l'),b.l,1)+num('lift',t('brake.lift'),b.lift||0,0.5)+num('deg',t('brake.turned'),b.deg,1)+num('x','X (mm)',b.x,0.5)+num('y','Y (mm)',b.y,0.5)+'</div>'
    +'<h4>'+t('brake.cut')+'</h4><div class="grid2">'+num('cutDeg',t('brake.cutDeg'),b.cut?.deg||0,0.5)+pick('thin',t('brake.thin'),['front','back'].map(k=>[k,t('brake.'+k)]),thin)+'</div>'+(tip&&!(b.cut&&b.cut.deg===tip.deg&&thin===tip.thin)?btn('tip',t('brake.suggest',{0:shortNumber(tip.deg),1:t('brake.'+tip.thin)})):'')
    +'<h4>'+t('brake.groove')+'</h4>'+pick('groove',t('brake.pattern'),GROOVES.map(k=>[k,t('brake.groove.'+k)]),g?g.kind:'none')+(g?'<div class="grid3">'+num('groWide',t('brake.wide'),g.wide,0.5)+num('groGap',t('brake.gap'),g.gap,0.5)+num('groDeep',t('brake.deep'),g.deep,0.1)+'</div>'+(count?'<p class="note">'+t('brake.count',{0:count})+'</p>':''):'')
    +'<h4>'+t('brake.press')+'</h4>'+pick('press',t('brake.pattern'),PRESSES.map(k=>[k,t('brake.press.'+k)]),p?seenAs(b,p.kind):'none')+(p?'<div class="grid3">'+num('preTo',t('brake.to'),p.to,0.1)+(['front','back','sides','middle'].includes(p.kind)?num('prePart',t('brake.part'),p.part,5):'')+(['along','across'].includes(p.kind)?num('preWide',t('brake.stripe'),p.wide,0.5)+num('preGap',t('brake.gap'),p.gap,0.5):'')+'</div>'+(p.to>=b.thick?'<p class="note bad">'+t('brake.noPress')+'</p>':''):'')
    +foldHTML('brakeValues',t('brake.values'),'<div class="grid2">'+num('grip',t('corner.grip'),brakeGrip(b),'any',tag(b.grip!==undefined))+num('firm',t('brake.firm'),brakeFirm(b),'any',tag(b.firm!==undefined))+num('gain',t('brake.gain'),brakeGain(b),'any',tag(b.gain!==undefined))+'</div><p class="note">'+t('brake.valuesNote')+'</p>')
    +'<div class="grid2">'+btn('copy',t('canvas.040'))+btn('del',t('brake.delete'),' danger')+'</div>';
}
const pictures=new ResizeObserver(all=>all.forEach(({target:cv})=>{const b=selBrake();if(b&&cv.clientWidth&&Math.round(cv.clientWidth*(devicePixelRatio||1))!==cv.width)drawBrakePicture(cv,b);}));
// Draws the pane again and leaves the keyboard where it was.
export function drawBrakePane(box,on){
  const held=box.contains(document.activeElement)?document.activeElement.id:'';box.innerHTML=on?brakePaneHTML(box.id+'-'):'';if(!on)return;
  const pic=box.querySelector('.brake-pic'),b=selBrake();pictures.disconnect();if(pic){drawBrakePicture(pic,b);pictures.observe(pic);} // a pane that is hidden has no width yet
  box.querySelectorAll('[data-fold]').forEach(el=>{el.ontoggle=()=>{S.openFolds[el.dataset.fold]=el.open;};});
  if(held&&document.getElementById(held))document.getElementById(held).focus({preventScroll:true});
}
const in3Dnow=()=>$('#glOverlay').classList.contains('open');
export function renderBrakes2D(){drawBrakePane($('#brakeBody'),S.tool==='brake'&&!in3Dnow());$('#brakeCorner').hidden=!S.brakes.length;}
// change(b) is one step of undo; a value that cannot be left out of the design is dropped by cleanBrake().
function changeBrake(change){const b=selBrake();if(!b)return;pushHistory();change(b);const clean=cleanBrake(b);if(clean)S.brakes[S.brakes.indexOf(b)]=clean;refresh();}
function setBrakeField(el){
  const k=el.dataset.bk,b=selBrake();if(!b)return;
  if(k==='sponge'){changeBrake(o=>{o.sponge=el.value;delete o.grip;});return;}
  if(k==='thin'){changeBrake(o=>{if(o.cut)o.cut.thin=seenAs(o,el.value);else o.cut={deg:brakeSpot(o).tip?.deg||8,thin:seenAs(o,el.value)};});return;}
  if(k==='groove'){changeBrake(o=>{delete o.gain;if(el.value==='none')delete o.groove;else o.groove={...GROOVE_FIRST,...o.groove,kind:el.value};});return;}
  if(k==='press'){changeBrake(o=>{if(el.value==='none')delete o.press;else o.press={...PRESS_FIRST,to:Math.max(BRAKE_LIMITS.to[0],Math.round(o.thick*5)/10),...o.press,kind:seenAs(o,el.value)};});return;}
  const own=['grip','firm','gain'].includes(k);if(own&&el.value.trim()===''){changeBrake(o=>{delete o[k];});return;}
  const v=parseFloat(el.value),[lo,hi]=BRAKE_LIMITS[FIELD_LIMIT[k]||k];if(!(v>=lo&&v<=hi)){toast(t('coilSpec.range',{0:el.closest('.field').querySelector('label').firstChild.textContent.trim(),1:lo,2:hi}));refresh();return;}
  changeBrake(o=>{
    if(k==='cutDeg'){if(v)o.cut={thin:brakeSpot(o).tip?seenAs(o,brakeSpot(o).tip.thin):'back',...o.cut,deg:v};else delete o.cut;}
    else if(k.startsWith('gro'))o.groove[k.slice(3).toLowerCase()]=v;else if(k.startsWith('pre'))o.press[k.slice(3).toLowerCase()]=v;else o[k]=v;
  });
}
export function bindBrakePane(box){
  box.addEventListener('change',e=>{const el=e.target.closest('[data-bk]');if(el)setBrakeField(el);});
  box.addEventListener('click',e=>{
    const q=e.target.closest('button');if(!q)return;if(q.dataset.brake){selectBrake(Number(q.dataset.brake));refresh();return;}
    ({copy:duplicateBrake,del:deleteBrake,tip:()=>changeBrake(o=>{const{tip}=brakeSpot(o);if(tip)o.cut={deg:tip.deg,thin:seenAs(o,tip.thin)};})})[q.dataset.bkDo]?.();
  });
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initBrakes(){
  bindBrakePane($('#brakeBody'));bindBrakePane($('#glBrakeBody'));
  document.addEventListener('keydown',e=>{
    if(e.key!=='Delete'&&e.key!=='Backspace'||S.modalOpen||S.drag||isTypingTarget(e.target)||S.tool!=='brake'||in3Dnow()||!selBrake())return;e.preventDefault();deleteBrake();
  });
}

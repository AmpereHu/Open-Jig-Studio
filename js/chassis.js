// Open Jig Studio — chassis reference layer.
// A chassis outline and its hole positions, imported from a JSON file and drawn around the plates
// to check fit. Plates and the ruler snap to its holes. It is a viewing aid, not part of the design:
// it is kept in this browser only and never enters project files, undo, DXF or STL. The app ships
// no chassis data, because the licence of such files is up to whoever made them.
import { CV } from './app.js';
import { W2S, ctx, draw, refresh } from './canvas2d.js';
import { $, S, escapeHTML, fmt, toast } from './state.js';
import { t } from './i18n.js';

const CHASSIS_STORE='open-jig-studio-chassis';

/* ---------- file format ----------
   {id, units:'mm', outline:[[x,y]…], holes:[[x,y]…], holeRadius:number|null,
    slots:[{a:[x,y],b:[x,y]}…], slotDrawnRadius:number|null, wheelbase, tires:[{x,y,w,h}…],
    source:{url,license,accuracy}}
   Origin at the chassis centre, x to the right, front towards +y. Only units, outline and holes
   are required; other keys are ignored. Users read the format in the dialog of
   js/chassis-format.js: a new or changed field needs a row there too. */
// [min, max] or a maximum; lengths in mm, texts in characters. xy: largest |x| or |y|.
export const CHASSIS_LIMITS={xy:300,outline:[3,3000],holes:500,slots:200,tires:12,
  radius:[0.1,20],wheelbase:[1,300],tireSize:[0.1,200],id:40,sourceText:300};

// Tells a chassis file from a project file or a legacy design, which hold plate instances.
export function isChassisData(data){
  return !!data&&typeof data==='object'&&!data.format&&!data.instances&&Array.isArray(data.outline)&&Array.isArray(data.holes);
}
// Returns a clean copy in the same format, so a stored chassis goes through the same check.
export function sanitizeChassis(data){
  if(!isChassisData(data)||data.units!=='mm')throw new Error('not a chassis file');
  const L=CHASSIS_LIMITS;
  const num=(v,[min,max])=>{
    if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw new Error('bad number');
    return v;
  };
  const optional=(v,range)=>v===undefined||v===null?null:num(v,range);
  const coord=v=>num(v,[-L.xy,L.xy]);
  const point=p=>{
    if(!Array.isArray(p)||p.length<2)throw new Error('bad point');
    return[coord(p[0]),coord(p[1])];
  };
  const list=(raw,[min,max],fn)=>{
    if(!Array.isArray(raw)||raw.length<min||raw.length>max)throw new Error('bad list');
    return raw.map(fn);
  };
  const text=(v,max)=>typeof v==='string'?v.slice(0,max):'';
  const src=data.source&&typeof data.source==='object'?data.source:{};
  return{
    id:text(data.id,L.id),units:'mm',
    outline:list(data.outline,L.outline,point),
    holes:list(data.holes,[0,L.holes],point),
    holeRadius:optional(data.holeRadius,L.radius),
    slots:list(data.slots??[],[0,L.slots],s=>({a:point(s&&s.a),b:point(s&&s.b)})),
    slotDrawnRadius:optional(data.slotDrawnRadius,L.radius),
    wheelbase:optional(data.wheelbase,L.wheelbase),
    tires:list(data.tires??[],[0,L.tires],w=>{
      if(!w||typeof w!=='object')throw new Error('bad tire');
      return{x:coord(w.x),y:coord(w.y),w:num(w.w,L.tireSize),h:num(w.h,L.tireSize)};
    }),
    source:{url:text(src.url,L.sourceText),license:text(src.license,L.sourceText),accuracy:text(src.accuracy,L.sourceText)}
  };
}

/* ---------- snapping ---------- */
export function chassisShown(){return !!S.chassis&&S.chassisOn;}
// Points a plate hole can line up with: hole centres and both ends of each slot (world mm).
export function chassisAnchors(){
  if(!chassisShown())return[];
  return[...S.chassis.holes,...S.chassis.slots.flatMap(s=>[s.a,s.b])];
}
export function nearestChassisAnchor(worldPt,maxPx){
  const tp=W2S(worldPt);let best=null;
  for(const pt of chassisAnchors()){
    const sp=W2S(pt),d=Math.hypot(sp[0]-tp[0],sp[1]-tp[1]);
    if(d<=maxPx&&(!best||d<best.d))best={pt:pt.slice(),d};
  }
  return best;
}

/* ---------- drawing ---------- */
function chassisOutlinePath(){
  const path=new Path2D();
  S.chassis.outline.forEach((p,i)=>{const c=W2S(p);if(i)path.lineTo(c[0],c[1]);else path.moveTo(c[0],c[1]);});
  path.closePath();return path;
}
// Below the plates: tinted body and tyres.
export function drawChassisBase(){
  if(!chassisShown())return;
  ctx.save();
  ctx.fillStyle=ctx.strokeStyle=CV.chassis;ctx.lineWidth=1;
  const fillStroke=(path,fill,stroke)=>{ctx.globalAlpha=fill;ctx.fill(path);ctx.globalAlpha=stroke;ctx.stroke(path);};
  fillStroke(chassisOutlinePath(),0.12,0.5);
  for(const w of S.chassis.tires){
    const c=W2S([w.x-w.w/2,w.y+w.h/2]),path=new Path2D();
    path.roundRect(c[0],c[1],w.w*S.view.scale,w.h*S.view.scale,1.5*S.view.scale);
    fillStroke(path,0.18,0.6);
  }
  ctx.restore();
}
// Above the plates, which are opaque: outline, slots and hole marks stay readable through them.
export function drawChassisMarks(){
  if(!chassisShown())return;
  const ch=S.chassis,scale=S.view.scale;
  ctx.save();
  ctx.strokeStyle=CV.chassis;ctx.lineCap='round';
  ctx.globalAlpha=0.75;ctx.lineWidth=1.2;ctx.setLineDash([6,4]);ctx.stroke(chassisOutlinePath());ctx.setLineDash([]);
  ctx.globalAlpha=1;ctx.lineWidth=1.5;
  for(const s of ch.slots){
    const a=W2S(s.a),b=W2S(s.b);
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    if(ch.slotDrawnRadius===null)continue;
    const r=ch.slotDrawnRadius*scale,dir=Math.atan2(b[1]-a[1],b[0]-a[0]);
    ctx.beginPath();ctx.arc(a[0],a[1],r,dir+Math.PI/2,dir-Math.PI/2);ctx.arc(b[0],b[1],r,dir-Math.PI/2,dir+Math.PI/2);
    ctx.closePath();ctx.stroke();
  }
  // without a known radius a hole is only a cross, so the mark is not read as a size
  for(const h of ch.holes){
    const c=W2S(h),arm=5;
    ctx.beginPath();
    ctx.moveTo(c[0]-arm,c[1]);ctx.lineTo(c[0]+arm,c[1]);ctx.moveTo(c[0],c[1]-arm);ctx.lineTo(c[0],c[1]+arm);
    ctx.stroke();
    if(ch.holeRadius!==null){ctx.beginPath();ctx.arc(c[0],c[1],ch.holeRadius*scale,0,Math.PI*2);ctx.stroke();}
  }
  ctx.restore();
}

/* ---------- import, storage, panel ---------- */
// Keeps the chassis for the next visit; false when the browser does not allow it.
function storeChassis(){
  try{
    if(S.chassis)localStorage.setItem(CHASSIS_STORE,JSON.stringify({on:S.chassisOn,data:S.chassis}));
    else localStorage.removeItem(CHASSIS_STORE);
    return true;
  }catch(e){return false;}
}
function chassisName(){return S.chassis.id||t('chassis.018');}
export function importChassis(data){
  let clean;
  try{clean=sanitizeChassis(data);}catch(e){toast(t('chassis.015'));return;}
  S.chassis=clean;S.chassisOn=true;
  const stored=storeChassis();
  refresh();
  toast(t('chassis.014',{0:chassisName()})+(stored?'':t('chassis.016')));
}
function openChassisFile(file){
  file.text().then(txt=>{
    let data=null;
    try{data=JSON.parse(txt);}catch(e){/* reported by importChassis */}
    importChassis(data);
  });
}
export function renderChassisUI(){
  const ch=S.chassis,body=$('#chassisBody');
  $('#chassisImport').textContent=t(ch?'chassis.019':'chassis.002');
  if(!ch){body.innerHTML='<p class="note">'+t('chassis.003')+'</p>';return;}
  const src=ch.source,row=(key,html)=>html?'<br>'+t(key)+t('punct.colon')+html:'';
  const link=/^https?:\/\//i.test(src.url)
    ?'<a href="'+escapeHTML(src.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHTML(src.url)+'</a>':escapeHTML(src.url);
  const facts=[ch.wheelbase===null?'':t('chassis.007',{0:fmt(ch.wheelbase,1)}),t('chassis.008',{0:ch.holes.length}),t('chassis.009',{0:ch.slots.length})];
  body.innerHTML='<p class="note"><b>'+escapeHTML(chassisName())+'</b> ・ '+facts.filter(Boolean).join(' ・ ')
    +(ch.holeRadius===null?'<br>'+t('chassis.010'):'')
    +row('chassis.011',link)+row('chassis.012',escapeHTML(src.license))+row('chassis.013',escapeHTML(src.accuracy))+'</p>'
    +'<div class="grid2"><button class="btn'+(S.chassisOn?' on':'')+'" id="chassisToggle" aria-pressed="'+S.chassisOn+'">'+t('chassis.004')+'</button>'
    +'<button class="btn danger" id="chassisRemove">'+t('chassis.006')+'</button></div>';
  $('#chassisToggle').onclick=()=>{S.chassisOn=!S.chassisOn;storeChassis();renderChassisUI();draw();$('#chassisToggle').focus();};
  $('#chassisRemove').onclick=()=>{S.chassis=null;storeChassis();refresh();toast(t('chassis.017'));$('#chassisImport').focus();};
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initChassis(){
  $('#chassisImport').onclick=()=>$('#chassisFile').click();
  $('#chassisFile').addEventListener('change',e=>{
    const f=e.target.files[0];
    if(f)openChassisFile(f);
    e.target.value='';
  });
  try{
    const saved=JSON.parse(localStorage.getItem(CHASSIS_STORE));
    if(saved){S.chassis=sanitizeChassis(saved.data);S.chassisOn=saved.on!==false;}
  }catch(e){/* unreadable or no storage: start without a chassis */}
}

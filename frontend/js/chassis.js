// Open Jig Studio — chassis reference layer.
// A chassis outline and its hole positions, imported from a STEP model or loaded as a built-in
// chassis (chassis-pack.js), and drawn around the plates to check fit. Plates and the ruler snap
// to its holes. It is a viewing aid, not part of the design: it is kept in this browser only and never
// enters project files, undo or STL. The repo holds no chassis data; built-in chassis are served apart from it.
import { CV } from './app.js';
import { W2S, ctx, draw, refresh } from './canvas2d.js';
import { CHASSIS_LIMITS, sanitizeChassis } from './chassis-data.js';
import { isStepText, readStepChassis } from './chassis-step.js';
import { CUT_MAX, CUT_TILT, cutChassis, turnCutOver } from './chassis-cut.js';
import { LEAN_MAX, cleanSeats, splitsOf, trimsOf, turnSeatsOver } from './chassis-saw.js';
import { RELIEF, chassisRelief } from './chassis-relief.js';
import { modelFromStore, modelOf, modelToStore, turnModelOver } from './chassis-mesh.js';
import { loadPack, loadPackIndex } from './chassis-pack.js';
import { setUploadAgreed, stepIdentity, storedCad, uploadAgreed } from './cad-client.js';
import { TIRE_SIZES, TIRE_WIDE, axlePair, axleTreads, tireFacing, tirePlaces, tireSettings, tireTreads, tireValue, turnAxlesOver } from './chassis-tires.js';
import { showTab } from './layout.js';
import { pageDone } from './pages.js';
import { openChassisCuts } from './move3d.js';
import { $, COMPACT, D2R, S, escapeHTML, fmt, foldHTML, normDeg, toast } from './state.js';
import { currentLocale, t } from './i18n.js';

const CHASSIS_STORE='open-jig-studio-chassis';
const CHASSIS_MODEL_MAX=2e6; // characters; a larger 3D model is not stored, to leave room for the draft
export const CHASSIS_REACH=300; // mm; how far the chassis can be moved from the origin

/* ---------- snapping ---------- */
export function chassisShown(){return !!S.chassis&&S.chassisOn;}
// Whether the chassis has a 3D model, even one its cuts left empty.
export function chassisHasModel(){return !!S.chassisPart&&S.chassisPart.parts.length>0;}
// Points a plate hole can line up with: hole centres and both ends of each slot (world mm).
export function chassisAnchors(){
  if(!chassisShown())return[];
  return[...S.chassis.holes,...S.chassis.slots.flatMap(s=>[s.a,s.b])];
}
// The round chassis hole within maxPx screen pixels of a world point, for a drill item: {pt, d} or null.
export function chassisHoleSnap(worldPt,maxPx){
  return chassisShown()?nearestChassisAnchor(worldPt,maxPx,S.chassis.holes):null;
}
/* Where a point of a guide line snaps to on the chassis (world mm), or null: a chassis hole within
   maxPx, else a corner of its outline, else the nearest point of a side of it. */
export function chassisSnap(worldPt,maxPx){
  if(!chassisShown())return null;
  const hole=nearestChassisAnchor(worldPt,maxPx);if(hole)return hole.pt;
  const tp=W2S(worldPt),rings=[S.chassis.outline||[],...(S.chassis.rest||[])].filter(r=>r.length>=2);
  let best=null;
  rings.forEach(r=>r.forEach(p=>{const q=W2S(p),d=Math.hypot(q[0]-tp[0],q[1]-tp[1]);if(d<=maxPx&&(!best||d<best.d))best={pt:p.slice(),d};}));
  if(best)return best.pt;
  rings.forEach(r=>r.forEach((a,i)=>{
    const b=r[(i+1)%r.length],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy;if(!L2)return;
    const k=Math.max(0,Math.min(1,((worldPt[0]-a[0])*dx+(worldPt[1]-a[1])*dy)/L2)),p=[a[0]+dx*k,a[1]+dy*k];
    const q=W2S(p),d=Math.hypot(q[0]-tp[0],q[1]-tp[1]);
    if(d<=maxPx&&(!best||d<best.d))best={pt:p,d};
  }));
  return best&&best.pt;
}
export function nearestChassisAnchor(worldPt,maxPx,pts=chassisAnchors()){
  const tp=W2S(worldPt);let best=null;
  for(const pt of pts){
    const sp=W2S(pt),d=Math.hypot(sp[0]-tp[0],sp[1]-tp[1]);
    if(d<=maxPx&&(!best||d<best.d))best={pt:pt.slice(),d};
  }
  return best;
}

/* ---------- drawing ---------- */
function chassisOutlinePath(){
  const path=new Path2D();
  for(const pts of[S.chassis.outline,...S.chassis.rest||[]]){
    pts.forEach((p,i)=>{const c=W2S(p);if(i)path.lineTo(c[0],c[1]);else path.moveTo(c[0],c[1]);});
    path.closePath();
  }
  return path;
}
/* ---------- detail: the chassis seen from above (chassis-relief.js) ----------
   Worked out once per model while the page is idle: loading, cutting and turning the chassis over give a
   new S.chassisPart, moving it does not. The paths are in chassis mm; drawing places them. */
function reliefPaths({bands,lines}){
  const trace=(path,pts)=>pts.forEach(([x,y],i)=>{if(i)path.lineTo(x,y);else path.moveTo(x,y);});
  const ringsPath=rings=>{const path=new Path2D();for(const r of rings){trace(path,r);path.closePath();}return path;};
  const stroke=new Path2D();
  for(const l of lines)trace(stroke,l);
  return{bands:bands.map(ringsPath),lines:stroke};
}
// The paths of the chassis shown, or null: detail off, no 3D model, or not worked out yet.
function reliefNow(){
  const part=S.chassisPart;
  if(!S.chassisDetail||!part||!part.parts.length)return null;
  if(S.reliefCache&&S.reliefCache.part===part)return S.reliefCache.paths;
  S.reliefCache={part,paths:null};
  const later=window.requestIdleCallback?fn=>requestIdleCallback(fn,{timeout:500}):fn=>setTimeout(fn,0);
  later(()=>{
    if(!S.reliefCache||S.reliefCache.part!==part)return; // the chassis changed meanwhile
    let relief=null;
    try{relief=chassisRelief(part);}catch(err){console.warn('chassis relief failed',err);} // the tinted outline stays; not tried again for this part
    S.reliefCache.paths=relief&&reliefPaths(relief);
    if(S.reliefCache.paths)draw();
  });
  return null;
}
// Below the plates: the height bands and lines (or the tinted outline) and the tyres.
export function drawChassisBase(){
  if(!chassisShown())return;
  ctx.save();
  ctx.fillStyle=ctx.strokeStyle=CV.chassis;ctx.lineWidth=1;
  const fillStroke=(path,fill,stroke)=>{ctx.globalAlpha=fill;ctx.fill(path);ctx.globalAlpha=stroke;ctx.stroke(path);};
  const relief=reliefNow();
  if(relief){
    // chassis mm to screen px in one matrix: the paths are built once and the lines keep their width
    const{c,s,x,y}=chassisPlace(),k=S.view.scale,m=new DOMMatrix([k*c,-k*s,-k*s,-k*c,S.view.ox+k*x,S.view.oy-k*y]);
    const placed=path=>{const out=new Path2D();out.addPath(path,m);return out;};
    relief.bands.forEach((path,i)=>{ctx.globalAlpha=RELIEF.tint[i]??RELIEF.tint.at(-1);ctx.fill(placed(path),'evenodd');});
    ctx.globalAlpha=0.55;ctx.lineWidth=0.75;ctx.stroke(placed(relief.lines));ctx.lineWidth=1;
  }else fillStroke(chassisOutlinePath(),0.12,0.5);
  for(const w of S.chassis.tires){
    const c=W2S([w.x,w.y]),k=S.view.scale,tire=new Path2D(),path=new Path2D();
    tire.roundRect(-w.w*k/2,-w.h*k/2,w.w*k,w.h*k,1.5*k);
    path.addPath(tire,new DOMMatrix().translate(c[0],c[1]).rotate(-S.chassisPos.rot));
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
// Keeps the chassis for the next visit. Returns what the user has to know: the key of a message when
// the browser does not allow it, or has no room for the 3D model, else ''. A built-in chassis is kept
// as its id and the settings: it is loaded again on the next visit, never stored.
export function storeChassis(){
  const keep=(more,large)=>{
    const text=JSON.stringify({on:S.chassisOn,pos:S.chassisPos,cuts:S.chassisCuts,seats:S.chassisSeats,hidden:[...S.chassisHidden],tires:S.chassisTires,detail:S.chassisDetail,...more});
    if(large&&text.length>CHASSIS_MODEL_MAX)return false;
    try{localStorage.setItem(CHASSIS_STORE,text);return true;}catch(e){return false;}
  };
  if(!S.chassis){try{localStorage.removeItem(CHASSIS_STORE);}catch(e){/* nothing was stored */}return'';}
  const base=S.chassisBase,{pack,axles}=base,model=base.parts.length>0;
  if(pack)return keep({pack:{id:pack.id,version:pack.version,over:!!pack.over}})?'':'chassis.016';
  if(model&&keep({data:base.data,axles,cad:base.cad,model:modelToStore(base)},true))return'';
  return keep({data:base.data,axles})?model?'chassis.027':'':'chassis.016';
}
// Reads what storeChassis() wrote; anything out of range falls back to the chassis as imported.
function restoreChassis(saved){
  if(saved.pack&&typeof saved.pack==='object'&&typeof saved.pack.id==='string'){openPack(saved.pack.id,saved);return;}
  const data=sanitizeChassis(saved.data),model=saved.model?modelFromStore(saved.model):null;
  S.chassisBase={data,...(model||modelOf(null)),axles:storedAxles(saved.axles),pack:null,cad:model?storedCad(saved.cad):undefined};
  restoreSettings(saved);
}
// The axles kept with an imported STEP model; none from a version that did not keep them.
function storedAxles(list){
  const ok=a=>a&&typeof a==='object'&&a.part==='model'&&[a.y,a.z].every(v=>Number.isFinite(v)&&Math.abs(v)<=CHASSIS_LIMITS.xy);
  return Array.isArray(list)&&list.length===2&&list.every(ok)?list.map(({y,z,part})=>({y,z,part})):[];
}
// The place, cuts, hidden parts and tyres of the last visit, put on S.chassisBase.
function restoreSettings(saved){
  const within=(v,max)=>Number.isFinite(v)&&Math.abs(v)<=max,{parts}=S.chassisBase;
  const pos=saved.pos&&typeof saved.pos==='object'?saved.pos:{},reach=v=>within(v,CHASSIS_REACH)?v:0;
  S.chassisOn=saved.on!==false;
  S.chassisPos={x:reach(pos.x),y:reach(pos.y),z:reach(pos.z),rot:Number.isFinite(pos.rot)?normDeg(pos.rot):0};
  S.chassisCuts=(parts.length&&Array.isArray(saved.cuts)?saved.cuts:[]).filter(c=>c&&['x','y','z'].includes(c.dir)&&within(c.tilt,CUT_TILT)
    &&within(c.at,CHASSIS_REACH)&&[1,-1,0].includes(c.keep)).slice(0,CUT_MAX).map(({dir,tilt,at,keep,lean,part})=>({dir,tilt,at,keep,...!keep&&dir!=='z'&&lean&&within(lean,LEAN_MAX)?{lean}:{},...!keep&&parts.some(p=>p.id===part)?{part}:{}}));
  S.chassisSeats=cleanSeats(saved.seats,parts,splitsOf(S.chassisCuts));
  S.chassisHidden=new Set((Array.isArray(saved.hidden)?saved.hidden:[]).filter(id=>parts.some(p=>p.id===id)));
  if(S.chassisHidden.size>=parts.length)S.chassisHidden.clear(); // one part at least stays in view
  S.chassisTires=tireSettings(saved.tires,axleTreads(S.chassisBase.axles));
  S.chassisDetail=saved.detail!==false; // older stores: on
  cutChassisBase();
}

/* ---------- cuts and place ----------
   The import is kept as it is. Its cuts are worked out again when one of them changes, which takes a
   moment for a large model; moving the chassis only needs placeChassis(). */
// The cuts that take a side away. The others saw it apart, which changes neither the plan view nor what a jig has to clear.
export function chassisTrims(){return trimsOf(S.chassisCuts);}
export function cutChassisBase(){
  const trims=chassisTrims();S.chassisPart=trims.length?cutChassis(S.chassisBase,trims):S.chassisBase;
  placeChassis();
}
// How the chassis lies on the board: cos and sin of its turn (whole at quarter turns) and its place (mm).
function chassisPlace(){
  const{x,y,rot}=S.chassisPos,exact=v=>rot%90?v:Math.round(v);
  return{c:exact(Math.cos(rot*D2R)),s:exact(Math.sin(rot*D2R)),x,y};
}
// A point of the chassis (mm) where its place puts it on the board.
export function chassisToWorld([px,py]){
  const{c,s,x,y}=chassisPlace();
  return[c*px-s*py+x,s*px+c*py+y];
}
// The other way: a point of the board in chassis coordinates (mm).
export function worldToChassis([wx,wy]){
  const{c,s,x,y}=chassisPlace(),dx=wx-x,dy=wy-y;
  return[c*dx+s*dy,c*dy-s*dx];
}
// Tyres come from the axles and the tyre settings, and are not cut; a chassis without axles has none.
export function placeChassis(){
  const{data,axles}=S.chassisPart,{rot}=S.chassisPos,at=chassisToWorld;
  const tires=tirePlaces(axles,S.chassisTires,tireFacing(S.chassisBase.pack,rot)).map(w=>({x:w.x,y:w.y,w:w.w,h:w.d}));
  S.chassis={...data,outline:data.outline.map(at),rest:(data.rest||[]).map(pts=>pts.map(at)),holes:data.holes.map(at),
    slots:data.slots.map(q=>({a:at(q.a),b:at(q.b)})),tires:tires.map(w=>{const[tx,ty]=at([w.x,w.y]);return{...w,x:tx,y:ty};})};
}
// The chassis turned over as seen on the board, left to right, for a file that shows the underside.
// A built-in chassis remembers it (pack.over), since only its settings are stored.
function turnedOver(base){
  const{data,pack}=base,over=([x,y])=>[-x,y];
  return{...turnModelOver(base),axles:turnAxlesOver(base.axles,base.depth),pack:pack&&{...pack,over:!pack.over},cad:base.cad&&{...base.cad,over:!base.cad.over},data:{...data,outline:data.outline.map(over),holes:data.holes.map(over),
    slots:data.slots.map(q=>({a:over(q.a),b:over(q.b)}))}};
}
/* The STEP file imported last, for the CAD backend: {sha256, bytes}, in memory only. S.chassisBase.cad says which
   file a chassis is, {sha256, frame: frameMatrix(), over: turned over since}, and is kept with it. */
let stepSource=null;
export function chassisStepBytes(){const{cad}=S.chassisBase||{};return cad&&stepSource&&stepSource.sha256===cad.sha256?stepSource.bytes:null;}
async function keepStepSource(txt,frame){
  stepSource=null;S.chassisBase.cad={sha256:null,frame,over:false};
  const file=await stepIdentity(txt).catch(()=>null),now=S.chassisBase&&S.chassisBase.cad;
  if(!file||!now||now.frame!==frame)return; // another chassis by now
  stepSource=file;now.sha256=file.sha256;storeChassis();
}
function turnChassisOver(){
  const base=S.chassisBase;
  S.chassisBase=turnedOver(base);
  if(!base.pack)S.chassisDrills.forEach(d=>{if(d.chassis===chassisKey())d.x=-d.x;}); // a built-in chassis remembers that it was turned (drillSpots())
  S.chassisSeats=turnSeatsOver(S.chassisSeats,splitsOf(S.chassisCuts));S.chassisCuts=S.chassisCuts.map(cut=>turnCutOver(cut,base.depth));
  S.chassisPos={...S.chassisPos,rot:normDeg(-S.chassisPos.rot)};
  cutChassisBase();
}

/* ---------- built-in chassis (chassis-pack.js) ---------- */
// A text of a pack in the language of the page.
export function packText(texts){return texts&&(texts[currentLocale()]||texts['zh-TW']||texts.en||Object.values(texts)[0])||'';}
export function chassisName(){
  const pack=S.chassisBase&&S.chassisBase.pack;
  return pack?packText(pack.name)||pack.id:S.chassis.id||t('chassis.018');
}
// What new screw holes are kept under: the same in every language.
export function chassisKey(){return S.chassisBase&&S.chassisBase.pack?S.chassisBase.pack.id:String((S.chassis&&S.chassis.id)||'').slice(0,60);}
// Loads a built-in chassis. saved: what storeChassis() kept on the last visit, put back once it is
// loaded; without it the chassis starts in place, uncut. When the pack cannot be had, a chassis already
// shown stays, and so do the stored settings, for the next visit.
async function openPack(id,saved=null){
  S.chassisLoading=id;
  if(!saved){renderChassisUI();toast(t('chassis.031'),60000);}
  const was={base:S.chassisBase,part:S.chassisPart,chassis:S.chassis,cuts:S.chassisCuts,seats:S.chassisSeats,pos:S.chassisPos,on:S.chassisOn,hidden:S.chassisHidden,tires:S.chassisTires};
  const fail=e=>{
    if(S.chassisLoading!==id)return; // something else was opened meanwhile
    S.chassisLoading=null;
    const error=e&&e.key?e:{key:'chassisError.packBroken'};
    if(saved){S.chassisError=error;renderChassisUI();toast(chassisErrorText(),6000);}
    else showChassisError(error);
  };
  let base;
  try{
    const entry=(await loadPackIndex()).find(e=>e.id===id);
    if(!entry)throw{key:'chassisError.packMissing'};
    base=await loadPack(entry);
    if(!base.pack||base.pack.id!==id)throw{key:'chassisError.packBroken'};
  }catch(e){fail(e);return;}
  if(S.chassisLoading!==id)return;
  try{
    S.chassisLoading=null;S.chassisError=null;
    if(saved){
      S.chassisBase=saved.pack.over?turnedOver(base):base;restoreSettings(saved);refresh();
      if(saved.pack.version!==base.pack.version){
        storeChassis(); // so the next visit is quiet
        toast(t('chassis.049',{0:base.pack.version}),6000); // its cuts were set on the old one
      }
      return;
    }
    S.chassisBase=base;S.chassisCuts=[];S.chassisSeats=[];S.chassisPos={x:0,y:0,z:0,rot:0};S.chassisOn=true;S.chassisHidden=new Set();
    S.chassisTires=tireTreads(S.chassisTires,axleTreads(base.axles)); // its own treads, the tyres kept
    cutChassisBase();
    const warning=storeChassis();
    showTab('#tabChassis');refresh();pageDone('chassis');
    toast(t('chassis.036',{0:chassisName()})+(warning?t(warning):''));
  }catch(e){
    console.warn('chassis pack',e);
    S.chassisBase=was.base;S.chassisPart=was.part;S.chassis=was.chassis;S.chassisCuts=was.cuts;S.chassisSeats=was.seats;S.chassisPos=was.pos;S.chassisOn=was.on;S.chassisHidden=was.hidden;S.chassisTires=was.tires;
    S.chassisLoading=id;fail({key:'chassisError.packBroken'});
  }
}
// The menu of the built-in chassis, above the import button; none where the app has no packs. Built
// again only when the list or the language changes, so a menu in use keeps its focus.
function renderPackMenu(){
  const box=$('#chassisPacks'),packs=S.chassisPacks;
  const html=packs.length?'<div class="field"><label for="chassisPack">'+t('chassis.032')+'</label><select id="chassisPack">'
    +'<option value="">'+t('chassis.033')+'</option>'
    +packs.map(e=>'<option value="'+escapeHTML(e.id)+'">'+escapeHTML(packText(e.name)||e.id)+'</option>').join('')
    +'</select></div>':'';
  box.hidden=!html;
  if(box.dataset.html!==html){
    box.dataset.html=html;box.innerHTML=html;
    if(html)$('#chassisPack').onchange=e=>{if(e.target.value)openPack(e.target.value);};
  }
  if(html)$('#chassisPack').value=S.chassisLoading||(S.chassisBase&&S.chassisBase.pack?S.chassisBase.pack.id:'');
}

/* ---------- parts ----------
   Check boxes that show and hide the parts of a 3D model of more than one part, in the chassis panel
   and in the 3D view. Only the 3D view changes; the last part shown cannot be hidden. */
export function chassisPartsHTML(){
  const parts=S.chassisBase?S.chassisBase.parts:[];if(parts.length<2)return'';
  const shown=parts.filter(p=>!S.chassisHidden.has(p.id)).length;
  return'<fieldset class="chassis-parts"><legend>'+t('chassis.037')+'</legend>'+parts.map(p=>{
    const on=!S.chassisHidden.has(p.id);
    return'<label class="check-row"><input type="checkbox" data-chassis-part="'+escapeHTML(p.id)+'"'+(on?' checked':'')+(on&&shown===1?' disabled':'')+'> <span>'
      +escapeHTML(packText(p.name)||p.id)+'</span></label>';
  }).join('')+'</fieldset>';
}
export function bindChassisParts(root){
  root.querySelectorAll('[data-chassis-part]').forEach(box=>{box.onchange=()=>{
    const id=box.dataset.chassisPart;
    if(box.checked)S.chassisHidden.delete(id);else S.chassisHidden.add(id);
    storeChassis();refresh();
    const again=root.querySelector('[data-chassis-part="'+CSS.escape(id)+'"]');if(again)again.focus();
  };});
}

/* ---------- tyres ----------
   Settings of the tyres of a chassis with axles (chassis-tires.js), in the chassis panel and in the 3D
   view. A field outside the rules is kept within them. Each end has its own tread (a built-in chassis
   may give different ones); with same, the tyres themselves are set once. */
export function chassisTiresHTML(){
  if(!S.chassisBase||!S.chassisBase.axles.length)return'';
  const s=S.chassisTires,[dLo,dHi]=TIRE_SIZES.d,[wLo,wHi]=TIRE_SIZES.w,treads=axleTreads(S.chassisBase.axles);
  const field=([key,end,k])=>'<label class="field"><span>'+t(key)+'</span><input type="number" min="'+TIRE_SIZES[k][0]+'" max="'+TIRE_SIZES[k][1]
    +'" step="0.1" data-tire="'+end+'.'+k+'" value="'+fmt(s[end][k],1)+'"></label>';
  const set=(legend,fields)=>'<fieldset class="tire-set"><legend>'+t(legend)+'</legend><div class="grid3">'+fields.map(field).join('')+'</div></fieldset>';
  const end=(e,legend)=>set(legend,[['chassis.042',e,'tread'],['chassis.043',e,'d'],['chassis.044',e,'w']]);
  const check=(key,label)=>'<label class="check-row"><input type="checkbox" data-tire="'+key+'"'+(s[key]?' checked':'')+'> <span>'+t(label)+'</span></label>';
  return foldHTML('chassisTires',t('chassis.039'),check('show','chassis.040')+(s.show?check('same','chassis.041')
    +(s.same?set('chassis.045',[['chassis.043','front','d'],['chassis.044','front','w']])+set('chassis.042',[['chassis.046','front','tread'],['chassis.047','rear','tread']])
      :end('front','chassis.046')+end('rear','chassis.047'))
    +'<p class="note">'+t('chassis.048',{0:dLo,1:dHi,2:wLo,3:wHi,4:String(treads.front),5:String(treads.rear),6:TIRE_WIDE})+'</p>':''));
}
export function bindChassisTires(root){
  root.querySelectorAll('[data-tire]').forEach(el=>{el.onchange=()=>{
    const key=el.dataset.tire,s=S.chassisTires;
    if(el.type==='checkbox')s[key]=el.checked;
    else{const[end,k]=key.split('.'),v=tireValue(k,el.value);if(v!==null)s[end][k]=v;}
    S.chassisTires=tireSettings(s,axleTreads(S.chassisBase.axles)); // same, and the widest a car may be
    placeChassis();storeChassis();refresh();
    const again=root.querySelector('[data-tire="'+key+'"]');if(again)again.focus();
  };});
}

/* ---------- panel ---------- */
// The reason stays in the panel until the next import; a chassis that was already loaded is kept.
function showChassisError({key,params}){
  S.chassisError={key,params};
  showTab('#tabChassis');renderChassisUI();
  toast(chassisErrorText(),6000);
}
function chassisErrorText(){
  const{key,params}=S.chassisError,at=params&&params[0];
  const path=Array.isArray(at)?at.reduce((out,part)=>typeof part==='number'
    ?[...out.slice(0,-1),t('chassisError.item',{0:out.at(-1),1:part})]:[...out,part],[]).join(' › '):at;
  const head=/^chassisError\.pack/.test(key)?'chassis.038':'chassis.015';
  return t(head,{0:t(key,{...params,0:path})});
}
// axles: of a STEP model whose axles were found (chassis-tires.js axlePair), else none.
function importChassis(data,message,mesh=null,axles=[]){
  let clean;
  try{clean=sanitizeChassis(data);}catch(e){showChassisError(e);return false;}
  S.chassisBase={data:clean,...modelOf(mesh),axles,pack:null};S.chassisCuts=[];S.chassisSeats=[];S.chassisPos={x:0,y:0,z:0,rot:0};S.chassisOn=true;S.chassisError=null;
  S.chassisHidden=new Set();S.chassisLoading=null;S.chassisTires=tireTreads(S.chassisTires,axleTreads(axles));
  cutChassisBase();
  const warning=storeChassis();
  showTab('#tabChassis');refresh();if(!pageDone('chassis'))pageDone('project'); // a STEP file may come through either
  toast(t(message||'chassis.014',{0:chassisName()})+(warning?t(warning):''),message?6000:undefined);
  return true;
}
// Takes the text of a STEP file; false when it is something else. A large model keeps the page busy
// for a moment, so the notice is painted first.
export function openedAsStep(txt,name){
  if(!isStepText(txt)&&!/\.(step|stp)$/i.test(name))return false;
  toast(t('chassis.022'),60000);
  setTimeout(()=>{
    let step;
    try{step=readStepChassis(txt);}catch(e){showChassisError(e);return;}
    if(importChassis({...step.data,id:name.replace(/\.[^.]*$/,''),
      source:{accuracy:t(step.axles?'chassis.023':'chassis.024',{0:fmt(Math.max(0.1,step.cell*2),1)})}},'chassis.021',step.mesh,
      axlePair(step.data.wheelbase,step.axleZ,'model','model'))&&step.mesh)keepStepSource(txt,step.frame);
  },50);
  return true;
}
function openChassisFile(file){
  file.text().then(txt=>{
    if(!openedAsStep(txt,file.name))showChassisError({key:'chassisError.notStep'});
  });
}
// The chassis button of the narrow top bar: the name of the chassis, … while one loads, else 底盤.
function syncChassisBtn(){
  const name=S.chassis?chassisName():S.chassisLoading?'…':t('ui.tabChassis');
  $('#chassisBtnName').textContent=name;
  $('#chassisBtn').title=name;
  $('#chassisBtn').setAttribute('aria-label',S.chassis?t('ui.tabChassis')+t('punct.colon')+name:t('ui.tabChassis'));
}
export function renderChassisUI(){
  syncChassisBtn();
  renderPackMenu();
  const ch=S.chassis,body=$('#chassisBody'),error=$('#chassisError'),message=S.chassisError?chassisErrorText():'';
  error.hidden=!message;
  if(error.textContent!==message)error.textContent=message; // a live region: unchanged text is not read out again
  $('#chassisImport').textContent=t(ch?'chassis.019':'chassis.002');
  if(!ch){body.innerHTML='<p class="note">'+t(S.chassisLoading?'chassis.031':'chassis.003')+'</p>';return;}
  const src=ch.source,pack=S.chassisBase.pack,row=(key,html)=>html?'<br>'+t(key)+t('punct.colon')+html:'';
  const link=/^https?:\/\//i.test(src.url)
    ?'<a href="'+escapeHTML(src.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHTML(src.url)+'</a>':escapeHTML(src.url);
  const facts=[ch.wheelbase===null?'':t('chassis.007',{0:fmt(ch.wheelbase,1)}),t('chassis.008',{0:ch.holes.length}),t('chassis.009',{0:ch.slots.length}),
    S.chassisBase.parts.length?t('chassis.026'):'',S.chassisCuts.length?t('chassis.028',{0:S.chassisCuts.length}):''];
  body.innerHTML='<p class="note"><b>'+escapeHTML(chassisName())+'</b>'+t('punct.sep')+facts.filter(Boolean).join(t('punct.sep'))
    +(ch.holeRadius===null&&ch.holes.length?'<br>'+t('chassis.010'):'')
    +row('chassis.011',link)+row('chassis.012',escapeHTML(src.license))+row('chassis.013',escapeHTML(src.accuracy))
    +(pack?row('chassis.034',escapeHTML(pack.version))+row('chassis.035',escapeHTML(packText(pack.license))):'')
    +(S.chassisBase.parts.length?'':'<br>'+t('chassis.030'))+'</p>'+chassisPartsHTML()+chassisTiresHTML()
    +(S.chassisBase.parts.length?'<button class="btn" id="chassisCut">'+t('chassis.029')+'</button>':'')
    +'<div class="grid2"><button class="btn'+(S.chassisOn?' on':'')+'" id="chassisToggle" aria-pressed="'+S.chassisOn+'">'+t('chassis.004')+'</button>'
    +'<button class="btn danger" id="chassisRemove">'+t('chassis.006')+'</button>'
    +'<button class="btn" id="chassisTurn">'+t('chassis.020')+'</button><button class="btn" id="chassisMirror">'+t('chassis.025')+'</button>'
    +(S.chassisBase.parts.length?'<button class="btn'+(S.chassisDetail?' on':'')+'" id="chassisDetail" aria-pressed="'+S.chassisDetail+'">'+t('chassis.detail')+'</button>':'')+'</div>'
    +(S.chassisBase.cad&&uploadAgreed()?'<button class="btn" id="chassisNoUpload">'+t('cad.revoke')+'</button>':'');
  $('#chassisToggle').onclick=()=>{S.chassisOn=!S.chassisOn;storeChassis();renderChassisUI();draw();$('#chassisToggle').focus();};
  if($('#chassisDetail'))$('#chassisDetail').onclick=()=>{S.chassisDetail=!S.chassisDetail;storeChassis();renderChassisUI();draw();$('#chassisDetail').focus();};
  if($('#chassisNoUpload'))$('#chassisNoUpload').onclick=()=>{setUploadAgreed(false);renderChassisUI();toast(t('cad.revoked'));$('#chassisToggle').focus();};
  bindChassisParts(body);bindChassisTires(body);
  if($('#chassisCut'))$('#chassisCut').onclick=openChassisCuts;
  const act=(id,fn)=>{$(id).onclick=()=>{fn();storeChassis();refresh();$(id).focus();};};
  act('#chassisTurn',()=>{S.chassisPos.rot=normDeg(S.chassisPos.rot-90);placeChassis();});
  act('#chassisMirror',turnChassisOver);
  $('#chassisRemove').onclick=()=>{
    S.chassis=S.chassisBase=S.chassisPart=S.chassisError=S.chassisLoading=null;S.chassisCuts=[];S.chassisSeats=[];S.chassisHidden=new Set();stepSource=S.reliefCache=null;S.loopZ=S.loopPreview=null;
    storeChassis();refresh();toast(t('chassis.017'));$('#chassisImport').focus();
  };
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initChassis(){
  S.chassisTires=tireSettings();
  S.openFolds.chassisTires??=!COMPACT.matches; // open beside the board, folded on a phone
  $('#chassisImport').onclick=()=>$('#chassisFile').click();
  $('#chassisFile').addEventListener('change',e=>{
    const f=e.target.files[0];
    if(f)openChassisFile(f);
    e.target.value='';
  });
  try{
    const saved=JSON.parse(localStorage.getItem(CHASSIS_STORE));
    if(saved)restoreChassis(saved);
  }catch(e){/* unreadable or no storage: start without a chassis */}
  loadPackIndex().then(list=>{S.chassisPacks=list;renderChassisUI();},()=>{/* offline: no menu this time */});
}

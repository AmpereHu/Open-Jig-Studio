// Open Jig Studio — chassis reference layer.
// A chassis outline and its hole positions, imported from a JSON file or a STEP model and drawn
// around the plates to check fit. Plates and the ruler snap to its holes. It is a viewing aid, not part of the design:
// it is kept in this browser only and never enters project files, undo or STL. The app ships
// no chassis data, because the licence of such files is up to whoever made them.
import { CV } from './app.js';
import { W2S, ctx, draw, refresh } from './canvas2d.js';
import { isStepText, readStepChassis } from './chassis-step.js';
import { CUT_MAX, CUT_TILT, cutChassis, turnCutOver } from './chassis-cut.js';
import { packMesh, turnMeshOver, unpackMesh } from './chassis-mesh.js';
import { showTab } from './layout.js';
import { openChassisCuts } from './move3d.js';
import { $, D2R, S, escapeHTML, fmt, normDeg, toast } from './state.js';
import { t } from './i18n.js';

const CHASSIS_STORE='open-jig-studio-chassis';
const CHASSIS_MODEL_MAX=2e6; // characters; a larger 3D model is not stored, to leave room for the draft
export const CHASSIS_REACH=300; // mm; how far the chassis can be moved from the origin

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

// Tells a chassis file, complete or not, from a project file or a legacy design, which hold plate instances.
export function isChassisData(data){
  return !!data&&typeof data==='object'&&!data.format&&!data.instances&&(data.outline!==undefined||data.holes!==undefined);
}

/* ---------- check ----------
   A problem is thrown as a message key with its parameters, and worded when shown. Parameter 0 is
   the path of the value in the file; a number in it is an item counted from 1: ['holes',4,'x']. */
function chassisFail(key,params){throw Object.assign(new Error(key),{key,params});}
// Returns a clean copy in the same format, so a stored chassis goes through the same check.
export function sanitizeChassis(data){
  const L=CHASSIS_LIMITS,isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const shown=v=>{const s=JSON.stringify(v);return s.length>40?s.slice(0,40)+'…':s;};
  const present=(v,at)=>{if(v===undefined)chassisFail('chassisError.missing',{0:at});return v;};
  const shape=(ok,at,form)=>{if(!ok)chassisFail('chassisError.shape',{0:at,1:form});};
  const num=(v,[min,max],at)=>{
    if(typeof present(v,at)!=='number')chassisFail('chassisError.number',{0:at,1:shown(v)});
    if(!(v>=min&&v<=max))chassisFail('chassisError.range',{0:at,1:v,2:min,3:max});
    return v;
  };
  const optional=(name,range)=>data[name]===undefined||data[name]===null?null:num(data[name],range,[name]);
  const coord=(v,at)=>num(v,[-L.xy,L.xy],at);
  const point=(p,at)=>{
    shape(Array.isArray(present(p,at))&&p.length>1,at,'[x, y]');
    return[coord(p[0],[...at,'x']),coord(p[1],[...at,'y'])];
  };
  const list=(name,raw,[min,max],form,fn)=>{
    shape(Array.isArray(present(raw,[name])),[name],'['+form+', …]');
    if(raw.length<min||raw.length>max)chassisFail('chassisError.count',{0:[name],1:raw.length,2:min,3:max});
    return raw.map((v,i)=>fn(v,[name,i+1]));
  };
  if(!isObject(data))chassisFail('chassisError.root');
  if(data.format||data.instances)chassisFail('chassisError.project');
  if(present(data.units,['units'])!=='mm')chassisFail('chassisError.units',{0:['units'],1:shown(data.units)});
  const slotForm='{"a": [x, y], "b": [x, y]}',tireForm='{"x": 0, "y": 0, "w": 0, "h": 0}';
  const text=(v,max)=>typeof v==='string'?v.slice(0,max):'';
  const src=isObject(data.source)?data.source:{};
  return{
    id:text(data.id,L.id),units:'mm',
    outline:list('outline',data.outline,L.outline,'[x, y]',point),
    holes:list('holes',data.holes,[0,L.holes],'[x, y]',point),
    holeRadius:optional('holeRadius',L.radius),
    slots:list('slots',data.slots??[],[0,L.slots],slotForm,(s,at)=>{
      shape(isObject(s),at,slotForm);
      return{a:point(s.a,[...at,'a']),b:point(s.b,[...at,'b'])};
    }),
    slotDrawnRadius:optional('slotDrawnRadius',L.radius),
    wheelbase:optional('wheelbase',L.wheelbase),
    tires:list('tires',data.tires??[],[0,L.tires],tireForm,(w,at)=>{
      shape(isObject(w),at,tireForm);
      return{x:coord(w.x,[...at,'x']),y:coord(w.y,[...at,'y']),w:num(w.w,L.tireSize,[...at,'w']),h:num(w.h,L.tireSize,[...at,'h'])};
    }),
    source:{url:text(src.url,L.sourceText),license:text(src.license,L.sourceText),accuracy:text(src.accuracy,L.sourceText)}
  };
}
// Line of the first character that breaks the JSON syntax. The error of JSON.parse often has no
// position, and its wording differs between browsers.
export function jsonErrorLine(txt){
  const STRING=/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const SCALAR=/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
  let i=0;
  const skip=()=>{while(i<txt.length&&' \t\r\n'.includes(txt[i]))i++;};
  const match=re=>{re.lastIndex=i;if(!re.test(txt))return false;i=re.lastIndex;return true;};
  const value=()=>{
    skip();
    const open=txt[i],close=open==='['?']':open==='{'?'}':null;
    if(!close)return match(STRING)||match(SCALAR);
    i++;skip();
    if(txt[i]===close){i++;return true;}
    for(;;){
      if(open==='{'){skip();if(!match(STRING))return false;skip();if(txt[i]!==':')return false;i++;}
      if(!value())return false;
      skip();
      if(txt[i]===close){i++;return true;}
      if(txt[i]!==',')return false;
      i++;
    }
  };
  if(value())skip(); // a complete value: the error is whatever follows it
  return txt.slice(0,i).split('\n').length;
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
  for(const pts of[S.chassis.outline,...S.chassis.rest||[]]){
    pts.forEach((p,i)=>{const c=W2S(p);if(i)path.lineTo(c[0],c[1]);else path.moveTo(c[0],c[1]);});
    path.closePath();
  }
  return path;
}
// Below the plates: tinted body and tyres.
export function drawChassisBase(){
  if(!chassisShown())return;
  ctx.save();
  ctx.fillStyle=ctx.strokeStyle=CV.chassis;ctx.lineWidth=1;
  const fillStroke=(path,fill,stroke)=>{ctx.globalAlpha=fill;ctx.fill(path);ctx.globalAlpha=stroke;ctx.stroke(path);};
  fillStroke(chassisOutlinePath(),0.12,0.5);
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
// the browser does not allow it, or has no room for the 3D model, else ''.
export function storeChassis(){
  const save=model=>{
    const text=JSON.stringify({on:S.chassisOn,pos:S.chassisPos,cuts:S.chassisCuts,data:S.chassisBase.data,model});
    if(model&&text.length>CHASSIS_MODEL_MAX)return false;
    try{localStorage.setItem(CHASSIS_STORE,text);return true;}catch(e){return false;}
  };
  if(!S.chassis){try{localStorage.removeItem(CHASSIS_STORE);}catch(e){/* nothing was stored */}return'';}
  const{mesh}=S.chassisBase;
  if(mesh&&save(packMesh(mesh)))return'';
  return save()?mesh?'chassis.027':'':'chassis.016';
}
// Reads what storeChassis() wrote; anything out of range falls back to the chassis as imported.
function restoreChassis(saved){
  const data=sanitizeChassis(saved.data),mesh=saved.model?unpackMesh(saved.model):null,within=(v,max)=>Number.isFinite(v)&&Math.abs(v)<=max;
  const pos=saved.pos&&typeof saved.pos==='object'?saved.pos:{},reach=v=>within(v,CHASSIS_REACH)?v:0;
  S.chassisBase={data,mesh};S.chassisOn=saved.on!==false;
  S.chassisPos={x:reach(pos.x),y:reach(pos.y),z:reach(pos.z),rot:Number.isFinite(pos.rot)?normDeg(pos.rot):0};
  S.chassisCuts=(mesh&&Array.isArray(saved.cuts)?saved.cuts:[]).filter(c=>c&&['x','y','z'].includes(c.dir)&&within(c.tilt,CUT_TILT)
    &&within(c.at,CHASSIS_REACH)&&Math.abs(c.keep)===1).slice(0,CUT_MAX).map(({dir,tilt,at,keep})=>({dir,tilt,at,keep}));
  cutChassisBase();
}

/* ---------- cuts and place ----------
   The import is kept as it is. Its cuts are worked out again when one of them changes, which takes a
   moment for a large model; moving the chassis only needs placeChassis(). */
export function cutChassisBase(){
  S.chassisPart=S.chassisCuts.length?cutChassis(S.chassisBase,S.chassisCuts):S.chassisBase;
  placeChassis();
}
export function placeChassis(){
  const{data}=S.chassisPart,{x,y,rot}=S.chassisPos,exact=v=>rot%90?v:Math.round(v),c=exact(Math.cos(rot*D2R)),s=exact(Math.sin(rot*D2R));
  const at=([px,py])=>[c*px-s*py+x,s*px+c*py+y];
  S.chassis={...data,outline:data.outline.map(at),rest:(data.rest||[]).map(pts=>pts.map(at)),holes:data.holes.map(at),
    slots:data.slots.map(q=>({a:at(q.a),b:at(q.b)})),tires:data.tires.map(w=>{const[tx,ty]=at([w.x,w.y]);return{...w,x:tx,y:ty};})};
}
// Turned over as seen on the board, left to right, for a file that shows the underside.
function turnChassisOver(){
  const{data,mesh}=S.chassisBase,over=([x,y])=>[-x,y];
  S.chassisBase={mesh:mesh&&turnMeshOver(mesh),data:{...data,outline:data.outline.map(over),holes:data.holes.map(over),
    slots:data.slots.map(q=>({a:over(q.a),b:over(q.b)})),tires:data.tires.map(w=>({...w,x:-w.x}))}};
  S.chassisCuts=S.chassisCuts.map(cut=>turnCutOver(cut,mesh.depth));
  S.chassisPos={...S.chassisPos,rot:normDeg(-S.chassisPos.rot)};
  cutChassisBase();
}
function chassisName(){return S.chassis.id||t('chassis.018');}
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
  return t('chassis.015',{0:t(key,{...params,0:path})});
}
export function importChassis(data,message,mesh=null){
  let clean;
  try{clean=sanitizeChassis(data);}catch(e){showChassisError(e);return;}
  S.chassisBase={data:clean,mesh};S.chassisCuts=[];S.chassisPos={x:0,y:0,z:0,rot:0};S.chassisOn=true;S.chassisError=null;
  cutChassisBase();
  const warning=storeChassis();
  showTab('#tabChassis');refresh();
  toast(t(message||'chassis.014',{0:chassisName()})+(warning?t(warning):''),message?6000:undefined);
}
// Takes the text of a STEP file; false when it is something else. A large model keeps the page busy
// for a moment, so the notice is painted first.
export function openedAsStep(txt,name){
  if(!isStepText(txt)&&!/\.(step|stp)$/i.test(name))return false;
  toast(t('chassis.022'),60000);
  setTimeout(()=>{
    let step;
    try{step=readStepChassis(txt);}catch(e){showChassisError(e);return;}
    importChassis({...step.data,id:name.replace(/\.[^.]*$/,''),
      source:{accuracy:t(step.axles?'chassis.023':'chassis.024',{0:fmt(Math.max(0.1,step.cell*2),1)})}},'chassis.021',step.mesh);
  },50);
  return true;
}
function openChassisFile(file){
  file.text().then(txt=>{
    if(openedAsStep(txt,file.name))return;
    let data;
    try{data=JSON.parse(txt);}catch(e){showChassisError({key:'chassisError.syntax',params:{0:jsonErrorLine(txt)}});return;}
    importChassis(data);
  });
}
export function renderChassisUI(){
  const ch=S.chassis,body=$('#chassisBody'),error=$('#chassisError'),message=S.chassisError?chassisErrorText():'';
  error.hidden=!message;
  if(error.textContent!==message)error.textContent=message; // a live region: unchanged text is not read out again
  $('#chassisImport').textContent=t(ch?'chassis.019':'chassis.002');
  if(!ch){body.innerHTML='<p class="note">'+t('chassis.003')+'</p>';return;}
  const src=ch.source,row=(key,html)=>html?'<br>'+t(key)+t('punct.colon')+html:'';
  const link=/^https?:\/\//i.test(src.url)
    ?'<a href="'+escapeHTML(src.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHTML(src.url)+'</a>':escapeHTML(src.url);
  const facts=[ch.wheelbase===null?'':t('chassis.007',{0:fmt(ch.wheelbase,1)}),t('chassis.008',{0:ch.holes.length}),t('chassis.009',{0:ch.slots.length}),
    S.chassisBase.mesh?t('chassis.026'):'',S.chassisCuts.length?t('chassis.028',{0:S.chassisCuts.length}):''];
  body.innerHTML='<p class="note"><b>'+escapeHTML(chassisName())+'</b> ・ '+facts.filter(Boolean).join(' ・ ')
    +(ch.holeRadius===null&&ch.holes.length?'<br>'+t('chassis.010'):'')
    +row('chassis.011',link)+row('chassis.012',escapeHTML(src.license))+row('chassis.013',escapeHTML(src.accuracy))
    +(S.chassisBase.mesh?'':'<br>'+t('chassis.030'))+'</p>'
    +(S.chassisBase.mesh?'<button class="btn" id="chassisCut">'+t('chassis.029')+'</button>':'')
    +'<div class="grid2"><button class="btn'+(S.chassisOn?' on':'')+'" id="chassisToggle" aria-pressed="'+S.chassisOn+'">'+t('chassis.004')+'</button>'
    +'<button class="btn danger" id="chassisRemove">'+t('chassis.006')+'</button>'
    +'<button class="btn" id="chassisTurn">'+t('chassis.020')+'</button><button class="btn" id="chassisMirror">'+t('chassis.025')+'</button></div>';
  $('#chassisToggle').onclick=()=>{S.chassisOn=!S.chassisOn;storeChassis();renderChassisUI();draw();$('#chassisToggle').focus();};
  if($('#chassisCut'))$('#chassisCut').onclick=openChassisCuts;
  const act=(id,fn)=>{$(id).onclick=()=>{fn();storeChassis();refresh();$(id).focus();};};
  act('#chassisTurn',()=>{S.chassisPos.rot=normDeg(S.chassisPos.rot-90);placeChassis();});
  act('#chassisMirror',turnChassisOver);
  $('#chassisRemove').onclick=()=>{S.chassis=S.chassisBase=S.chassisPart=S.chassisError=null;S.chassisCuts=[];storeChassis();refresh();toast(t('chassis.017'));$('#chassisImport').focus();};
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
    if(saved)restoreChassis(saved);
  }catch(e){/* unreadable or no storage: start without a chassis */}
}

// Open Jig Studio — asks the CAD backend (backend/) for the exact cut of a plate. Does not touch the page.
// The backend knows a chassis as its STEP file has it; here it may have been turned over since. Everything is
// turned back on the way out, and the answer again on the way in. Problems are thrown as {key, params, code}.
import { CLEAR } from './chassis-clear.js';
import { turnCutOver } from './chassis-cut.js';
import { MESH_UNIT } from './chassis-mesh.js';
import { pointInPoly } from './state.js';

const CAD_SITE='https://cad.openjigstudio.com',CAD_LOCAL='http://localhost:8787';
const CAD_STEP_MAX=20*1024*1024; // bytes, as backend/container/check.py
const CAD_WAIT={ask:3000,again:30000,busy:3000,tries:3,all:150000}; // ms: for a sign of life, before asking for one again, between tries; tries; for a whole cut
const CAD_ERRORS={busy:'cad.busy',timeout:'cad.timeout',rate_limited:'cad.often',step_unreadable:'cad.unreadable',too_large:'cad.large'};
const cadProblem=(key,code)=>({key,params:{},code});

// Where the backend is, or null: the single file and other hosts have none.
export function cadBaseUrl(){
  const host=globalThis.location&&location.hostname;
  if(['openjigstudio.com','www.openjigstudio.com'].includes(host))return CAD_SITE;
  return host==='localhost'||host==='127.0.0.1'?CAD_LOCAL:null;
}
const cadSeen={at:-Infinity,asked:null,ok:false};
// Is it there? Asked once a visit, and again after a while when it was not. This does not start its container.
export function cadReady(){
  if(!cadBaseUrl())return Promise.resolve(false);
  if(cadSeen.asked&&(cadSeen.ok||Date.now()-cadSeen.at<CAD_WAIT.again))return cadSeen.asked;
  cadSeen.at=Date.now();
  cadSeen.asked=(async()=>{
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),CAD_WAIT.ask);
    try{cadSeen.ok=(await fetch(cadBaseUrl()+'/v1/health',{signal:stop.signal})).ok;}catch(e){cadSeen.ok=false;}
    clearTimeout(timer);return cadSeen.ok;
  })();
  return cadSeen.asked;
}

/* ---------- STEP file ---------- */
// An imported file is sent only after the user has agreed, once for all files; the chassis panel takes it back.
const CAD_AGREED='open-jig-studio-cad-upload';
const cadAgreed={on:false}; // for this visit, where nothing can be stored
export function uploadAgreed(){try{return localStorage.getItem(CAD_AGREED)==='1'||cadAgreed.on;}catch(e){return cadAgreed.on;}}
export function setUploadAgreed(on){
  cadAgreed.on=on;
  try{if(on)localStorage.setItem(CAD_AGREED,'1');else localStorage.removeItem(CAD_AGREED);}catch(e){/* for this visit only */}
}
// The file without what its header tells about the user: file name, author, company, program.
export function plainStep(txt){
  return txt.replace(/HEADER\s*;[\s\S]*?ENDSEC\s*;/,head=>{
    const schema=/FILE_SCHEMA\s*\(\s*\((?:[^'()]|'[^']*')*\)\s*\)\s*;/.exec(head);
    return"HEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\n"+(schema?schema[0]:"FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));")+'\nENDSEC;';
  });
}
// What the backend knows the file by, and what would be sent: {sha256, bytes}. null where the browser cannot tell.
export async function stepIdentity(txt){
  if(!globalThis.crypto||!crypto.subtle)return null;
  const bytes=new TextEncoder().encode(plainStep(txt)),sum=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return{sha256:[...sum].map(v=>v.toString(16).padStart(2,'0')).join(''),bytes};
}
// S.chassisBase.cad as kept in localStorage, or undefined when it is not what it should be.
export function storedCad(cad){
  const list=(v,n,max)=>Array.isArray(v)&&v.length===n&&v.every(q=>Number.isFinite(q)&&Math.abs(q)<=max),f=cad&&cad.frame;
  return cad&&/^[0-9a-f]{64}$/.test(cad.sha256)&&f&&list(f.m,9,1.000001)&&list(f.t,3,1e5)?{sha256:cad.sha256,frame:{m:f.m.slice(),t:f.t.slice()},over:!!cad.over}:undefined;
}

/* ---------- request ---------- */
const cadOver=base=>!!(base.pack||base.cad).over;
/* The request for a plate {outline, z0, z1} cut in box {x0,y0,x1,y1}, all in mm of the chassis as it lies now
   (S.chassisBase); only what lies in the box is kept, clear of the parts (ids; all without), as js/chassis-clear.js does. */
export function cadRequest(base,cuts,{outline,z0,z1,box,gap,min,path=null,parts=base.pack&&base.parts.map(p=>p.id)}){
  const over=cadOver(base),depth=(base.depth||0)*MESH_UNIT,lo=over?depth-z1:z0,hi=over?depth-z0:z1;
  return{
    chassis:base.pack?{id:base.pack.id,version:base.pack.version}:{sha256:base.cad.sha256,frame:base.cad.frame},
    parts:base.pack?parts:['body'],
    chassisCuts:cuts.map(c=>over?turnCutOver(c,base.depth):c).map(({dir,tilt,at,keep})=>({dir,tilt,at,keep})),
    box:{x0:over?-box.x1:box.x0,y0:box.y0,z0:lo-1,x1:over?-box.x0:box.x1,y1:box.y1,z1:hi+1},outside:'cut',
    plate:{outline:outline.map(([x,y])=>[over?-x:x,y]),z0:lo,z1:hi},mode:'through',gap,minWidth:min,
    ...path?{path:over?(path==='below'?'above':'below'):path}:{} // where the plate comes from, when its way is to be clear
  };
}
// The answer, checked and turned to how the chassis lies.
function cadResult(got,over){
  const ring=pts=>{
    if(!Array.isArray(pts)||pts.length<3||pts.length>CLEAR.points||!pts.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1000)))throw cadProblem('cad.failed','answer');
    return over?pts.map(([x,y])=>[-x,y]).reverse():pts;
  };
  if(!got||!Array.isArray(got.pieces)||!Number.isFinite(got.removed))throw cadProblem('cad.failed','answer');
  return{removed:got.removed,pieces:got.pieces.map(p=>{
    if(!p||!Number.isFinite(p.area)||!Array.isArray(p.voids)||p.voids.length>CLEAR.voids)throw cadProblem('cad.failed','answer');
    return{area:p.area,pts:ring(p.pts),voids:p.voids.map(ring)};
  })};
}
/* The exact cut: {pieces: [{area, pts, voids}], removed}, see cadRequest(). bytes: the STEP file of an imported
   chassis, sent when the backend does not have it; the user has to have agreed before this is called. */
export async function cadCut(base,cuts,job,{bytes=null,signal=null}={}){
  const stop=new AbortController(),halt=()=>stop.abort(),timer=setTimeout(halt,CAD_WAIT.all);
  if(signal){if(signal.aborted)halt();else signal.addEventListener('abort',halt);}
  const ended=()=>signal&&signal.aborted?cadProblem('','aborted'):cadProblem('cad.timeout','timeout');
  const pause=ms=>new Promise((ok,no)=>{const on=()=>{clearTimeout(id);no(ended());},id=setTimeout(()=>{stop.signal.removeEventListener('abort',on);ok();},ms);stop.signal.addEventListener('abort',on,{once:true});});
  const send=async(method,path,body)=>{
    for(let n=1;;n++){
      let value,ok;
      try{const r=await fetch(cadBaseUrl()+path,{method,body,headers:{'Content-Type':method==='PUT'?'application/octet-stream':'application/json'},signal:stop.signal});ok=r.ok;value=await r.text();}
      catch(e){throw stop.signal.aborted?ended():cadProblem('cad.offline','offline');}
      try{value=JSON.parse(value);}catch(e){value=null;}
      if(ok&&value)return value;
      const code=value&&value.error;
      if(code!=='busy'||n>CAD_WAIT.tries)throw cadProblem(Object.hasOwn(CAD_ERRORS,code)&&CAD_ERRORS[code]||'cad.failed',code||'answer');
      await pause(CAD_WAIT.busy);
    }
  };
  try{
    if(stop.signal.aborted)throw ended();
    const text=JSON.stringify(cadRequest(base,cuts,job)),cut=()=>send('POST','/v1/cut',text);
    let got;
    try{got=await cut();}catch(e){
      if(e.code!=='chassis_missing')throw e;
      if(base.pack)throw cadProblem('cad.noChassis',e.code);
      if(!bytes)throw cadProblem('cad.needFile',e.code);
      if(bytes.byteLength>CAD_STEP_MAX)throw cadProblem('cad.large','too_large');
      await send('PUT','/v1/step/'+base.cad.sha256,bytes);
      got=await cut();
    }
    return cadResult(got,cadOver(base));
  }finally{clearTimeout(timer);if(signal)signal.removeEventListener('abort',halt);}
}
// Of the exact pieces the one that covers most of the piece id of the preview (freeShape()), null when none does.
export function closestPiece(pieces,{blocks:{cell,x0,y0,W},label},id){
  const cells=[];label.forEach((v,k)=>{if(v===id)cells.push(k);});
  const every=Math.max(1,Math.floor(cells.length/1000)),spots=cells.filter((k,i)=>i%every===0).map(k=>[x0+(k%W+0.5)*cell,y0+(Math.floor(k/W)+0.5)*cell]);
  let best=null,most=spots.length*0.3;
  for(const p of pieces){
    const n=spots.filter(([x,y])=>pointInPoly(x,y,p.pts)&&!p.voids.some(v=>pointInPoly(x,y,v))).length;
    if(n>most){best=p;most=n;}
  }
  return best;
}

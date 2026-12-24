// Open Jig Studio — springs and greases of the motion in the 3D view: the values the app comes with, their
// limits, and the ones the user changed. Does not touch the page.
// Lengths in mm, rate in N/mm, c in N·s/mm. Only the fields listed in `measured` come from a measurement
// (third party, none is official); every other value is an estimate.
const COIL_FIELDS=['free','od','end','wire','solid','rate'];
export const COIL_LIMITS={free:[2,40],od:[1,20],end:[1,20],wire:[0.1,2],solid:[0.5,39.5],rate:[0.01,20]};
export const OIL_LIMITS=[0.0001,1],COILS_MAX=20;
const COILS_BUILT=[
  {key:'black',shape:'straight',free:8.2,od:5,end:5,wire:0.4,solid:3.2,rate:0.43,color:'#2b2b2e',measured:['free','od','wire']},
  {key:'gold',shape:'straight',free:9,od:5,end:5,wire:0.45,solid:3.4,rate:0.75,color:'#c9a14a',measured:[]},
  {key:'silver',shape:'straight',free:8.5,od:5,end:5,wire:0.5,solid:3.5,rate:1.35,color:'#a9adb3',measured:['free','od','wire']},
  {key:'silver2',shape:'straight',free:9,od:5,end:5,wire:0.55,solid:3.9,rate:1.75,color:'#d5d8dc',measured:[]},
  {key:'barrelBlack',shape:'barrel',free:9,od:6,end:5,wire:0.4,solid:3,rate:0.34,color:'#2b2b2e',measured:['free','rate']},
  {key:'barrelSilver',shape:'barrel',free:9,od:6,end:5,wire:0.5,solid:3.4,rate:0.85,color:'#a9adb3',measured:[]}
];
const OILS_BUILT=[{key:'none',c:0.0008},{key:'soft',c:0.005},{key:'hard',c:0.03}];
const builtCoil=key=>COILS_BUILT.find(q=>q.key===key),builtOil=key=>OILS_BUILT.find(q=>q.key===key);
const copyCoil=({measured,...q})=>({name:'',...q}); // name '': the one of the language (coilName())

export function defaultTable(){return{coils:COILS_BUILT.map(copyCoil),oils:OILS_BUILT.map(q=>({name:'',...q}))};}
export function isBuiltCoil(key){return !!builtCoil(key);}
// 'measured', 'estimate' or 'changed'
export function coilOrigin(coil,field){
  const from=builtCoil(coil.key);
  return!from||from[field]!==coil[field]?'changed':from.measured.includes(field)?'measured':'estimate';
}
export function oilOrigin(oil){return builtOil(oil.key).c===oil.c?'estimate':'changed';}
// The first field that cannot be used with its range, {field, lo, hi}, or null.
export function coilProblem(coil){
  for(const field of COIL_FIELDS){
    let[lo,hi]=COIL_LIMITS[field];
    if(field==='solid')hi=coil.free-0.5;
    if(field==='wire')hi=Math.min(hi,(Math.min(coil.end,coil.od)/2)-0.01);
    if(!Number.isFinite(coil[field])||coil[field]<lo||coil[field]>hi)return{field,lo,hi:Math.round(hi*100)/100};
  }
  return null;
}
function cleanCoil(raw){
  if(!raw||typeof raw!=='object'||!/^[A-Za-z0-9]{1,24}$/.test(String(raw.key)))return null;
  const coil={name:String(raw.name??'').slice(0,40),key:String(raw.key),shape:raw.shape==='barrel'?'barrel':'straight',color:/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color:'#a9adb3'};
  COIL_FIELDS.forEach(f=>{coil[f]=typeof raw[f]==='number'?raw[f]:NaN;});
  return coilProblem(coil)?null:coil;
}
const goodOil=raw=>raw&&typeof raw.c==='number'&&raw.c>=OIL_LIMITS[0]&&raw.c<=OIL_LIMITS[1];
// The table of a project file; what is missing or cannot be used is as the app comes with it. Null: the file has none.
export function cleanTable(raw){
  if(!raw||typeof raw!=='object'||!Array.isArray(raw.coils))return null;
  const table=defaultTable(),seen=new Set();
  raw.coils.slice(0,COILS_MAX*2).map(cleanCoil).forEach(q=>{
    if(!q||seen.has(q.key))return;
    seen.add(q.key);
    const i=table.coils.findIndex(b=>b.key===q.key);
    if(i>=0)table.coils[i]=q;else if(table.coils.length<COILS_MAX)table.coils.push(q);
  });
  (Array.isArray(raw.oils)?raw.oils:[]).forEach(o=>{
    const oil=table.oils.find(b=>b.key===(o&&o.key));if(oil&&goodOil(o)){oil.c=o.c;oil.name=String(o.name??'').slice(0,40);}
  });
  return table;
}
/* What the user changed, as this browser keeps it: {coils: {key: {field: value}}, oils: {key: {…}}}; a spring of
   their own is there with all its fields. A value the app improves later reaches everyone who left it alone. */
export function tableFrom(mine){
  const base=defaultTable(),src=mine&&typeof mine==='object'?mine:{};
  base.coils.forEach(q=>Object.assign(q,src.coils?.[q.key]));
  Object.entries(src.coils||{}).forEach(([key,q])=>{if(!builtCoil(key))base.coils.push({...q,key});});
  base.oils.forEach(q=>Object.assign(q,src.oils?.[q.key]));
  return cleanTable(base);
}
// mine with one value changed; field null: the entry is as the app comes with it again, or gone when it is the user's own.
export function changedMine(mine,list,key,field,value){
  const next={coils:{...mine?.coils},oils:{...mine?.oils}};
  if(field===null){delete next[list][key];return next;}
  next[list][key]={...next[list][key],[field]:value};
  return next;
}
export function sameTable(a,b){return JSON.stringify(cleanTable(a))===JSON.stringify(cleanTable(b));}

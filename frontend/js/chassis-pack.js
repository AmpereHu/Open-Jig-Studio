// Open Jig Studio — built-in chassis packs (.ojc).
// A pack holds the triangle meshes of the parts of one chassis, placed in its coordinates, and the plan
// view of its body: never the model it was made from. Compressed, then encrypted, a downloaded pack is of
// no use outside the app. The key is in this file, which anyone can read: the encryption keeps the data
// out of other programs, not out of reach of someone who writes a decoder.
// Bytes: 'OJSC', the format, 3 reserved, 12 of IV, then AES-GCM of the deflated payload, with the first
// 8 bytes as additional data. Payload: u32 length of the manifest, the manifest as JSON, zeros up to a
// multiple of 4, then the meshes, each array starting on a multiple of 4.
// It does not touch the page: node loads it too (tools/chassis-pack.mjs).
import { CHASSIS_LIMITS, sanitizeChassis } from './chassis-data.js';
import { TIRE_SIZES } from './chassis-tires.js';

export const PACK_FORMAT=1;
const PACK_MAGIC=[79,74,83,67],PACK_HEAD=8,PACK_IV=12,PACK_TAG=16,PACK_MAX=8*1024*1024;
const PACK_PARTS=8,PACK_TRIANGLES=2e6,PACK_EXPLODE=3,PACK_PLAIN=64*1024*1024; // PACK_PLAIN: most a payload inflates to
const PACK_KEY='2c5c91fb73d367f1c77a959cc753e3fb3f90a7b3fab59a50d094b6a4670a08e6';

function packBroken(){return{key:'chassisError.packBroken'};}
function packReady(){
  return !!(globalThis.crypto&&crypto.subtle)&&typeof CompressionStream==='function'&&typeof DecompressionStream==='function';
}
function packKey(use){
  return crypto.subtle.importKey('raw',Uint8Array.from(PACK_KEY.match(/../g),h=>parseInt(h,16)),'AES-GCM',false,[use]);
}
async function packStream(bytes,stream){
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
// The bytes of a stream, refused once there are more than max: a file made to be huge is never all read.
async function readCapped(stream,max){
  const reader=stream.getReader(),chunks=[];let size=0;
  for(;;){
    const{done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>max){reader.cancel().catch(()=>{});throw packBroken();}
    chunks.push(value);
  }
  const out=new Uint8Array(size);let at=0;
  for(const c of chunks){out.set(c,at);at+=c.length;}
  return out;
}

/* ---------- writing (tools/chassis-pack.mjs) ----------
   manifest: everything but where the meshes lie; meshes: {xyz, tri, parts} of each part, in its order. */
export async function writePack(manifest,meshes){
  const chunks=[];let size=0;
  const put=a=>{
    const at=size,bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength),pad=(4-bytes.length%4)%4;
    chunks.push(bytes,new Uint8Array(pad));size+=bytes.length+pad;
    return at;
  };
  const parts=manifest.parts.map((p,i)=>{
    const{xyz,tri,parts:solids}=meshes[i];
    return{...p,solids:solids||[0],wide:tri.BYTES_PER_ELEMENT===4,xyz:[put(xyz),xyz.length],tri:[put(tri),tri.length]};
  });
  const json=new TextEncoder().encode(JSON.stringify({...manifest,parts})),start=4+json.length+(4-json.length%4)%4;
  const payload=new Uint8Array(start+size);
  new DataView(payload.buffer).setUint32(0,json.length,true);payload.set(json,4);
  let at=start;for(const c of chunks){payload.set(c,at);at+=c.length;}
  const head=new Uint8Array(PACK_HEAD),iv=crypto.getRandomValues(new Uint8Array(PACK_IV));
  head.set(PACK_MAGIC);head[4]=PACK_FORMAT;
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:head},await packKey('encrypt'),
    await packStream(payload,new CompressionStream('deflate-raw')));
  const out=new Uint8Array(PACK_HEAD+PACK_IV+sealed.byteLength);
  out.set(head);out.set(iv,PACK_HEAD);out.set(new Uint8Array(sealed),PACK_HEAD+PACK_IV);
  return out;
}

/* ---------- reading ---------- */
// The chassis of a pack, as S.chassisBase holds it. Throws {key} when it is not a pack this app can read.
export async function readPack(bytes){
  if(!packReady())throw{key:'chassisError.packUnsupported'};
  if(bytes.length>PACK_MAX||bytes.length<PACK_HEAD+PACK_IV+PACK_TAG||PACK_MAGIC.some((b,i)=>bytes[i]!==b))throw packBroken();
  if(bytes[4]>PACK_FORMAT)throw{key:'chassisError.packNewer'};
  let payload;
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(PACK_HEAD,PACK_HEAD+PACK_IV),additionalData:bytes.slice(0,PACK_HEAD)},
      await packKey('decrypt'),bytes.slice(PACK_HEAD+PACK_IV));
    payload=await readCapped(new Blob([plain]).stream().pipeThrough(new DecompressionStream('deflate-raw')),PACK_PLAIN);
  }catch(e){throw packBroken();}
  try{return packChassis(payload);}
  catch(e){console.warn('Chassis pack rejected:',e&&(e.message||e.key));throw packBroken();}
}
// The manifest and meshes of a payload, every value checked; anything wrong throws.
function packChassis(payload){
  const fail=why=>{throw new Error(why);},size=new DataView(payload.buffer,payload.byteOffset,payload.byteLength).getUint32(0,true);
  const m=JSON.parse(new TextDecoder().decode(payload.subarray(4,4+size))),blob=payload.subarray(4+size+(4-size%4)%4);
  const word=v=>typeof v==='string'&&v.length>0&&v.length<=64;
  const texts=v=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.entries(v).filter(([,s])=>typeof s==='string'&&s.length<=2000)):{};
  const array=([at,count],Type)=>{
    const end=at+count*Type.BYTES_PER_ELEMENT;
    if(!Number.isInteger(at)||!Number.isInteger(count)||at<0||at%4||count<3||count%3||end>blob.length)fail('mesh range');
    return new Type(blob.slice(at,end).buffer);
  };
  if(!word(m.id)||!word(m.version))fail('id');
  if(!Array.isArray(m.parts)||m.parts.length<1||m.parts.length>PACK_PARTS)fail('parts');
  const ids=new Set();let triangles=0;
  const parts=m.parts.map(p=>{
    if(!p||!word(p.id)||ids.has(p.id))fail('part id');
    ids.add(p.id);
    if(!Array.isArray(p.explode)||p.explode.length!==3||!p.explode.every(v=>Number.isFinite(v)&&Math.abs(v)<=PACK_EXPLODE))fail('explode');
    if(typeof p.color!=='string'||!/^#[0-9a-f]{6}$/i.test(p.color))fail('colour');
    if(!Array.isArray(p.xyz)||!Array.isArray(p.tri))fail('mesh');
    const xyz=array(p.xyz,Int16Array),tri=array(p.tri,p.wide?Uint32Array:Uint16Array),n=xyz.length/3,solids=p.solids;
    triangles+=tri.length/3;
    if(triangles>PACK_TRIANGLES||tri.some(i=>i>=n))fail('triangles');
    if(!Array.isArray(solids)||solids[0]!==0||!solids.every((v,i,a)=>Number.isInteger(v)&&v%3===0&&v<tri.length&&(!i||v>a[i-1])))fail('solids');
    return{id:p.id,name:texts(p.name),color:p.color.toLowerCase(),explode:p.explode.map(v=>v+0),plan:p.plan!==false,mesh:{xyz,tri,parts:solids}};
  });
  const data=sanitizeChassis(m.data),xy=CHASSIS_LIMITS.xy;
  const heights=(list,n)=>Array.isArray(list)&&list.length===n&&list.every(r=>Array.isArray(r)&&r.length===2&&r.every(Number.isInteger))?list:fail('heights');
  if(!Number.isInteger(m.depth))fail('depth');
  const axles=(Array.isArray(m.axles)?m.axles:fail('axles')).map(a=>{
    if(!a||!ids.has(a.part)||![a.y,a.z].every(v=>Number.isFinite(v)&&Math.abs(v)<=xy))fail('axle');
    if(a.tread===undefined)return{y:a.y,z:a.z,part:a.part}; // a pack made before treads
    const[lo,hi]=TIRE_SIZES.tread;
    if(!Number.isFinite(a.tread)||a.tread<lo||a.tread>hi)fail('tread');
    return{y:a.y,z:a.z,part:a.part,tread:a.tread};
  });
  return{data,parts,depth:m.depth,holeZ:heights(m.holeZ,data.holes.length),slotZ:heights(m.slotZ,data.slots.length),axles,
    pack:{id:m.id,version:m.version,name:texts(m.name),license:texts(m.license)}};
}

/* ---------- loading ----------
   The site's packs come from R2 (data.openjigstudio.com; docs/DEVELOPMENT.md says how they get there);
   the local server (python3 server.py) serves those in chassis/packs/. Anywhere else (a copy on another
   host, the single file, a LAN address) there are none. */
const PACK_SITES=['openjigstudio.com','www.openjigstudio.com'],PACK_DATA='https://data.openjigstudio.com/chassis/';
export function packBaseUrl(){
  const host=globalThis.location&&location.hostname;
  if(PACK_SITES.includes(host))return PACK_DATA;
  return host==='localhost'||host==='127.0.0.1'?'/chassis/packs/':null;
}
// The built-in chassis on offer; [] where there is none.
export async function loadPackIndex(){
  const base=packBaseUrl();if(!base)return[];
  let r;
  try{r=await fetch(base+'index.json',{cache:'no-cache'});}catch(e){throw{key:'chassisError.packOffline'};}
  if(r.status===404)return[];
  if(!r.ok)throw{key:'chassisError.packOffline'};
  let list;
  try{list=await r.json();}catch(e){throw packBroken();}
  if(!list||!Array.isArray(list.chassis))throw packBroken();
  if(list.format!==PACK_FORMAT)throw list.format>PACK_FORMAT?{key:'chassisError.packNewer'}:packBroken();
  return list.chassis.filter(e=>e&&typeof e.id==='string'&&typeof e.file==='string'&&/^[\w.-]+\.ojc$/.test(e.file));
}
export async function loadPack(entry){
  if(!packReady())throw{key:'chassisError.packUnsupported'};
  if(Number(entry.bytes)>PACK_MAX)throw packBroken(); // too big by the index: not downloaded
  let r;
  try{r=await fetch(packBaseUrl()+entry.file);}catch(e){throw{key:'chassisError.packOffline'};}
  if(r.status===404)throw{key:'chassisError.packMissing'};
  if(!r.ok||!r.body)throw{key:'chassisError.packOffline'};
  if(Number(r.headers.get('content-length'))>PACK_MAX)throw packBroken();
  let bytes;
  try{bytes=await readCapped(r.body,PACK_MAX);}catch(e){throw e&&e.key?e:{key:'chassisError.packOffline'};}
  return readPack(bytes);
}

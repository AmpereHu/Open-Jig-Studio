// Open Jig Studio — multi-piece jig set management and whole-set ZIP export.
import { fitView, refresh } from './canvas2d.js';
import { download, holdGap, jigGapValue, stlThickness } from './exporters.js';
import { cloneJSON, cutHoles } from './geometry.js';
import { JIG_HOLD, holdPlan } from './jig-hold.js';
import { pocketStale } from './clear3d.js';
import { isPocket, pocketPlan } from './jig-pocket.js';
import { createObject, objectName } from './objects.js';
import { $, $$, S, bboxOf, escapeHTML, fmt, fmtDeg, makeInstance, noteHTML, pushHistory, sel, toast, clearPendingDesign, objectPlates, selObj, selectObject, selectPlate } from './state.js';
import { pendingOpenings } from './slots.js';
import { pieceFields, pieceSTLs, pieceSolid } from './stl-solid.js';
import { needThree, open3D } from './view3d.js';
import { listJoin, t } from './i18n.js';

/* ---------- jig set: multi-piece project + whole-set ZIP export ---------- */
export function pieceDims(piece){return bboxOf(piece.outline);}
export function pieceDisplayName(piece){
  return (S.locale==='en'&&piece.nameEn)?piece.nameEn:(piece.name||t('jigset.001'));
}
/* A piece is a copy of a finished plate: what its STL is made of (pieceFields(): outline, holes, slots,
   cuts, drilled, isJig, flip and carbon, the carbon thickness), piece.thick the print thickness. Pieces
   captured as an object also carry obj:{key,name,objRot,isJig,thick,x,y,z,rot,flip}: the plate as it
   sat in the object (objRot is the angle of the object), so the object can be put back together.
   key is the same for all pieces of one capture (the id of its first piece). */
export function pieceFileName(piece){return piece.fileBase+'-'+fmt(piece.thick,piece.thick%1?1:0)+'mm.stl';}
// Pieces in order, grouped: [{key,name,pieces}]; key null for a piece captured by itself.
export function setGroups(){
  const groups=[];
  S.jigSet.pieces.forEach(piece=>{
    const key=piece.obj?piece.obj.key:null,open=key===null?null:groups.find(g=>g.key===key);
    if(open)open.pieces.push(piece);
    else groups.push({key,name:piece.obj?piece.obj.name||t('object.001'):'',pieces:[piece]});
  });
  return groups;
}
export function capturePiece(){
  const obj=selObj(),plates=obj?objectPlates(obj.id).filter(i=>i.visible):[sel()].filter(Boolean);
  if(!plates.length){toast(t('jigset.002'));return;}
  if(pendingOpenings()&&plates.some(i=>i.uid===S.auxForUid)){
    toast(t('jigset.003'));
    return;
  }
  if(plates.some(pocketStale)){toast(t('pocket.stale'));return;}
  pushHistory();
  const key=S.pieceSeq;
  // continue after the highest file number in use, so file names stay unique after deletions
  let fileNo=S.jigSet.pieces.reduce((m,p)=>Math.max(m,parseInt((/^jig-(\d+)/.exec(p.fileBase)||[])[1])||0),0);
  let idx,piece;
  plates.forEach(inst=>{
    idx=S.jigSet.pieces.length+1;fileNo=Math.max(fileNo+1,idx);
    piece={
      id:S.pieceSeq++,
      name:inst.jigName||t('jigset.004', { 0: idx, 1: inst.srcId }),
      nameEn:'',
      srcId:inst.srcId,
      ...pieceFields(inst,!!obj),color:inst.color??null,
      thick:stlThickness(inst),
      notes:cloneJSON(inst.machiningNotes||[]),
      obj:obj?{key,name:objectName(obj),objRot:obj.rot||0,isJig:inst.isJig,thick:inst.thick,x:inst.x,y:inst.y,z:inst.z,rot:inst.rot,flip:inst.flip}:null,
      fileBase:'jig-'+String(fileNo).padStart(2,'0')+'-plate-'+inst.srcId
    };
    S.jigSet.pieces.push(piece);
  });
  refresh();
  if(obj){toast(t('object.028',{0:objectName(obj),1:plates.length}));return;}
  const bb=pieceDims(piece);
  toast(t('jigset.005', { 0: idx, 1: piece.name, 2: fmt(bb.w,1), 3: fmt(bb.h,1) }));
}
// Put an object of the set back on the canvas, every piece where it was captured.
export function placeSetObject(group){
  const plates=group.pieces.map(piece=>makeInstance(piece.srcId,{...piece.obj,isJig:piece.isJig,thick:piece.carbon,flip:piece.flip,color:piece.color,
    jigName:piece.isJig?piece.name:'',machiningNotes:piece.notes||[],geom:piece}));
  S.instances.push(...plates);
  const obj=createObject(plates,group.name);obj.rot=group.pieces[0].obj.objRot||0;
  return obj;
}
export function renderSetUI(){
  const list=$('#pieceList');if(!list)return;
  const nameEl=$('#setName');
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=S.jigSet.name||'';
  $('#capturePiece').disabled=!sel()&&!selObj();
  $('#setActions').hidden=!S.jigSet.pieces.length;
  syncSetHold();
  if(!S.jigSet.pieces.length){
    list.innerHTML=noteHTML(t('jigset.006'));
    return;
  }
  const row=piece=>{
    const bb=pieceDims(piece),i=S.jigSet.pieces.indexOf(piece);
    return '<div class="piece-row">'
      +'<div class="prow-top"><span class="pno">'+('①②③④⑤⑥⑦⑧⑨⑩⑪'[i]||(i+1))+'</span>'
      +'<input type="text" data-piece-name="'+piece.id+'" value="'+escapeHTML(pieceDisplayName(piece))+'" maxlength="40" aria-label="'+t('jigset.007')+'">'
      +(isPocket(piece)?'<span class="thick-tag jig">'+fmt(piece.thick,1)+' mm</span></div>'
      :'<select data-piece-thick="'+piece.id+'" aria-label="'+t('jigset.008')+'">'
      +[1.5,2,3,4,5].map(mm=>'<option value="'+mm+'"'+(piece.thick===mm?' selected':'')+'>'+mm+' mm</option>').join('')
      +'</select></div>')
      +'<div class="pmeta">'+t('jigset.009')+escapeHTML(piece.srcId)+t('punct.sep')+fmt(bb.w,1)+'×'+fmt(bb.h,1)+' mm'+t('punct.sep')
      +cutHoles(piece.holes,piece.slots).length+t('jigset.010')+t('punct.sep')+piece.slots.length+t('jigset.011')
      +(piece.notes&&piece.notes.length?t('punct.sep')+piece.notes.length+t('jigset.012'):'')
      +t('punct.sep')+t('jigset.013')+'</div>'
      +'<div class="prow-btns">'
      +'<button class="btn" data-piece-load="'+piece.id+'">'+t('jigset.014')+'</button>'
      +'<button class="btn" data-piece-stl="'+piece.id+'">'+t('jigset.015')+'</button>'
      +'<button class="btn danger" data-piece-del="'+piece.id+'">'+t('jigset.016')+'</button>'
      +'</div></div>';
  };
  list.innerHTML=setGroups().map(g=>g.key===null?row(g.pieces[0])
    :'<div class="piece-obj"><div class="prow-top"><span class="thick-tag obj">'+t('object.006',{0:g.pieces.length})+'</span><b>'+escapeHTML(g.name)+'</b>'
      +'<button class="btn" data-set-load="'+g.key+'">'+t('jigset.029')+'</button>'
      +'<button class="btn danger" data-set-del="'+g.key+'">'+t('jigset.016')+'</button></div>'
      +g.pieces.map(row).join('')+'</div>').join('');
  $$('#pieceList [data-set-load]').forEach(b=>b.onclick=()=>{
    const group=setGroups().find(g=>g.key===parseInt(b.dataset.setLoad));if(!group)return;
    pushHistory();selectObject(placeSetObject(group).id);refresh();fitView();
    toast(t('jigset.030', { 0: group.name }));
  });
  $$('#pieceList [data-set-del]').forEach(b=>b.onclick=()=>{
    const group=setGroups().find(g=>g.key===parseInt(b.dataset.setDel));if(!group)return;
    pushHistory();S.jigSet.pieces=S.jigSet.pieces.filter(q=>!group.pieces.includes(q));
    refresh();toast(t('jigset.031', { 0: group.name }));
  });
  $$('#pieceList [data-piece-name]').forEach(el=>el.addEventListener('change',()=>{
    const piece=S.jigSet.pieces.find(q=>q.id===parseInt(el.dataset.pieceName));if(!piece)return;
    pushHistory();piece.name=el.value.slice(0,40);piece.nameEn='';refresh();
  }));
  $$('#pieceList [data-piece-thick]').forEach(el=>el.onchange=()=>{
    const piece=S.jigSet.pieces.find(q=>q.id===parseInt(el.dataset.pieceThick));if(!piece)return;
    pushHistory();piece.thick=parseFloat(el.value);refresh();
  });
  $$('#pieceList [data-piece-load]').forEach(b=>b.onclick=()=>{
    const piece=S.jigSet.pieces.find(q=>q.id===parseInt(b.dataset.pieceLoad));if(!piece)return;
    pushHistory();
    const inst=makeInstance(piece.srcId,{x:0,y:0,thick:piece.carbon,flip:piece.flip,z:0,group:'其他',isJig:piece.isJig,color:piece.color,
      jigName:piece.isJig?piece.name:'',machiningNotes:piece.notes||[],geom:piece});
    S.instances.push(inst);selectPlate(inst.uid);
    clearPendingDesign(inst.uid);
    refresh();fitView();
    toast(t('jigset.017', { 0: piece.name }));
  });
  $$('#pieceList [data-piece-stl]').forEach(b=>b.onclick=async()=>{
    const piece=S.jigSet.pieces.find(q=>q.id===parseInt(b.dataset.pieceStl));if(!piece)return;
    if(!await needThree()){toast(t('exporters.023'));return;}
    const{blobs,errors}=pieceSTLs([piece],holdGap);
    if(errors.length){toast(t('exporters.028')+errors[0].message);return;}
    const fn=pieceFileName(piece);
    download(fn,blobs.get(piece));
    toast(t('jigset.018', { 0: fn }));
  });
  $$('#pieceList [data-piece-del]').forEach(b=>b.onclick=()=>{
    pushHistory();
    S.jigSet.pieces=S.jigSet.pieces.filter(q=>q.id!==parseInt(b.dataset.pieceDel));
    refresh();toast(t('jigset.019'));
  });
}
// A name as typed, made safe for a file or folder on any system.
export const safeFileName=name=>name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g,'-').replace(/^[. ]+|[. ]+$/g,'');
// Where each STL goes in a ZIP: one folder per object, every path used once.
// groups: [{dir: name of the object or null, files: [{key, base}]}] -> Map key -> path
export function zipPaths(groups){
  const paths=new Map(),used=new Set();
  const unique=(base,ext='')=>{
    let p=base+ext;
    for(let n=2;used.has(p.toLowerCase());n++)p=base+'-'+n+ext;
    used.add(p.toLowerCase());return p;
  };
  groups.forEach(g=>{
    const dir=g.dir===null?'':unique(safeFileName(g.dir)||'object')+'/';
    g.files.forEach(f=>paths.set(f.key,unique(dir+f.base,'.stl')));
  });
  return paths;
}
// The holding setting the set is exported with, the one of the export dialog.
export function syncSetHold(){
  $('#setHold').textContent=$('#jigHold').checked?t('jigset.holdOn',{0:fmt(jigGapValue(),2)}):t('jigset.holdOff');
}
// The README line of a piece's holding structure; plan: its holdPlan(), null when it gets none.
function holdLine(piece,plan){
  if(!piece.isJig)return'   Holding: none (not a jig)';
  if(isPocket(piece))return'   Pocket jig: its flat back goes on the bed, no support needed; '+pocketPlan(pieceSolid(piece)).guides.length+' drill guide(s) for the chassis, with a groove in the back';
  if(piece.template)return'   Template jig: the flat face goes against the chassis and the carbon plate; holes with a collar guide the drill for the chassis';
  if(!plan)return'   Holding: off';
  const n=why=>plan.skipped.filter(s=>s.why===why).length,left=[
    n('thin')&&'base thinner than '+fmt(JIG_HOLD.nutBase)+' mm',n('edge')&&n('edge')+' near an edge, hole or opening',n('nut')&&n('nut')+' near another nut trap'].filter(Boolean);
  return'   Holding: gap '+fmt(jigGapValue(),2)+' mm · '+plan.nuts.length+' M2 nut trap(s) · '+plan.guides.length+' drill guide(s)'
    +(left.length?' · nut traps left out: '+left.join(', '):'');
}
export function setFilePaths(){
  return zipPaths(setGroups().map(g=>({dir:g.key===null?null:g.name,files:g.pieces.map(p=>({key:p,base:pieceFileName(p).slice(0,-4)}))})));
}
// plans: Map piece -> its holdPlan(), or null when it gets no holding structure
export function setManifestText(plans){
  const lines=[],paths=setFilePaths();
  lines.push('Open Jig Studio — '+(S.jigSet.name||t('jigset.026')));
  lines.push('Generated '+new Date().toISOString().slice(0,10)+' · Units: mm · Binary STL per piece');
  lines.push('');
  setGroups().forEach((g,k,all)=>{
    if(k&&(g.key!==null||all[k-1].key!==null))lines.push('');
    if(g.key!==null)lines.push('Assembly: '+g.name+' ('+g.pieces.length+' pieces)');
    g.pieces.forEach(piece=>{
      const bb=pieceDims(piece),o=piece.obj;
      lines.push((S.jigSet.pieces.indexOf(piece)+1)+'. '+piece.name+(piece.nameEn?' / '+piece.nameEn:''));
      lines.push('   File: '+paths.get(piece)
        +' · '+fmt(bb.w,1)+' x '+fmt(bb.h,1)+' x '+fmt(piece.thick,1)+' mm'
        +' · source plate #'+piece.srcId+' · '+cutHoles(piece.holes,piece.slots).length+' holes · '+piece.slots.length+' cutouts/slots');
      lines.push(holdLine(piece,plans.get(piece)));
      if(o)lines.push('   Position: X '+fmt(o.x)+' · Y '+fmt(o.y)+' · Z '+fmt(o.z)+' mm · rotation '+fmtDeg(o.rot)+'°'+(piece.flip?' · mirrored':''));
      (piece.notes||[]).forEach(n=>lines.push('   - '+(typeof n==='string'?n:n.text)));
    });
  });
  lines.push('');
  if(S.locale!=='en')lines.push('Printing: lay flat, holes facing up; 0.2 mm layers, 3 walls, 20-30% infill as a start. Test-print to calibrate hole/slot sizes. Chamfer notes are text only (no chamfer geometry) — file/chamfer after printing.');
  lines.push(t('jigset.027'));
  lines.push('');
  if(S.locale!=='en')lines.push('Disclaimer: Unofficial tool, not affiliated with TAMIYA. Plate designs/trademarks belong to TAMIYA. Plate data parsed from DXF shared by @gomiaru on X; redistributed with the author permission. Output must not be sold as genuine TAMIYA products; dimensions may contain errors — measure before cutting; carbon-fibre dust is harmful, wear protection; use at your own risk.');
  lines.push(t('jigset.028'));
  return lines.join('\n')+'\n';
}
/* store-only ZIP writer (no compression) for whole-set STL export */
export const CRC_TABLE=(()=>{const tab=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;tab[n]=c>>>0;}return tab;})();
export function crc32(bytes){
  let c=0xFFFFFFFF;
  for(let i=0;i<bytes.length;i++)c=CRC_TABLE[(c^bytes[i])&0xFF]^(c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
export function zipStoreBlob(files){ // files: [{name, bytes:Uint8Array}]
  const enc=new TextEncoder();
  const chunks=[];const central=[];let offset=0;
  files.forEach(f=>{
    const nameBytes=enc.encode(f.name);
    const crc=crc32(f.bytes);
    const head=new DataView(new ArrayBuffer(30));
    head.setUint32(0,0x04034b50,true);head.setUint16(4,20,true);
    head.setUint16(6,0x0800,true);head.setUint16(8,0,true);
    head.setUint32(14,crc,true);
    head.setUint32(18,f.bytes.length,true);head.setUint32(22,f.bytes.length,true);
    head.setUint16(26,nameBytes.length,true);
    chunks.push(new Uint8Array(head.buffer),nameBytes,f.bytes);
    const cen=new DataView(new ArrayBuffer(46));
    cen.setUint32(0,0x02014b50,true);cen.setUint16(4,20,true);cen.setUint16(6,20,true);
    cen.setUint16(8,0x0800,true);cen.setUint16(10,0,true);
    cen.setUint32(16,crc,true);
    cen.setUint32(20,f.bytes.length,true);cen.setUint32(24,f.bytes.length,true);
    cen.setUint16(28,nameBytes.length,true);
    cen.setUint32(42,offset,true);
    central.push(new Uint8Array(cen.buffer),nameBytes);
    offset+=30+nameBytes.length+f.bytes.length;
  });
  const centralSize=central.reduce((a,c)=>a+c.length,0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);
  end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);
  return new Blob([...chunks,...central,new Uint8Array(end.buffer)],{type:'application/zip'});
}
export async function exportSetZip(){
  if(!S.jigSet.pieces.length){toast(t('jigset.021'));return;}
  if(!await needThree()){toast(t('exporters.023'));return;}
  try{
    // each piece as exporting its plate alone gives it, holding structure included; all or nothing
    const pieces=S.jigSet.pieces,{blobs,errors}=pieceSTLs(pieces,holdGap);
    if(errors.length){
      toast(t('jigset.failed',{0:listJoin(errors.map(e=>pieceDisplayName(e.piece)+t('punct.open')+e.message+t('punct.close')))}),8000);
      return;
    }
    const files=[],paths=setFilePaths(),plans=new Map();
    for(const piece of pieces){
      const gap=holdGap(piece);plans.set(piece,gap===null?null:holdPlan(pieceSolid(piece),piece.thick,gap));
      files.push({name:paths.get(piece),bytes:new Uint8Array(await blobs.get(piece).arrayBuffer())});
    }
    files.push({name:'README.txt',bytes:new TextEncoder().encode(setManifestText(plans))});
    const zipName='jig-studio-set-'+S.jigSet.pieces.length+'pcs.zip';
    download(zipName,zipStoreBlob(files));
    toast(t('jigset.022', { 0: S.jigSet.pieces.length }));
  }catch(err){
    toast(t('jigset.023')+err.message);
  }
}
export function loadSetAssembly(open3dFlag){
  if(!S.jigSet.pieces.length){toast(t('jigset.024'));return;}
  pushHistory();
  S.instances=[];S.uidSeq=1;S.objects=[];S.objSeq=1;S.groups=[];
  // rollers are keyed by uid + hole index, and reference lines by uid: both would attach to the new pieces
  S.rollers=[];S.selectedRollerId=null;S.refForUid=null;S.refLine=null;S.datumHole=null;S.holePick=[];
  clearPendingDesign();
  // objects go back together as captured; single pieces are laid out in a row or grid
  const groups=setGroups(),singles=groups.filter(g=>g.key===null).map(g=>g.pieces[0]);
  groups.filter(g=>g.key!==null).forEach(placeSetObject);
  const ys=[52,24,2,-34];
  const grid=singles.length>4;
  singles.forEach((piece,i)=>{
    const inst=makeInstance(piece.srcId,{
      x:grid?(i%3-1)*108:0,
      y:grid?(1.5-Math.floor(i/3))*52:(ys[i]!==undefined?ys[i]:-34-(i-3)*30),
      thick:piece.carbon,flip:piece.flip,z:(singles.length-1-i)*(grid?2:4),group:'其他',isJig:piece.isJig,color:piece.color,
      jigName:piece.isJig?piece.name:'',machiningNotes:piece.notes||[],geom:piece});
    S.instances.push(inst);
  });
  if(S.objects.length)selectObject(S.objects[0].id);else selectPlate(S.instances[0].uid);
  refresh();fitView();
  toast(t('jigset.025', { 0: S.jigSet.pieces.length }));
  if(open3dFlag)open3D();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initJigSet(){
  $('#setName').addEventListener('input',e=>{S.jigSet.name=e.target.value.slice(0,40);});
  $('#capturePiece').onclick=capturePiece;
  $('#clearSet').onclick=()=>{
    if(!S.jigSet.pieces.length)return;
    pushHistory();S.jigSet={name:'',pieces:[]};refresh();
    toast(t('jigset.020'));
  };
  $('#exportSetZip').onclick=exportSetZip;
  $('#loadSetAssembly').onclick=()=>loadSetAssembly(true);
}

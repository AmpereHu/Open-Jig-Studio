// Open Jig Studio — multi-piece jig set management and whole-set ZIP export.
import { fitView, refresh } from './canvas2d.js';
import { download, makeSTLBlob, stlThickness } from './exporters.js';
import { cloneJSON } from './geometry.js';
import { $, $$, S, bboxOf, escapeHTML, fmt, makeInstance, pushHistory, sel, toast } from './state.js';
import { open3D } from './view3d.js';
import { t } from './i18n.js';

/* ---------- jig set: multi-piece project + whole-set ZIP export ---------- */
export function pieceDims(piece){return bboxOf(piece.outline);}
export function pieceDisplayName(piece){
  return (S.locale==='en'&&piece.nameEn)?piece.nameEn:(piece.name||t('jigset.001'));
}
export function capturePiece(){
  const inst=sel();
  if(!inst){toast(t('jigset.002'));return;}
  if((S.springSlots.length||S.cutouts.length||S.machines.length)&&S.auxForUid===inst.uid){
    toast(t('jigset.003'));
    return;
  }
  pushHistory();
  const idx=S.jigSet.pieces.length+1;
  const piece={
    id:S.pieceSeq++,
    name:inst.jigName||t('jigset.004', { 0: idx, 1: inst.srcId }),
    nameEn:'',
    srcId:inst.srcId,
    outline:cloneJSON(inst.outline),holes:cloneJSON(inst.holes),slots:cloneJSON(inst.slots),
    thick:stlThickness(),
    notes:cloneJSON(inst.machiningNotes||[]),
    fileBase:'jig-'+String(idx).padStart(2,'0')+'-plate-'+inst.srcId
  };
  S.jigSet.pieces.push(piece);
  refresh();
  const bb=pieceDims(piece);
  toast(t('jigset.005', { 0: idx, 1: piece.name, 2: fmt(bb.w,1), 3: fmt(bb.h,1) }));
}
export function renderSetUI(){
  const list=$('#pieceList');if(!list)return;
  const nameEl=$('#setName');
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=S.jigSet.name||'';
  $('#capturePiece').disabled=!sel();
  $('#exportSetZip').disabled=!S.jigSet.pieces.length;
  $('#loadSetAssembly').disabled=!S.jigSet.pieces.length;
  $('#clearSet').disabled=!S.jigSet.pieces.length;
  if(!S.jigSet.pieces.length){
    list.innerHTML='<p class="note" style="margin-top:8px">'+t('jigset.006')+'</p>';
    return;
  }
  list.innerHTML=S.jigSet.pieces.map((piece,i)=>{
    const bb=pieceDims(piece);
    return '<div class="piece-row">'
      +'<div class="prow-top"><span class="pno">'+('①②③④⑤⑥⑦⑧⑨⑩⑪'[i]||(i+1))+'</span>'
      +'<input type="text" data-piece-name="'+piece.id+'" value="'+escapeHTML(pieceDisplayName(piece))+'" maxlength="40" aria-label="'+t('jigset.007')+'">'
      +'<select data-piece-thick="'+piece.id+'" aria-label="'+t('jigset.008')+'">'
      +[1.5,2,3,4,5].map(t=>'<option value="'+t+'"'+(piece.thick===t?' selected':'')+'>'+t+' mm</option>').join('')
      +'</select></div>'
      +'<div class="pmeta">'+t('jigset.009')+escapeHTML(piece.srcId)+' ・ '+fmt(bb.w,1)+'×'+fmt(bb.h,1)+' mm ・ '
      +piece.holes.length+t('jigset.010')+' ・ '+piece.slots.length+t('jigset.011')
      +(piece.notes&&piece.notes.length?' ・ '+piece.notes.length+t('jigset.012'):'')
      +' ・ '+t('jigset.013')+'</div>'
      +'<div class="prow-btns">'
      +'<button class="btn" data-piece-load="'+piece.id+'">'+t('jigset.014')+'</button>'
      +'<button class="btn" data-piece-stl="'+piece.id+'">'+t('jigset.015')+'</button>'
      +'<button class="btn danger" data-piece-del="'+piece.id+'">'+t('jigset.016')+'</button>'
      +'</div></div>';
  }).join('');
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
    const inst=makeInstance(piece.srcId,{x:0,y:0,thick:1.5,z:0,group:'其他',isJig:true,
      jigName:piece.name,machiningNotes:piece.notes||[]});
    inst.outline=cloneJSON(piece.outline);inst.holes=cloneJSON(piece.holes);inst.slots=cloneJSON(piece.slots);
    S.instances.push(inst);S.selectedUid=inst.uid;
    S.auxLines=[];S.selectedAuxId=null;S.auxForUid=inst.uid;
    S.springSlots=[];S.selectedSpringId=null;S.cutouts=[];S.selectedCutoutId=null;S.machines=[];S.selectedMachineId=null;
    refresh();fitView();
    toast(t('jigset.017', { 0: piece.name }));
  });
  $$('#pieceList [data-piece-stl]').forEach(b=>b.onclick=()=>{
    const piece=S.jigSet.pieces.find(q=>q.id===parseInt(b.dataset.pieceStl));if(!piece)return;
    try{
      const{blob}=makeSTLBlob(piece,piece.thick);
      const fn=piece.fileBase+'-'+fmt(piece.thick,piece.thick%1?1:0)+'mm.stl';
      download(fn,blob);
      toast(t('jigset.018', { 0: fn }));
    }catch(err){toast(t('exporters.028')+err.message);}
  });
  $$('#pieceList [data-piece-del]').forEach(b=>b.onclick=()=>{
    pushHistory();
    S.jigSet.pieces=S.jigSet.pieces.filter(q=>q.id!==parseInt(b.dataset.pieceDel));
    refresh();toast(t('jigset.019'));
  });
}
$('#setName').addEventListener('input',e=>{S.jigSet.name=e.target.value.slice(0,40);});
$('#capturePiece').onclick=capturePiece;
$('#clearSet').onclick=()=>{
  if(!S.jigSet.pieces.length)return;
  pushHistory();S.jigSet={name:'',pieces:[]};refresh();
  toast(t('jigset.020'));
};
export function setManifestText(){
  const lines=[];
  lines.push('Open Jig Studio — '+(S.jigSet.name||t('jigset.026')));
  lines.push('Generated '+new Date().toISOString().slice(0,10)+' · Units: mm · Binary STL per piece');
  lines.push('');
  S.jigSet.pieces.forEach((piece,i)=>{
    const bb=pieceDims(piece);
    lines.push((i+1)+'. '+piece.name+(piece.nameEn?' / '+piece.nameEn:''));
    lines.push('   File: '+piece.fileBase+'-'+fmt(piece.thick,piece.thick%1?1:0)+'mm.stl'
      +' · '+fmt(bb.w,1)+' x '+fmt(bb.h,1)+' x '+fmt(piece.thick,1)+' mm'
      +' · source plate #'+piece.srcId+' · '+piece.holes.length+' holes · '+piece.slots.length+' cutouts/slots');
    (piece.notes||[]).forEach(n=>lines.push('   - '+(typeof n==='string'?n:n.text)));
  });
  lines.push('');
  if(S.locale!=='en')lines.push('Printing: lay flat, holes facing up; 0.2 mm layers, 3 walls, 20-30% infill as a start. Test-print to calibrate hole/slot sizes. Chamfer notes are text only (no chamfer geometry) — file/chamfer after printing.');
  lines.push(t('jigset.027'));
  lines.push('');
  if(S.locale!=='en')lines.push('Disclaimer: Unofficial tool, not affiliated with TAMIYA. Plate designs/trademarks belong to TAMIYA. Plate data parsed from DXF shared by @gomiaru on X; redistributed with the author permission. Personal non-commercial use only; dimensions may contain errors — measure before cutting; carbon-fibre dust is harmful, wear protection; use at your own risk.');
  lines.push(t('jigset.028'));
  return lines.join('\n')+'\n';
}
/* store-only ZIP writer (no compression) for whole-set STL export */
export const CRC_TABLE=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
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
  try{
    const files=[];
    for(const piece of S.jigSet.pieces){
      const{blob}=makeSTLBlob(piece,piece.thick);
      const buf=new Uint8Array(await blob.arrayBuffer());
      files.push({name:piece.fileBase+'-'+fmt(piece.thick,piece.thick%1?1:0)+'mm.stl',bytes:buf});
    }
    files.push({name:'README.txt',bytes:new TextEncoder().encode(setManifestText())});
    const zipName='jig-studio-set-'+S.jigSet.pieces.length+'pcs.zip';
    download(zipName,zipStoreBlob(files));
    toast(t('jigset.022', { 0: S.jigSet.pieces.length }));
  }catch(err){
    toast(t('jigset.023')+err.message);
  }
}
$('#exportSetZip').onclick=exportSetZip;
export function loadSetAssembly(open3dFlag){
  if(!S.jigSet.pieces.length){toast(t('jigset.024'));return;}
  pushHistory();
  S.instances=[];S.uidSeq=1;S.jig=null;
  // rollers are keyed by uid + hole index, and reference lines by uid: both would attach to the new pieces
  S.rollers=[];S.selectedRollerId=null;S.refForUid=null;S.refLine=null;S.datumHole=null;S.holePick=[];
  S.auxLines=[];S.selectedAuxId=null;S.auxForUid=null;
  S.springSlots=[];S.selectedSpringId=null;S.cutouts=[];S.selectedCutoutId=null;S.machines=[];S.selectedMachineId=null;
  S.cutoutPicking=false;S.cutoutDraft=[];
  const ys=[52,24,2,-34];
  const grid=S.jigSet.pieces.length>4;
  S.jigSet.pieces.forEach((piece,i)=>{
    const inst=makeInstance(piece.srcId,{
      x:grid?(i%3-1)*108:0,
      y:grid?(1.5-Math.floor(i/3))*52:(ys[i]!==undefined?ys[i]:-34-(i-3)*30),
      thick:piece.thick===3?3:1.5,z:(S.jigSet.pieces.length-1-i)*(grid?2:4),group:'其他',isJig:true,
      jigName:piece.name,machiningNotes:piece.notes||[]});
    inst.outline=cloneJSON(piece.outline);inst.holes=cloneJSON(piece.holes);inst.slots=cloneJSON(piece.slots);
    S.instances.push(inst);
  });
  S.selectedUid=S.instances.length?S.instances[0].uid:null;
  refresh();fitView();
  toast(t('jigset.025', { 0: S.jigSet.pieces.length }));
  if(open3dFlag)open3D();
}
$('#loadSetAssembly').onclick=()=>loadSetAssembly(true);


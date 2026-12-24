// Open Jig Studio — objects (assemblies): plates grouped so they are selected, moved, turned and stored together; layer tree.
import { pageDone } from './pages.js';
import { SLIDE_XY, SLIDE_Z, bindNudge, bindSliderField, nudgeHTML, refitSelection, refresh, sliderFieldHTML, syncSliderField } from './canvas2d.js';
import { stlThickness } from './exporters.js';
import { cloneJSON, cutHoles, polygonIntersectionLoops } from './geometry.js';
import { bindColorDots, bindSwatches, colorDotHTML, colorFieldHTML, colorTrayHTML } from './plate-colors.js';
import { bindItems, itemsHTML, pasteClick } from './plate-items.js';
import { capturePiece } from './jig-set.js';
import { $, $$, D2R, S, bboxOf, clearPendingDesign, escapeHTML, fixListSelections, fixSelection, fmt, fmtDeg, foldHTML, groupLabelKey, normDeg, signedDeg, noteHTML, objectPlates, polyArea, pushHistory, selCoil, selObj, selectObject, selectPlate, toast, worldOutline } from './state.js';
import { t } from './i18n.js';
import { coilRowsHTML, copyCoilsTo, pickCoilRow } from './coils.js';

/* ---------- model ----------
   S.objects holds {id,name,rot}, rot being the angle shown in the panel; a plate belongs to one
   object through inst.objId (null: loose).
   The plates of an object sit next to each other in S.instances, so an object is one block in
   the layer order. An object without plates is dropped by fixSelection().
   Height decides what lies on top; the order of S.instances only decides between plates at the
   same Z. Read the order through layerBlocks() or drawOrder(), not from S.instances. */
const layerZ=inst=>Math.round(inst.z*100); // plates less than 0.01 mm apart are at the same height
const blockZ=block=>Math.min(...block.plates.map(layerZ));
// The layer order as blocks from bottom to top: an object with its plates, or one loose plate.
// Blocks are sorted by their lowest Z, the plates of an object by Z.
export function layerBlocks(list=S.instances){
  const blocks=[],byId=new Map();
  list.forEach(inst=>{
    const id=inst.objId??null;
    if(id!==null&&byId.has(id)){byId.get(id).plates.push(inst);return;}
    const block={objId:id,plates:[inst]};
    blocks.push(block);if(id!==null)byId.set(id,block);
  });
  blocks.forEach(b=>b.plates.sort((p,q)=>layerZ(p)-layerZ(q)));
  return blocks.sort((a,b)=>blockZ(a)-blockZ(b));
}
export function flattenBlocks(blocks){return blocks.flatMap(b=>b.plates);}
// All plates from bottom to top as seen from above (+Z points out of the screen). Plates of
// different objects interleave by height.
export function drawOrder(){return flattenBlocks(layerBlocks()).sort((p,q)=>layerZ(p)-layerZ(q));}
// For the exploded view: how many heights lie below each plate. Plates at the same Z move together.
export function explodeSteps(plates){
  const heights=[...new Set(plates.map(layerZ))].sort((a,b)=>a-b);
  return plates.map(i=>heights.indexOf(layerZ(i)));
}
export function objectName(obj){return obj.name||t('object.001');}
// id null takes the plates out of their object.
export function assignPlates(plates,id){
  plates.forEach(i=>{i.objId=id;});
  S.instances=flattenBlocks(layerBlocks());
  fixSelection();
}
export function createObject(plates,name){
  const obj={id:S.objSeq++,name:'',rot:0};
  obj.name=(name||t('object.002',{0:obj.id})).slice(0,40);
  S.objects.push(obj);
  assignPlates(plates,obj.id);
  return obj;
}
// Add a new plate to the layer order: above the others at its Z, or those of its object.
export function insertPlate(inst){S.instances=flattenBlocks(layerBlocks([...S.instances,inst]));}
export function removePlates(plates){
  const uids=plates.map(i=>i.uid);
  S.instances=S.instances.filter(i=>!uids.includes(i.uid));
  S.rollers=S.rollers.filter(r=>!uids.includes(r.uid));
  if(uids.includes(S.auxForUid))clearPendingDesign();
  fixListSelections();fixSelection();
}

/* ---------- transforms ----------
   Every plate of an object gets exactly the same offset, so holes that line up stay lined up
   however often the object is moved or turned. Positions are only cleaned of floating-point
   noise, never rounded: turning back or mirroring twice restores the start. */
const noNoise=v=>Math.round(v*1e6)/1e6;
export function objectBounds(plates){
  const b=bboxOf(plates.flatMap(worldOutline));
  return{...b,cx:(b.x0+b.x1)/2,cy:(b.y0+b.y1)/2,z0:Math.min(...plates.map(i=>i.z)),z1:Math.max(...plates.map(plateTop))};
}
// A jig is as thick as it will be printed.
function plateTop(i){return i.z+(i.isJig?stlThickness(i):i.thick);}
export function shiftPlates(plates,dx,dy,dz=0){
  plates.forEach(i=>{i.x=noNoise(i.x+dx);i.y=noNoise(i.y+dy);i.z=noNoise(i.z+dz);});
}
// Turn the object by deg. The centre of its bounding box stays where it is, whatever the angle.
export function turnObject(obj,deg){
  const plates=objectPlates(obj.id),{cx,cy}=objectBounds(plates);
  const quarter=deg%90===0,exact=v=>quarter?Math.round(v):v,c=exact(Math.cos(deg*D2R)),s=exact(Math.sin(deg*D2R));
  plates.forEach(i=>{[i.x,i.y]=[c*i.x-s*i.y,s*i.x+c*i.y];i.rot=normDeg(i.rot+deg);});
  const b=objectBounds(plates);
  shiftPlates(plates,cx-b.cx,cy-b.cy);
  obj.rot=normDeg((obj.rot||0)+deg);
}
// Mirror image, left to right, about the centre of the object: turns a left jig into a right one.
export function mirrorObject(obj){
  const plates=objectPlates(obj.id),{cx}=objectBounds(plates);
  plates.forEach(i=>{i.x=noNoise(2*cx-i.x);i.rot=normDeg(-i.rot);i.flip=!i.flip;});
  obj.rot=normDeg(-(obj.rot||0));
}
// Turn the object over to see its back: the mirror image with the stack upside down. It stays on
// the same lowest Z, and the order of plates at the same Z is reversed with it.
export function flipObject(obj){
  const plates=objectPlates(obj.id),{z0,z1}=objectBounds(plates);
  mirrorObject(obj);
  plates.forEach(i=>{i.z=noNoise(z0+z1-plateTop(i));});
  const blocks=layerBlocks();
  blocks.find(b=>b.objId===obj.id).plates.reverse();
  S.instances=flattenBlocks(blocks);
}
export function duplicateObject(obj){
  const copies=objectPlates(obj.id).map(i=>({...cloneJSON(i),uid:S.uidSeq++,objId:null}));
  objectPlates(obj.id).forEach((i,k)=>copyCoilsTo(i.uid,copies[k].uid));
  shiftPlates(copies,6,-6);
  S.instances.push(...copies);
  const copy=createObject(copies,t('object.025',{0:objectName(obj)}));
  copy.rot=obj.rot||0;
  selectObject(copy.id);
  return copy;
}

/* ---------- stack levels (height) ----------
   Plates of an object with their undersides or their tops flush lie on one level. Moving a level or
   a plate up or down sets every Z again: the levels rest on each other from the lowest Z of the
   object, free height between two levels (a spacer) keeps its place in the stack, and the layer
   order follows the height. */
const flush=(a,b)=>Math.abs(a-b)<0.01;
// The levels from bottom to top, each a list of plates.
export function stackLevels(plates){
  const levels=[];
  plates.slice().sort((a,b)=>a.z-b.z).forEach(i=>{
    const level=levels.find(l=>l.some(p=>flush(p.z,i.z)||flush(plateTop(p),plateTop(i))));
    if(level)level.push(i);else levels.push([i]);
  });
  return levels;
}
function levelSpan(plates){return{z0:Math.min(...plates.map(i=>i.z)),z1:Math.max(...plates.map(plateTop))};}
function levelGaps(levels){return levels.slice(1).map((l,k)=>Math.max(0,levelSpan(l).z0-levelSpan(levels[k]).z1));}
function setLevels(levels,gaps,z){
  levels.forEach((level,k)=>{
    const{z0,z1}=levelSpan(level);
    level.forEach(i=>{i.z=noNoise(i.z+z-z0);});
    z+=z1-z0+(gaps[k]||0);
  });
  const blocks=layerBlocks();
  blocks.find(b=>b.objId===levels[0][0].objId).plates=levels.flat();
  S.instances=flattenBlocks(blocks);
}
// Swap level k with the one above (step 1) or below (-1).
export function swapLevels(plates,k,step){
  const levels=stackLevels(plates),gaps=levelGaps(levels),{z0}=levelSpan(plates);
  moveLayer(levels,k,step);setLevels(levels,gaps,z0);
}
function platesOverlap(a,b){
  return polygonIntersectionLoops(worldOutline(a),worldOutline(b)).reduce((sum,l)=>sum+Math.abs(polyArea(l)),0)>0.1;
}
// Move one plate a level up or down. It joins the next level if there is room for it; otherwise it
// goes past the plates in its way: alone on its level it swaps places, else it gets its own level.
export function stepPlateLevel(inst,step){
  const plates=objectPlates(inst.objId),levels=stackLevels(plates),gaps=levelGaps(levels),{z0}=levelSpan(plates);
  const k=levels.findIndex(l=>l.includes(inst)),own=levels[k],next=levels[k+step],alone=own.length===1;
  if(alone&&!next)return;
  const blocked=!next||next.some(i=>platesOverlap(i,inst));
  if(alone&&blocked)moveLayer(levels,k,step);
  else{
    if(alone){levels.splice(k,1);gaps.splice(Math.min(k,k+step),1);}
    else own.splice(own.indexOf(inst),1);
    if(!blocked){inst.z=levelSpan(next).z0;next.push(inst);}
    else{
      const past=next?1:0,at=step>0?k+1+past:k-past;
      levels.splice(at,0,[inst]);gaps.splice(step>0?at-1:at,0,0);
    }
  }
  setLevels(levels,gaps,z0);
}
// Plate panel: which level the plate is on, and the buttons to change it.
export function levelFieldHTML(inst){
  const plates=objectPlates(inst.objId??null);
  if((inst.objId??null)===null||plates.length<2)return '';
  const levels=stackLevels(plates),k=levels.findIndex(l=>l.includes(inst)),alone=levels[k].length===1;
  const off=end=>alone&&k===end?' disabled':'';
  return '<div class="field" id="levelField"><label>'+t('object.036',{0:k+1,1:levels.length})+'</label><div class="grid2">'
    +'<button class="btn" id="levelUp"'+off(levels.length-1)+'>↑ '+t('object.034')+'</button>'
    +'<button class="btn" id="levelDown"'+off(0)+'>↓ '+t('object.035')+'</button></div></div>';
}
export function bindLevelField(inst){
  [['#levelUp',1],['#levelDown',-1]].forEach(([id,step])=>{
    const b=$(id);if(!b)return;
    b.onclick=()=>{
      pushHistory();stepPlateLevel(inst,step);refresh();
      const k=stackLevels(objectPlates(inst.objId)).findIndex(l=>l.includes(inst));
      toast(t('object.037',{0:plateLabel(inst),1:k+1,2:fmt(inst.z,1)}));
    };
  });
}

/* ---------- object panel (shown in place of the plate panel) ---------- */
export function plateLabel(inst){return inst.isJig?(inst.jigName||t('canvas.003')):t('canvas.028')+inst.srcId;}
// Row title. The rows are narrow: a long name is cut in front of its piece number ("My ji…-2"), never after it.
export function rowTitleHTML(label,group=''){
  const[,head,tail]=/^(.*?)(-\d+)?$/s.exec(label);
  return '<div class="lid" title="'+escapeHTML(label)+'"><span class="lhead">'+escapeHTML(head)+'</span>'+(tail?'<span>'+tail+'</span>':'')
    +(group?'<span class="lgroup">'+escapeHTML(group)+'</span>':'')+'</div>';
}// After a change of Z that does not render the panel again (the slider would lose the focus).
export function syncLevelField(inst){
  const el=$('#levelField');if(!el)return;
  el.outerHTML=levelFieldHTML(inst);bindLevelField(inst);
}

// The plates by level, top level first; the arrows of a level move all its plates.
function levelListHTML(plates){
  const levels=stackLevels(plates);
  const arrow=(dir,k,end,label)=>'<button class="btn" data-level-'+dir+'="'+k+'" aria-label="'+label+'" title="'+label+'"'+(k===end?' disabled':'')+'>'+(dir==='up'?'↑':'↓')+'</button>';
  const row=i=>'<div class="obj-plate"><button class="btn" data-obj-plate="'+i.uid+'">'+escapeHTML(plateLabel(i))+' <small>Z '+fmt(i.z,1)+'</small></button>'
    +'<button class="btn" data-obj-out="'+i.uid+'" aria-label="'+t('object.012')+'" title="'+t('object.012')+'">✕</button></div>';
  return levels.map((level,k)=>'<div class="obj-level"><span>'+t('object.031',{0:k+1})+'</span>'
    +(levels.length>1?arrow('up',k,levels.length-1,t('object.032'))+arrow('down',k,0,t('object.033')):'')+'</div>'
    +level.map(row).reverse().join('')).reverse().join('');
}
export function renderObjectPanel(obj){
  const plates=objectPlates(obj.id),b=objectBounds(plates),shown=plates.some(i=>i.visible);
  const loose=S.instances.filter(i=>(i.objId??null)===null);
  const name=escapeHTML(objectName(obj));
  $('#selBody').innerHTML=
    '<div class="sel-head"><span class="name">'+name+'</span><span class="thick-tag obj">'+t('object.006',{0:plates.length})+'</span>'
    +'<span class="dim">'+fmt(b.w,1)+' × '+fmt(b.h,1)+' × '+fmt(b.z1-b.z0,1)+' mm</span></div>'
    +noteHTML(t('object.024'))
    +'<div class="field"><label for="objName">'+t('object.005')+'</label><input type="text" id="objName" maxlength="40" value="'+name+'"></div>'
    +'<div class="slides">'
    +sliderFieldHTML('objX',t('object.007'),b.cx,-SLIDE_XY,SLIDE_XY,S.nudgeStep)
    +sliderFieldHTML('objY',t('object.008'),b.cy,-SLIDE_XY,SLIDE_XY,S.nudgeStep)
    +sliderFieldHTML('objZ',t('object.009'),b.z0,0,SLIDE_Z,S.nudgeStep)
    +sliderFieldHTML('objRot',t('canvas.034'),signedDeg(obj.rot||0),-180,180,1,fmtDeg)+'</div>'
    +'<div class="grid2">'
    +'<button class="btn" id="objRotL">⟲ −90°</button><button class="btn" id="objRotR">⟳ ＋90°</button>'
    +'<button class="btn" id="objMirror">'+t('object.010')+'</button>'
    +'<button class="btn" id="objFlip" title="'+t('object.030')+'">'+t('object.029')+'</button></div>'
    +'<div class="field"><label>'+t('object.011')+'</label><div class="obj-plates">'
    +levelListHTML(plates)
    +(loose.length?'<select id="objAdd" aria-label="'+t('object.013')+'"><option value="">'+t('object.013')+'</option>'
      +loose.map(i=>'<option value="'+i.uid+'">'+escapeHTML(plateLabel(i))+' ・ Z '+fmt(i.z,1)+'</option>').join('')+'</select>':'')
    +'</div></div>'
    +'<button class="btn" id="objToSet">'+t('object.016')+'</button>'
    +'<div class="grid2">'
    +'<button class="btn" id="objDup">'+t('canvas.040')+'</button>'
    +'<button class="btn" id="objVis">'+t(shown?'canvas.041':'canvas.042')+'</button>'
    +'<button class="btn" id="objUngroup">'+t('object.014')+'</button>'
    +'<button class="btn danger" id="objDel">'+t('object.015')+'</button></div>'
    +foldHTML('object',t('ui.more'),colorFieldHTML(plates)+nudgeHTML());
  // wire
  const act=(id,fn)=>{$(id).onclick=()=>{pushHistory();fn();refresh();};};
  $('#objName').addEventListener('change',e=>{pushHistory();obj.name=e.target.value.trim().slice(0,40)||t('object.002',{0:obj.id});refresh();});
  // Each change of a drag is made from where the object stood when it began, so that every plate gets the
  // same offset and a quarter turn stays exact; dragging back to the start puts the object back as it was.
  let start;
  const from=fn=>(v,first)=>{
    if(first)start={b:objectBounds(plates),rot:obj.rot||0,at:plates.map(i=>[i.x,i.y,i.z,i.rot])};
    else{plates.forEach((i,k)=>{[i.x,i.y,i.z,i.rot]=start.at[k];});obj.rot=start.rot;}
    fn(v,start);
  };
  bindSliderField('objX',()=>objectBounds(plates).cx,from((v,s)=>shiftPlates(plates,v-s.b.cx,0)),S.nudgeStep);
  bindSliderField('objY',()=>objectBounds(plates).cy,from((v,s)=>shiftPlates(plates,0,v-s.b.cy)),S.nudgeStep);
  bindSliderField('objZ',()=>objectBounds(plates).z0,from((v,s)=>shiftPlates(plates,0,0,v-s.b.z0)),S.nudgeStep);
  bindSliderField('objRot',()=>signedDeg(obj.rot||0),from((v,s)=>turnObject(obj,v-signedDeg(s.rot))),1,fmtDeg);
  act('#objRotL',()=>turnObject(obj,-90));
  act('#objRotR',()=>turnObject(obj,90));
  act('#objMirror',()=>mirrorObject(obj));
  act('#objFlip',()=>flipObject(obj));
  bindNudge();
  [['up',1],['down',-1]].forEach(([dir,step])=>$$('#selBody [data-level-'+dir+']').forEach(el=>el.onclick=()=>{
    const k=parseInt(el.getAttribute('data-level-'+dir));
    pushHistory();swapLevels(plates,k,step);refresh();toast(t('object.038',{0:k+1,1:k+1+step}));
  }));
  $$('#selBody [data-obj-plate]').forEach(el=>el.onclick=()=>{selectPlate(parseInt(el.dataset.objPlate));refresh();});
  $$('#selBody [data-obj-out]').forEach(el=>el.onclick=()=>{
    const inst=plates.find(i=>i.uid===parseInt(el.dataset.objOut));
    pushHistory();assignPlates([inst],null);refresh();toast(t('object.020',{0:plateLabel(inst)}));
  });
  if(loose.length)$('#objAdd').onchange=e=>{
    const inst=loose.find(i=>i.uid===parseInt(e.target.value));if(!inst)return;
    pushHistory();assignPlates([inst],obj.id);refresh();toast(t('object.019',{0:objectName(obj)}));
  };
  $('#objToSet').onclick=capturePiece;
  bindSwatches('#selBody',plates);
  act('#objDup',()=>{duplicateObject(obj);toast(t('object.023',{0:objectName(obj)}));});
  act('#objVis',()=>{plates.forEach(i=>{i.visible=!shown;});});
  act('#objUngroup',()=>{selectPlate(plates[plates.length-1].uid);assignPlates(plates,null);toast(t('object.021',{0:objectName(obj)}));});
  act('#objDel',()=>{removePlates(plates);toast(t('object.022',{0:objectName(obj),1:plates.length}));});
}
// Keep the position fields in step while the object is dragged.
export function syncObjectInputs(){
  const obj=selObj();if(!obj)return;
  const b=objectBounds(objectPlates(obj.id));
  syncSliderField('objX',b.cx);syncSliderField('objY',b.cy);
}

/* ---------- the object field of the plate panel ---------- */
export function objectFieldHTML(inst){
  const id=inst.objId??null;
  return '<div class="field"><label for="selObjField">'+t('object.001')+'</label><select id="selObjField">'
    +'<option value="">'+t('object.003')+'</option>'
    +S.objects.map(o=>'<option value="'+o.id+'"'+(o.id===id?' selected':'')+'>'+escapeHTML(objectName(o))+'</option>').join('')
    +'<option value="new">'+t('object.004')+'</option></select></div>';
}
export function bindObjectField(inst){
  $('#selObjField').onchange=e=>{
    const v=e.target.value;
    pushHistory();
    if(v==='new'){const obj=createObject([inst]);toast(t('object.018',{0:objectName(obj),1:1}));}
    else assignPlates([inst],v?parseInt(v):null);
    refresh();
  };
}

/* ---------- layers: a tree of objects and plates, top layer first ---------- */
export function moveLayer(list,i,step){const k=i+step;if(k<0||k>=list.length)return;[list[i],list[k]]=[list[k],list[i]];}
// Move a whole block, or a plate inside its object, one step up (1) or down (-1).
// Only plates at the same Z can change places: the height sets the rest (see layerBlocks).
export function stepLayer(blockIdx,uid,step){
  const blocks=layerBlocks(),plates=blocks[blockIdx].plates;
  if(uid===null)moveLayer(blocks,blockIdx,step);
  else moveLayer(plates,plates.findIndex(i=>i.uid===uid),step);
  S.instances=flattenBlocks(blocks);
}
export function renderLayers(){
  $('#layerCnt').textContent=S.instances.length?S.instances.length+t('canvas.047'):'';
  const list=$('#layerList');
  $('#layerFoot').hidden=!S.instances.length;
  if(!S.instances.length){list.innerHTML=noteHTML(t('canvas.048'));return;}
  const blocks=layerBlocks(),loose=blocks.filter(b=>b.objId===null).flatMap(b=>b.plates);
  // attrs "blockIdx" or "blockIdx,uid": what the arrow moves; zs: the heights of the list it moves in
  const buttons=(eye,shown,arrow,i,zs)=>
    '<button class="mini" data-eye="'+eye+'" aria-label="'+t('canvas.050')+'">'+(shown?'👁':'—')+'</button>'
    +'<button class="mini" data-up="'+arrow+'" aria-label="'+t('canvas.051')+'" '+(zs[i+1]!==zs[i]?'disabled style="opacity:.3"':'')+'>↑</button>'
    +'<button class="mini" data-down="'+arrow+'" aria-label="'+t('canvas.052')+'" '+(zs[i-1]!==zs[i]?'disabled style="opacity:.3"':'')+'>↓</button></div>';
  const plateRow=(inst,obj,arrow,i,zs)=>
    '<div class="layer'+(obj?' sub':'')+(inst.uid===S.selectedUid&&!selCoil()?' sel':'')+(inst.visible?'':' hidden-plate')+'" data-layer="'+inst.uid+'" role="button" tabindex="0">'
    +colorDotHTML(inst.uid,[inst])
    +'<div class="ltext">'+rowTitleHTML(plateLabel(inst),t(groupLabelKey(inst.group)))
    +'<div class="lmeta">Z '+fmt(inst.z,1)+' ・ '+cutHoles(inst.holes,inst.slots).length+' '+t('canvas.049')+'</div></div>'
    +'<span class="sp"></span><span class="thick-tag'+(inst.thick===3?' t3':'')+'">'+inst.thick+'mm</span>'
    +buttons(inst.uid,inst.visible,arrow,i,zs)+colorTrayHTML(inst.uid,[inst])+itemsHTML(inst)+(S.paste?'':coilRowsHTML(inst));
  const objectRow=(obj,plates,i,zs)=>{
    const b=objectBounds(plates),shown=plates.some(p=>p.visible);
    return '<div class="layer obj'+(obj.id===S.selectedObjId?' sel':'')+(shown?'':' hidden-plate')+'" data-object="'+obj.id+'" role="button" tabindex="0">'
      +colorDotHTML('o'+obj.id,plates)
      +'<div class="ltext">'+rowTitleHTML(objectName(obj))
      +'<div class="lmeta">'+fmt(b.w,1)+' × '+fmt(b.h,1)+' mm</div></div>'
      +'<span class="sp"></span><span class="thick-tag obj">'+t('object.006',{0:plates.length})+'</span>'
      +buttons('o'+obj.id,shown,i,i,zs)+colorTrayHTML('o'+obj.id,plates);
  };
  const blockZs=blocks.map(blockZ);
  list.innerHTML=blocks.map((block,i)=>{
    const obj=S.objects.find(o=>o.id===block.objId);
    if(!obj)return plateRow(block.plates[0],null,i,i,blockZs);
    return objectRow(obj,block.plates,i,blockZs)
      +block.plates.map((p,k)=>plateRow(p,obj,i+','+p.uid,k,block.plates.map(layerZ))).reverse().join('');
  }).reverse().join('')
    +(loose.length>1?'<button class="btn" id="groupLoose">'+t('object.017',{0:loose.length})+'</button>':'');
  // wire
  const rows=(attr,pick)=>$$('#layerList ['+attr+']').forEach(el=>el.onclick=e=>{
    if(e.target.closest('button'))return;
    const id=parseInt(el.getAttribute(attr));
    if(S.paste){ // copying: a row is a target; a phone goes back to the canvas, which shows the preview
      if(attr==='data-layer'){pasteClick(id);if(S.paste&&S.paste.over===id)pageDone('layers');}
      else toast(t('copy.onePlate'));
      return;
    }
    pick(id);refresh();
    if(pageDone('layers'))refitSelection();
  });
  rows('data-layer',selectPlate);rows('data-object',selectObject);rows('data-coil',pickCoilRow);
  bindColorDots();bindItems();
  $$('#layerList [data-eye]').forEach(b=>b.onclick=()=>{
    const v=b.dataset.eye,plates=v[0]==='o'?objectPlates(parseInt(v.slice(1))):S.instances.filter(i=>i.uid===parseInt(v));
    const shown=plates.some(i=>i.visible);
    pushHistory();plates.forEach(i=>{i.visible=!shown;});refresh();
  });
  const arrows=(attr,step)=>$$('#layerList ['+attr+']').forEach(b=>b.onclick=()=>{
    const[block,uid]=b.getAttribute(attr).split(',').map(Number);
    pushHistory();stepLayer(block,uid??null,step);refresh();
  });
  arrows('data-up',1);arrows('data-down',-1);
  if(loose.length>1)$('#groupLoose').onclick=()=>{
    pushHistory();
    const obj=createObject(loose);selectObject(obj.id);refresh();
    toast(t('object.018',{0:objectName(obj),1:loose.length}));
  };
}

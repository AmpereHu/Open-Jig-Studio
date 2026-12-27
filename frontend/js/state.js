// Open Jig Studio — shared state, geometry helpers, history, instance factory.
// All mutable app state lives on S so modules share live values without circular-binding issues.
import { PLATES } from './data/plates.js';
import { tableFrom } from './spring-specs.js';
import { cleanCorner } from './corner-specs.js';
import { trackFrom } from './corner-track.js';

export const S = {
  locale: 'zh-TW',
  toastTimer: null,
  instances: [],
  selectedUid: null,
  uidSeq: 1,
  auxLines: [],         // jig-design guide lines, plate-local mm
  auxSeq: 1,
  selectedAuxId: null,
  auxForUid: null,
  auxNode: null,        // picked point of a guide line: {id: line id, idx}
  penDraft: null,       // curve being drawn with the pen, see guide-lines.js
  springSlots: [],      // pending spring slots (plate-local mm), target = auxForUid
  springSeq: 1,
  selectedSpringId: null,
  cutouts: [],          // pending polygon cutouts {id,pts}, plate-local mm
  cutoutSeq: 1,
  selectedCutoutId: null,
  cutoutPicking: false,
  cutoutDraft: [],      // in-progress polygon points
  marks: [],            // pending machining marks: chamfer notes {id,type,x,y,dia:null} and drill holes, see drillHoles() in slots.js
  markSeq: 1,
  selectedMarkId: null,
  objects: [],          // assemblies {id,name}; a plate belongs to one via inst.objId
  objSeq: 1,
  selectedObjId: null,  // a whole object is selected (then selectedUid is null)
  jigSet: {name:'',pieces:[]}, // multi-piece jig set
  groups: [],           // objects and plates picked and moved as one {id,name,rot}, see groups.js
  grpSeq: 1,
  selectedGroupId: null, // a whole group is selected (then the other two are null)
  rollers: [],
  rollerSeq: 1,
  selectedRollerId: null,
  brakes: [],           // sponges under the plates, see brake-shape.js
  brakeSeq: 1,
  selectedBrakeId: null,
  rollerSize: 19,
  rollerHover: null,
  measures: [],
  measureSeq: 1,
  selectedMeasureId: null,
  measureDraft: [],
  measureHover: null,
  chassisDrills: [],    // new screw holes planned in the chassis {id,x,y,d,mirror,chassis}, see clear3d.js
  chassisDrillSeq: 1,
  selectedChassisDrillId: null,
  clear: null,          // 3D view: cutting a plate to fit a recess of the chassis (clear3d.js); not saved
  pocket: null,         // 3D view: a pocket jig being made or changed (pocket3d.js); not saved
  motions: [],          // plates or objects that turn, slide or tip against springs in the 3D view, see motion.js
  motionSeq: 1,
  selectedMotionId: null,
  coils: [],            // springs on the plates {id,spec,uid,x,y,deg,len,moving,motion}, see coils.js
  screws: [],           // screws that join plates {id,kind,head,holes,len}, see screws.js
  screwSeq: 1,
  selectedScrewId: null,
  coilSeq: 1,
  selectedCoilId: null, // read it with selCoil()
  motionAsk: null,      // what the next tap on the 2D board gives the motion, 'pivot' or 'coil'; not saved
  motionHover: null,    // the hole under the pointer meanwhile (board coordinates)
  motionSpeed: 0.1,     // the movement is shown this fast; a setting
  springTable: null,    // {coils, oils}: the values of the springs and greases of this design (spring-specs.js)
  springMine: null,     // what the user changed in them, kept in this browser (spring-dialog.js)
  corner: cleanCorner(null), // what the cornering simulation was given: weights, speed, tyres (corner-specs.js); the faces of the rollers are theirs
  track: trackFrom('single'), // the track of that simulation (corner-track.js): not part of the design, a file of its own
  pieceSeq: 1,
  projectMeta: {name:'',createdAt:null,modifiedAt:null,notes:''},
  tool: 'move',
  snapOn: true,
  frameOn: true,
  libPick: null,        // narrow screens: id of the plate that ＋ 加入 of the plate row adds (canvas2d.js libPickId()); not saved
  chassis: null,        // imported chassis reference (chassis.js); kept in this browser, not in projects
  chassisBase: null,    // {data, parts, depth, holeZ, slotZ, axles, pack} as imported or loaded, in its own coordinates; parts: the 3D model (chassis-mesh.js), [] when it was too large to store; axles: [{y, z, part}] of the tyres (chassis-tires.js), [] when unknown; pack: a built-in chassis {id, version, name, license, over}, else null
  chassisCuts: [],      // plane cuts of that model (chassis-cut.js)
  chassisSeats: [],     // the sections that the pieces of a sawn chassis go to, as chosen (chassis-saw.js); kept with the chassis
  chassisPart: null,    // the same, as the cuts leave it
  chassisPos: {x:0,y:0,z:0,rot:0}, // its place: S.chassis is chassisPart.data moved there
  chassisOn: true,
  chassisError: null,   // {key, params} of the last failed chassis import, shown in its panel
  chassisHidden: new Set(), // ids of the parts of the 3D model that are not shown
  chassisPacks: [],     // the built-in chassis on offer: entries of index.json (chassis-pack.js)
  chassisLoading: null, // id of the built-in chassis being loaded
  chassisTires: null,   // tyre settings (chassis-tires.js tireSettings()), set by initChassis(); kept with the chassis
  chassisDetail: true,  // 2D: draw the height bands and lines of a chassis with a 3D model (chassis-relief.js); kept with the chassis
  reliefCache: null,    // {part, paths}: those of S.chassisPart as Path2D in chassis mm; paths null until worked out or without triangles
  align: null,          // lining the selected plate up with the chassis (align-panel.js); not saved
  glRollers: true,      // the 3D view shows the rollers of the test fit; a setting
  glScrews: true,       // … and the screws, which the screw tool always shows; a setting
  glBox: true,          // … and the inspection box; a setting
  glTree: true,         // the tree of the 3D view is open (not on a narrow screen, see treeShown()); a setting
  glProps: true,        // the panel of the picked item there is open, not folded to its name; a setting
  treeOpen: new Map(),  // its branches the user opened or closed: key of the row -> open; not saved
  glShow: 'jig',        // what the 3D view shows: 'jig' as printed, 'cut' the carbon plates (GL_SHOW); a setting
  loopFace: 'full',     // design tool: what a new outline loop follows: the outline of the 'full' height, or the section at the 'top' or 'bottom' face; a setting
  loopZ: null,          // that face's height for the selected plate (guide-lines.js loopHeight()); not saved
  loopPreview: null,    // the section at that height, drawn while choosing; not saved
  chassisPick: new Set(), // drill tool: indices of the chassis holes ticked in its list (slots.js)
  chassisHover: null,   // index of the chassis hole whose row is under the pointer
  undoStack: [],
  redoStack: [],
  view: {scale:3.2,ox:0,oy:0},
  snapPoint: null,
  weavePattern: null,
  drag: null,
  pinch: null,
  nudgeStep: 0.5,
  cutDir: 'right',
  drillNext: {dia:2,mirror:true}, // a new drill item starts with what the last one was set to
  pages: [],            // compact screens: names of the open pages, the canvas is below them (pages.js); not saved
  openingKind: null,    // 'spring' | 'cutout' | 'mark': the kind of opening added or picked last
  holeDeleting: false,  // a click on the plate deletes a hole or slot of it
  holeDelHover: null,   // {kind:'hole'|'slot', idx} under the pointer while deleting
  colorFor: null,       // layer row whose colour swatches are open: plate uid or 'o' + object id, as a string
  pick: null,           // items picked to copy: {uid, keys, sig}, see plate-items.js
  paste: null,          // copying the picked items onto other plates: {place, over: uid of the previewed plate}
  itemHover: null,      // key of the item under the pointer, on the canvas or in the layer list
  refLine: null,
  removeSign: 1,
  refForUid: null,
  cutMode: 'design',
  datumHole: null,
  holePick: [],
  exportPick: new Set(),   // STL export dialog: uids of the ticked plates
  exportErrors: new Map(), // uid -> why the last export of that plate failed
  dragDepth: 0,
  gl: null,
  currentTheme: 'slate',
  openFolds: {},        // id of a folded block in a panel that is rendered again and again -> is it open
  modalOpen: null,      // overlay element of the open modal dialog (disclaimer, about), else null
  modalLastFocus: null,
};
// Late-bound callbacks registered by feature modules (avoids import cycles at evaluation time).
// undoDraft: take back one step of something still being drawn; false when there is nothing to take back.
export const hooks = { refresh: ()=>{}, localeChange: ()=>{}, undoDraft: ()=>false };
// Group values are stored data (project files); display via groupLabelKey().
export const GROUP_KEYS = { '前':'group.front', '後':'group.rear', '側':'group.side', '其他':'group.other' };
export function groupLabelKey(g){ return GROUP_KEYS[g] || 'group.other'; }
// Screen classes, the same conditions as the media queries in css/app.css.
// NARROW: one panel at a time, opened from the bottom bar. PANEL_BESIDE: it opens beside the canvas
// instead of below it. COMPACT: a phone, where pages take the place of the panels (js/pages.js).
export const NARROW=matchMedia('(max-width:1020px)');
export const PANEL_BESIDE=matchMedia('(min-width:700px) and (max-width:1020px)');
export const COMPACT=matchMedia('(max-width:699px),(max-width:1020px) and (max-height:520px)');
export const $ = s => document.querySelector(s);
export const $$ = s => Array.from(document.querySelectorAll(s));
// Round to d decimals (default 2) and format.
export const fmt = (n,d=2) => { const f=10**d; return (Math.round(n*f)/f).toFixed(d); };
// True when a key event comes from a text field, so global shortcuts must not fire.
export function isTypingTarget(el){return !!el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.isContentEditable);}
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// HTML builders for the panels, so locale strings stay plain text (check.py rejects tags in them).
export const noteHTML=text=>'<p class="note">'+text+'</p>';
export const statHTML=(label,value,cls='jig-stat',attrs='')=>'<div class="'+cls+'"'+attrs+'><div class="k">'+label+'</div><div class="v">'+value+'</div></div>';
// A block of rarely used fields, closed until the user opens it; S.openFolds keeps it open across renders.
export const foldHTML=(id,label,body)=>'<details class="fold" data-fold="'+id+'"'+(S.openFolds[id]?' open':'')+'><summary>'+label+'</summary>'+body+'</details>';
export const D2R=Math.PI/180;
// Angles in degrees: stored as 0 <= v < 360 without floating-point noise, shown with at most two decimals.
export const normDeg=v=>(Math.round((((v%360)+360)%360)*1e6)/1e6)%360;
export const fmtDeg=v=>String(Math.round(v*100)/100);
// The same angle as -180 < v <= 180, as the rotation fields show it: a small turn either way stays near 0.
export const signedDeg=v=>{const d=normDeg(v);return d>180?d-360:d;};
// Regulation frame every assembled jig must fit in, mm (width × length), centred on the origin.
export const FRAME_W=105,FRAME_H=165;
// Thicknesses the carbon plates come in, mm; anything else in a file counts as the first.
export const PLATE_THICKS=[1.5,2,3];
export const plateThick=v=>PLATE_THICKS.includes(Number(v))?Number(v):PLATE_THICKS[0];

export function toast(msg,ms=2600){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(S.toastTimer);S.toastTimer=setTimeout(()=>el.classList.remove('show'),ms);}

/* ---------- modal dialogs ---------- */
// One at a time. While one is open everything else on the page is inert (no focus, no clicks),
// and S.modalOpen holds back the page-wide shortcuts and file drops.
function setBackgroundInert(overlay,on){
  Array.from(document.body.children).forEach(el=>{
    if(el===overlay||el.id==='toast'||el.tagName==='SCRIPT')return;
    el.inert=on||el.hasAttribute('data-covered'); // a page of the phone may still cover it (pages.js)
  });
}
export function openModal(overlay,focusEl){
  S.modalLastFocus=document.activeElement;
  overlay.classList.add('open');
  overlay.querySelector('.disc-body').scrollTop=0; // the browser keeps the position of the last visit
  setBackgroundInert(overlay,true);
  S.modalOpen=overlay;
  focusEl.focus();
}
export function closeModal(overlay){
  overlay.classList.remove('open');
  setBackgroundInert(overlay,false);
  S.modalOpen=null;
  if(S.modalLastFocus&&S.modalLastFocus.focus)S.modalLastFocus.focus();
}
// Wires a dialog that may always be dismissed: its opener (or openers), the close button, Esc and a
// click on the backdrop. onOpen fills in the content before it shows and may return the element to focus.
export function bindModal(opener,overlay,closeBtn,onOpen){
  [opener].flat().forEach(b=>{b.onclick=()=>{const focusEl=onOpen&&onOpen();openModal(overlay,focusEl||closeBtn);};});
  closeBtn.onclick=()=>closeModal(overlay);
  overlay.addEventListener('click',e=>{if(e.target===overlay)closeModal(overlay);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&S.modalOpen===overlay)closeModal(overlay);});
}

/* ---------- geometry helpers ---------- */
export function plateById(id){return PLATES.find(p=>String(p.id)===String(id));}
// Returns an i18n key; display via t(category(p)).
export function category(p){ if(p.w>=90) return 'category.wide'; if(p.h<=8) return 'category.long'; if(p.w<50) return 'category.small'; return 'category.medium'; }
export function polyArea(pts){let a=0;for(let i=0;i<pts.length;i++){const [x1,y1]=pts[i],[x2,y2]=pts[(i+1)%pts.length];a+=x1*y2-x2*y1;}return a/2;}
export function bboxOf(pts){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const[x,y]of pts){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}return{x0,y0,x1,y1,w:x1-x0,h:y1-y0};}
export function pointInPoly(x,y,pts){let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const[xi,yi]=pts[i],[xj,yj]=pts[j];if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi))inside=!inside;}return inside;}
export function centroid(pts){let x=0,y=0;pts.forEach(p=>{x+=p[0];y+=p[1];});return[x/pts.length,y/pts.length];}

/* ---------- history (undo/redo snapshots) ---------- */
/* Every design collection: its list, id counter and selected id on S, and the keys it uses in a
   project file. Undo snapshots, the project file and clearPendingDesign() all walk this table, so
   a collection is added in one place. pending: belongs to the plate being designed (S.auxForUid)
   and is discarded with it. */
export const DESIGN_LISTS=[
  {key:'instances',seq:'uidSeq',sel:'selectedUid',id:'uid',file:'instances',selFile:'selectedUid'},
  {key:'objects',seq:'objSeq',sel:'selectedObjId',id:'id',file:'objects',selFile:'selectedObjId'},
  {key:'groups',seq:'grpSeq',sel:'selectedGroupId',id:'id',file:'groups',selFile:'selectedGroupId'},
  {key:'auxLines',seq:'auxSeq',sel:'selectedAuxId',id:'id',file:'auxLines',selFile:'selectedAuxId',pending:true},
  {key:'springSlots',seq:'springSeq',sel:'selectedSpringId',id:'id',file:'springSlots',selFile:'selectedSpringId',pending:true},
  {key:'cutouts',seq:'cutoutSeq',sel:'selectedCutoutId',id:'id',file:'cutouts',selFile:'selectedCutoutId',pending:true},
  // "machines" is the project-file name of the machining marks; keep it so saved files stay readable
  {key:'marks',seq:'markSeq',sel:'selectedMarkId',id:'id',file:'machines',selFile:'selectedMachineId',pending:true},
  {key:'rollers',seq:'rollerSeq',sel:'selectedRollerId',id:'id',file:'rollers',selFile:'selectedRollerId'},
  {key:'chassisDrills',seq:'chassisDrillSeq',sel:'selectedChassisDrillId',id:'id',file:'chassisDrills',selFile:'selectedChassisDrillId'},
  {key:'measures',seq:'measureSeq',sel:'selectedMeasureId',id:'id',file:'measures',selFile:'selectedMeasureId'},
  {key:'motions',seq:'motionSeq',sel:'selectedMotionId',id:'id',file:'motions',selFile:'selectedMotionId'},
  {key:'coils',seq:'coilSeq',sel:'selectedCoilId',id:'id',file:'coils',selFile:'selectedCoilId'},
  {key:'brakes',seq:'brakeSeq',sel:'selectedBrakeId',id:'id',file:'brakes',selFile:'selectedBrakeId'},
  {key:'screws',seq:'screwSeq',sel:'selectedScrewId',id:'id',file:'screws',selFile:'selectedScrewId'},
];
export function nextDesignId(list,idKey='id'){return list.reduce((m,x)=>Math.max(m,x[idKey]||0),0)+1;}
// Load every collection from src (state keys); ids continue after the largest one present.
export function assignDesignLists(src){
  DESIGN_LISTS.forEach(d=>{
    const list=Array.isArray(src[d.key])?src[d.key]:[];
    S[d.key]=list;S[d.seq]=src[d.seq]||nextDesignId(list,d.id);S[d.sel]=src[d.sel]??null;
  });
  if(src.springMine!==undefined)S.springMine=src.springMine; // from an undo step only
  S.springTable=src.springTable||tableFrom(S.springMine);
  S.corner=cleanCorner(src.corner);
  S.auxForUid=src.auxForUid??null;
  S.jigSet=src.jigSet&&Array.isArray(src.jigSet.pieces)?src.jigSet:{name:'',pieces:[]};
  S.pieceSeq=src.pieceSeq||nextDesignId(S.jigSet.pieces);
  S.penDraft=null;S.auxNode=null;S.cutoutPicking=false;S.cutoutDraft=[];S.measureDraft=[];S.measureHover=null;S.rollerHover=null;
  fixSelection();
}
// Drop objects and groups that lost their last plate, then keep exactly one valid selection: a group, an object, or
// else a plate (the last one by default).
export function fixSelection(){
  S.objects=S.objects.filter(o=>S.instances.some(i=>i.objId===o.id));
  S.groups=S.groups.filter(g=>groupPlates(g.id).length);
  if(!S.groups.some(g=>g.id===S.selectedGroupId))S.selectedGroupId=null;
  if(S.selectedGroupId!==null){S.selectedUid=S.selectedObjId=null;return;}
  if(!S.objects.some(o=>o.id===S.selectedObjId))S.selectedObjId=null;
  if(S.selectedObjId!==null){S.selectedUid=null;return;}
  if(!S.instances.some(i=>i.uid===S.selectedUid))S.selectedUid=S.instances.length?S.instances[S.instances.length-1].uid:null;
}
// After items were removed from a list, move a now-missing selection to a remaining item (the last) or to null.
export function fixListSelections(){
  DESIGN_LISTS.forEach(d=>{
    if(d.key==='instances'||d.key==='objects'||['groups','coils','screws','brakes'].includes(d.key))return; // no other one is picked instead
    if(S[d.sel]!==null&&!S[d.key].some(x=>x[d.id]===S[d.sel]))S[d.sel]=S[d.key].length?S[d.key][S[d.key].length-1][d.id]:null;
  });
}
// Drop the pending design (guide lines, springs, cutouts, marks) and point it at forUid.
export function clearPendingDesign(forUid=null){
  DESIGN_LISTS.forEach(d=>{if(d.pending){S[d.key]=[];S[d.sel]=null;}});
  S.auxForUid=forUid;S.cutoutPicking=false;S.cutoutDraft=[];
}
export function snapshot(){
  const o={auxForUid:S.auxForUid,jigSet:S.jigSet,pieceSeq:S.pieceSeq,springTable:S.springTable,springMine:S.springMine,corner:S.corner};
  DESIGN_LISTS.forEach(d=>{o[d.key]=S[d.key];o[d.seq]=S[d.seq];o[d.sel]=S[d.sel];});
  return JSON.stringify(o);
}
export function pushHistory(){S.undoStack.push(snapshot());if(S.undoStack.length>60)S.undoStack.shift();S.redoStack=[];syncUndoBtns();}
export function restore(json){assignDesignLists(JSON.parse(json));hooks.refresh();}
export function syncUndoBtns(){$('#detailUndo').disabled=$('#undoBtn').disabled=!S.undoStack.length&&!(S.penDraft&&S.penDraft.pts.length);$('#redoBtn').disabled=!S.redoStack.length;$$('[data-do]').forEach(b=>{b.disabled=$('#'+b.dataset.do+'Btn').disabled;});}

// opts.geom supplies the geometry (outline/holes/slots/curves) instead of the library plate srcId,
// e.g. for a saved jig-set piece whose srcId may name a plate this build does not have.
export function makeInstance(srcId,opts={}){
  const p=opts.geom||plateById(srcId);
  if(!p)throw new Error('unknown plate '+srcId);
  return {uid:S.uidSeq++,srcId:String(srcId),objId:opts.objId??null,
    outline:JSON.parse(JSON.stringify(p.outline)),
    holes:JSON.parse(JSON.stringify(p.holes||[])),
    slots:JSON.parse(JSON.stringify(p.slots||[])),
    curves:JSON.parse(JSON.stringify(p.curves||[])),
    cuts:JSON.parse(JSON.stringify(p.cuts||[])), // lines the plate was cut along, a record for copying (plate-items.js)
    drilled:JSON.parse(JSON.stringify(p.drilled||[])), // holes the drill tool made, [x, y, r] as in holes: drill guides in the jig (jig-hold.js); a fourth number is the radius of the chassis hole drilled through it
    diff:null, // the cut that fits the chassis, while it can be changed (diff.js)
    template:p.template||null, // the jig is a template: 1 or -1, the face that lies against the chassis (jig-template.js)
    ...(p.pocket?{pocket:JSON.parse(JSON.stringify(p.pocket))}:{}), // only a pocket jig has it: the jig follows the chassis in steps (jig-pocket.js)
    color:opts.color||null, // key of PLATE_COLORS, null: theme colour
    x:opts.x||0,y:opts.y||0,rot:opts.rot||0,flip:!!opts.flip,
    thick:opts.thick||1.5,z:opts.z||0,group:opts.group||'其他',visible:true,isJig:!!opts.isJig,jigName:opts.jigName||'',
    machiningNotes:opts.machiningNotes?JSON.parse(JSON.stringify(opts.machiningNotes)):[]};
}
/* Selection: one plate (sel()), one whole object (selObj()) or one whole group (selGroup()), never two of them.
   pickedPlates() are the plates of it, whichever it is. */
export function sel(){return S.instances.find(i=>i.uid===S.selectedUid)||null;}
export function selObj(){return S.objects.find(o=>o.id===S.selectedObjId)||null;}
export function selGroup(){return S.groups.find(g=>g.id===S.selectedGroupId)||null;}
export function selectPlate(uid){S.selectedUid=uid;S.selectedObjId=S.selectedGroupId=S.selectedCoilId=null;}
export function selectObject(id){S.selectedObjId=id;S.selectedUid=S.selectedGroupId=S.selectedCoilId=null;}
export function selectGroup(id){S.selectedGroupId=id;S.selectedUid=S.selectedObjId=S.selectedCoilId=null;}
// A spring is picked together with its plate; without that it is not.
export function selCoil(){const q=S.coils.find(c=>c.id===S.selectedCoilId);return q&&q.uid===S.selectedUid?q:null;}
export function selectCoil(id){
  const q=S.coils.find(c=>c.id===id);if(!q)return;
  selectPlate(q.uid);S.selectedCoilId=id;S.pick=S.paste=null;if(q.motion!==null)S.selectedMotionId=q.motion;
}
export function objectPlates(id){return S.instances.filter(i=>i.objId===id);}
// The group of a plate, its own or that of its object: an id or null.
export function grpOf(inst,objects=S.objects){return((inst.objId??null)===null?inst:objects.find(o=>o.id===inst.objId))?.grpId??null;}
export function groupPlates(id){return S.instances.filter(i=>grpOf(i)===id);}
export function pickedPlates(){return S.selectedGroupId!==null?groupPlates(S.selectedGroupId):S.selectedObjId!==null?objectPlates(S.selectedObjId):S.instances.filter(i=>i.uid===S.selectedUid);}
// The plate is selected, by itself or through its object.
export function isPicked(inst){return inst.uid===S.selectedUid||(S.selectedObjId!==null&&inst.objId===S.selectedObjId)||(S.selectedGroupId!==null&&grpOf(inst)===S.selectedGroupId);}
export function xform(inst,pt){ // local -> world
  let[x,y]=pt; if(inst.flip)x=-x;
  const c=Math.cos(inst.rot*D2R),s=Math.sin(inst.rot*D2R);
  return [inst.x+x*c-y*s, inst.y+x*s+y*c];
}
export function invXform(inst,pt){ // world -> local
  const dx=pt[0]-inst.x,dy=pt[1]-inst.y;
  const c=Math.cos(-inst.rot*D2R),s=Math.sin(-inst.rot*D2R);
  let x=dx*c-dy*s, y=dx*s+dy*c; if(inst.flip)x=-x;
  return [x,y];
}
export function worldOutline(inst){return inst.outline.map(p=>xform(inst,p));}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initHistoryButtons(){
  $('#undoBtn').onclick=()=>{if(hooks.undoDraft()||!S.undoStack.length)return;S.redoStack.push(snapshot());restore(S.undoStack.pop());syncUndoBtns();};
  $('#redoBtn').onclick=()=>{if(!S.redoStack.length)return;S.undoStack.push(snapshot());restore(S.redoStack.pop());syncUndoBtns();};
}

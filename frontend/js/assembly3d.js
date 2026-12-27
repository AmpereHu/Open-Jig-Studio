// Open Jig Studio — a sawn chassis put together again in the 3D view: which section each piece goes to, trying out how far
// the sections slide, and the shafts and springs between them. It is a part of the panel of the chassis cuts (move3d.js);
// what the pieces are is worked out in chassis-saw.js and flex-car.js. The shafts also show in the cornering simulation.
import { CV } from './app.js';
import { refresh } from './canvas2d.js';
import { SAW_SEATS, chooseSeat, splitsOf } from './chassis-saw.js';
import { chassisHasModel, chassisShown, packText, storeChassis, worldToChassis } from './chassis.js';
import { carAxes } from './corner-car.js';
import { openCorner } from './corner-panel.js';
import { CORNER_LIMITS, cleanCorner } from './corner-specs.js';
import { FLEX_ENDS, flexFacts, flexSplit, sawnPieces } from './flex-car.js';
import { t } from './i18n.js';
import { coilGeometry } from './motion3d.js';
import { changeCuts, cuttingPane3D, setMark, syncMove3D } from './move3d.js';
import { $, $$, D2R, S, clamp, escapeHTML, fmt, pushHistory } from './state.js';
import { applyExplode } from './view3d.js';

const TRY_MOST=6,SHAFT=1,WASHER=2.6; // mm: how far a section can be tried; the radius of a shaft and of what holds its spring
export const SEAT_COLORS={front:'#5b93d6',mid:null,rear:'#d3924b',off:'#d9534f'};
// The sections show in colour once something was done about them: a chassis in parts is not painted just for being one.
export function seatTint(){return splitsOf(S.chassisCuts).length>0||S.chassisSeats.length>0||S.corner.flex.on;}

/* ---------- shafts and springs ---------- */
// The meshes, or [] unless the chassis is sawn and has its springs on. A spring stands on its section and is held down by a
// washer on the shaft, which belongs to the middle; or it is on a post of the middle, in a hole of the section: it is drawn through
// the material around it then, and the washer is below.
export function shaftMeshes(){
  const axes=carAxes(),facts=S.corner.flex.on&&axes&&sawnPieces(axes)?flexFacts(axes):null;if(!facts)return[];
  const steel=()=>new THREE.MeshStandardMaterial({color:'#c3c8cf',roughness:0.3,metalness:0.75}),out=[];
  FLEX_ENDS.forEach((end,k)=>{
    const{springs:s,shafts}=facts.ends[end],spec={...s.spec,free:s.free,solid:s.solid};
    shafts.spots.forEach(({p,low,top:face,roof})=>{
      const top=shafts.inside?roof-s.len:face,z1=shafts.inside?roof+1:top+s.len+1.5,add=(geo,material,z,more)=>{const m=new THREE.Mesh(geo,material);m.position.set(p[0],p[1],z);m.castShadow=true;m.userData={kind:'shaft',sec:-1,...more};out.push(m);return m;};
      add(new THREE.CylinderGeometry(SHAFT,SHAFT,z1-low+1,16).rotateX(Math.PI/2),steel(),(z1+low-1)/2);add(new THREE.CylinderGeometry(WASHER,WASHER,0.8,24).rotateX(Math.PI/2),steel(),shafts.inside?low-0.4:top+s.len+0.4);
      const coil=add(coilGeometry(spec),new THREE.MeshStandardMaterial({color:s.spec.color,roughness:0.35,metalness:0.7}),0,{end:k,top,len:s.len,free:s.free});coil.rotation.y=-Math.PI/2;if(shafts.inside){coil.material.depthTest=false;coil.material.transparent=true;coil.renderOrder=4;coil.castShadow=false;}poseShaft(coil,0);
    });
  });
  return out;
}
// up: how far its section is up, mm
export function poseShaft(mesh,up){const{len,free,top}=mesh.userData,l=Math.max(0.5,len-up);mesh.scale.x=l/free;mesh.position.z=top+up+l/2;}

/* ---------- trying it out ---------- */
export function forgetTry(){if(S.gl)S.gl.lift=null;}
// For the 3D view: how far this mesh is up while a section is tried, mm.
let tried={by:null,facts:null};
export function triedUp(mesh){
  const lift=S.gl.lift;if(!lift||!cuttingPane3D())return 0;
  if(tried.by!==S.gl.meshes){const axes=carAxes();tried={by:S.gl.meshes,axes,facts:axes&&flexFacts(axes)};}
  const d=mesh.userData,{axes,facts}=tried;if(!facts)return 0;
  if(d.kind==='shaft'){if(d.end!==undefined)poseShaft(mesh,lift[FLEX_ENDS[d.end]]);return 0;}
  const seat=d.kind==='chassis'?d.tire?axes.ahead(d.at)>0?'front':'rear':d.seat:facts.seats.get(d.uid);
  return lift[seat]||0;
}
// Pieces that are thrown away show only while the cuts are set; the shafts, only with everything put together.
export function pieceSeen({userData:d},apart){return d.kind==='chassis'?d.seat!=='off'||cuttingPane3D():!apart;}
function markClash(){
  const lift=S.gl.lift,axes=carAxes(),pts=lift&&axes&&cuttingPane3D()?sawnFacts(axes).flatMap(({end,slide})=>slide.gaps.filter(g=>g[0]<=lift[end]+0.01).slice(0,3000).map(([,x,y,z])=>new THREE.Vector3(x,y,z+lift[end]+0.1))):[];
  if(!pts.length){setMark('clash',null);return;}
  const mark=new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts),new THREE.PointsMaterial({color:new THREE.Color(CV.remove),size:4,sizeAttenuation:false,depthTest:false})),{x,y,z,rot}=S.chassisPos;
  mark.renderOrder=6;mark.position.set(x,y,z);mark.rotation.z=rot*D2R;setMark('clash',mark);
}
const sawnFacts=axes=>{const f=flexFacts(axes);return FLEX_ENDS.map(end=>({end,slide:f.ends[end].slide,...f.ends[end]}));};

/* ---------- the panel ---------- */
const pieceKey=q=>q.part.id+':'+q.sides;
export function pieceName(q){return(packText(q.part.name)||t('fit.chassis'))+(q.whole?'':' '+q.no);}
function roomHTML(end,{slide}){
  const name=t('flex.'+end),r=slide.room,want=S.corner.flex[end].travel,on=S.corner.flex.on;
  if(r===null)return'<p class="note">'+t('saw.free',{0:name})+'</p>';
  if(r<0.3)return'<p class="note bad">'+t('saw.stuck',{0:name})+'</p>';
  return'<p class="note'+(on&&want>r+0.05?' bad':'')+'">'+t(on&&want>r+0.05?'saw.short':'saw.room',{0:name,1:fmt(r,1),2:fmt(want,1)})+'</p>';
}
const shaftField=(end,k,label,value,own,[lo,hi])=>'<div class="field"><label for="saw'+k+'-'+end+'">'+label+(own?'':' <span class="origin estimate">'+t('saw.auto')+'</span>')+'</label><input type="number" id="saw'+k+'-'+end+'" step="any" min="'+lo+'" max="'+hi+'" value="'+Math.round(value*10)/10+'"></div>';
function shaftHTML({end,shafts:q,springs}){
  const need=['section','middle'].filter(k=>!q.holds[k]),both=need.length===2,own=S.corner.flex[end];
  return'<div class="grid2">'+shaftField(end,'X',t('saw.shaftX'),q.x,own.shaftX!==null,CORNER_LIMITS.shaftX)+shaftField(end,'Y',t('saw.shaftY'),q.y,own.shaftY!==null,CORNER_LIMITS.shaftY)+'</div>'
    +(need.length?'<p class="note bad">'+t(both?'saw.holdsNone':'saw.holdsNot',{0:t(need[0]==='section'?'flex.'+end:'flex.mid')})+'</p>':'<p class="note">'+t(q.inside?'saw.postLong':'saw.shaftLong',{0:fmt(q.long,0),1:fmt(springs.spec.od,1),2:fmt(q.deep,1)})+'</p>'+(q.through?'<p class="note bad">'+t('saw.through',{0:fmt(q.deep,1)})+'</p>':''));
}
const sawHelp=()=>'<details class="help" id="sawHelp"'+(S.gl.sawHelp?' open':'')+'><summary>'+t('saw.help')+'</summary><ol>'+[1,2,3,4,5,6,7].map(k=>'<li>'+t('saw.help'+k)+'</li>').join('')+'</ol></details>';
export function renderAssembly(){
  const box=$('#glAssembly'),axes=carAxes();if(!box)return;
  if(!chassisHasModel()||!chassisShown()){box.innerHTML='';return;}
  const pieces=sawnPieces(axes),lift=S.gl.lift,held=box.contains(document.activeElement)?document.activeElement.id:'';let html='';
  if(!axes)html=pieces?'<p class="note bad">'+t('saw.noAxles')+'</p>':'';
  else if(!pieces)html='<button class="btn" id="sawBoth">'+t('saw.both')+'</button><p class="note">'+t('saw.bothNote')+'</p>'+sawHelp();
  else{
    const facts=sawnFacts(axes),{on}=S.corner.flex;
    html='<b class="saw-head">'+t('saw.title')+'</b><p class="note">'+t(splitsOf(S.chassisCuts).length?'saw.how':'saw.parts')+'</p>'+sawHelp()+'<div class="saw-pieces">'+pieces.map((q,i)=>{
      const auto=q.chosen===null;
      return'<div class="saw-piece'+(S.gl.piece===pieceKey(q)?' on':'')+'"><i style="background:'+(seatTint()&&SEAT_COLORS[q.seat]||q.part.color||CV.chassis3d)+'"></i><label for="sawSeat-'+i+'">'+escapeHTML(pieceName(q))+'</label><select id="sawSeat-'+i+'" data-saw-seat="'+i+'"><option value="">'+t('flex.auto',{0:t('flex.'+q.auto)})+'</option>'
        +SAW_SEATS.map(k=>'<option value="'+k+'"'+(!auto&&q.seat===k?' selected':'')+'>'+t(k==='off'?'saw.off':'flex.'+k)+'</option>').join('')+'</select></div>';
    }).join('')+'</div><label class="check-row"><input type="checkbox" id="sawSprung"'+(on?' checked':'')+'> <span>'+t('saw.sprung')+'</span></label>'
      +facts.map(f=>'<div class="saw-end"><div class="slide-head"><label for="sawTry-'+f.end+'">'+t('saw.try',{0:t('flex.'+f.end)})+'</label><output id="sawUp-'+f.end+'">'+fmt(lift?.[f.end]||0,1)+' mm</output></div><input type="range" id="sawTry-'+f.end+'" min="0" max="'+TRY_MOST+'" step="0.1" value="'+(lift?.[f.end]||0)+'">'+roomHTML(f.end,f)+(on?shaftHTML(f):'')+'</div>').join('')
      +'<button class="btn" id="sawRun">'+t('saw.run')+'</button>';
  }
  if(box.dataset.html!==html){box.dataset.html=html;box.innerHTML=html;bindAssembly(axes,pieces);if(held)document.getElementById(held)?.focus({preventScroll:true});}
  markClash();
}
function setFlex(change){pushHistory();change(S.corner.flex);S.corner=cleanCorner(S.corner);refresh();}
function bindAssembly(axes,pieces){
  const help=$('#sawHelp');if(help)help.ontoggle=()=>{if(S.gl)S.gl.sawHelp=help.open;};
  const both=$('#sawBoth');if(both)both.onclick=()=>{sawBoth(axes);$('#glCut').scrollIntoView({block:'start'});};
  $$('[data-saw-seat]').forEach(el=>el.onchange=()=>{const q=pieces[Number(el.dataset.sawSeat)];S.gl.piece=pieceKey(q);S.chassisSeats=chooseSeat(S.chassisSeats,q,el.value||null);storeChassis();refresh();});
  const sprung=$('#sawSprung');if(sprung)sprung.onchange=()=>setFlex(f=>{f.on=sprung.checked;});
  FLEX_ENDS.forEach(end=>{
    const el=$('#sawTry-'+end);if(!el)return;
    el.oninput=()=>{S.gl.lift={front:0,rear:0,...S.gl.lift,[end]:Number(el.value)};$('#sawUp-'+end).textContent=fmt(Number(el.value),1)+' mm';applyExplode();markClash();};
    [['X','shaftX'],['Y','shaftY']].forEach(([k,key])=>{const f=document.getElementById('saw'+k+'-'+end);if(f)f.onchange=()=>{const v=parseFloat(f.value);setFlex(q=>{q[end][key]=Number.isFinite(v)?clamp(v,...CORNER_LIMITS[key]):null;});};});
  });
  const run=$('#sawRun');if(run)run.onclick=()=>openCorner();
}
// A cut on either side of the middle, where the parts of the ends reach to, through the parts between them.
function sawBoth(axes){
  const split=flexSplit(axes),ends=FLEX_ENDS.filter(e=>[...split.own.values()].includes(e)),{parts}=S.chassisBase,middle=split.own.size?parts.filter(p=>!split.own.has(p.id)):[];
  const size=p=>p.mesh.tri.length,part=middle.length?middle.reduce((a,b)=>size(b)>size(a)?b:a).id:null;
  changeCuts(cuts=>{FLEX_ENDS.forEach((end,k)=>{const y=worldToChassis(axes.at((axes.base/2-split[end]-(ends.length?0.5:0))*(k?-1:1),0))[1];cuts.push({dir:'y',tilt:0,at:Math.round(y*10)/10,keep:0,...part?{part}:{}});});S.gl.cut=cuts.length-2;});
}
// A tap on a piece while the cuts are set marks its row.
export function tapPiece(hit){
  const d=hit.object.userData;if(d.kind!=='chassis'||!d.piece||!cuttingPane3D())return false;
  S.gl.piece=d.piece;syncMove3D();$('.saw-piece.on')?.scrollIntoView({block:'nearest'});return true;
}


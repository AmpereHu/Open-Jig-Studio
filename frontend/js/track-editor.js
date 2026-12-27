// Open Jig Studio — the track editor: a tray of pieces, the track in space (track-stage.js), the values of the selected
// part, and the file. A tap on a piece puts it behind the selected part, so nothing has to be turned or fitted by hand.
// The track (S.track) is no part of the design: it stays in the browser, has files of its own (.track.json), an undo of
// its own here, and is what the cornering simulation runs on. Everything that changes it goes through setTrack().
import { CV } from './app.js';
import { drawTrackMap, drawTrackSide, openCorner, shortNumber, trackChanged } from './corner-panel.js';
import { TRACK_COLORS, TRACK_FIRST, TRACK_LANES, TRACK_LIMITS, TRACK_ROOM, TRACK_STARTS, cleanTrack, isTrackFile, layTrack, readTrackFile, steepAngle, trackFile, trackFrom } from './corner-track.js';
import { download, jsonErrorLine } from './exporters.js';
import { listJoin, t } from './i18n.js';
import { $, $$, S, closeModal, escapeHTML, fmt, foldHTML, openModal, toast } from './state.js';
import { TRACK_PIECES, closeTrack, countPieces, partFields, pieceOf, partStep, trackMeets, trackOpen, trackSize } from './track-parts.js';
import { closeTrackStage, frameTrack, openTrackStage, showTrackStage, sizeTrackStage } from './track-stage.js';
import { needThree } from './view3d.js';

const TRACK_STORE='open-jig-studio-track',TRACK_STEPS=100;
// at: number of the selected part; undo, redo: [{track, at}]; back: it was opened from the simulation
const editing={at:0,undo:[],redo:[],back:false,flat:false};
const editorOpen=()=>S.modalOpen===$('#trackOverlay');

/* ---------- the track and its file ---------- */
const trackProblem=e=>e?.key?t(e.key,{...e.params,...(e.params?.key?{key:undefined,3:t(e.params.key)}:{})}):t('track.notTrack');
function keepTrack(track,at){
  S.track=track;editing.at=Math.min(Math.max(0,at),track.parts.length-1);
  try{localStorage.setItem(TRACK_STORE,JSON.stringify(trackFile(track)));}catch(e){/* storage blocked: this visit only */}
  trackChanged();if(editorOpen())renderTrackEditor();
}
// Puts a track in the place of the one there, as one step to undo; one that cannot be used is refused with the reason.
export function setTrack(track,at=editing.at){
  let next;try{next=cleanTrack(track);}catch(e){toast(trackProblem(e),6000);if(editorOpen())renderTrackEditor();return false;}
  editing.undo.push({track:S.track,at:editing.at});if(editing.undo.length>TRACK_STEPS)editing.undo.shift();editing.redo=[];
  keepTrack(next,at);return true;
}
function stepTrack(from,to){const was=from.pop();if(!was)return;to.push({track:S.track,at:editing.at});keepTrack(was.track,was.at);}
// Opens the content of a file if it is a track: true when it is one, usable or not.
export function openedAsTrack(data){
  if(!isTrackFile(data))return false;
  let track;try{track=readTrackFile(data);}catch(e){toast(trackProblem(e),6000);return true;}
  if(setTrack(track,track.parts.length-1))toast(t('track.opened',{0:track.name||t('track.unnamed')}));
  if(editorOpen())frameTrack();return true;
}
async function openTrackFile(file){
  if(file.size>1e6){toast(t('track.notTrack'));return;}
  const text=await file.text();let data;
  try{data=JSON.parse(text);}catch(e){toast(t('exporters.033',{0:t('project.syntax',{0:jsonErrorLine(text)})}),6000);return;}
  if(!openedAsTrack(data))toast(t('track.notTrack'),6000);
}
export function pickTrackFile(){$('#trackFile').click();}
export function saveTrackFile(){
  const name=(S.track.name||t('track.unnamed')).replace(/[\\/:*?"<>|\x00-\x1f]+/g,'-');
  download(name+'.track.json',JSON.stringify(trackFile(S.track),null,1),'application/json');toast(t('track.saved',{0:name+'.track.json'}));
}
export function startTrack(id){setTrack({...trackFrom(id,id==='blank'?'':t('track.start.'+id)),width:S.track.width,wall:S.track.wall,lanes:S.track.lanes},TRACK_STARTS[id].length-1);if(editorOpen())frameTrack();}
export const startOptions=()=>'<option value="">'+t('track.pickStart')+'</option>'+Object.keys(TRACK_STARTS).map(k=>'<option value="'+k+'">'+t('track.start.'+k)+'</option>').join('');

/* ---------- words ---------- */
const metres=(mm,digits=2)=>fmt(mm/1000,digits);
export function partTitle(q){const p=pieceOf(q);return p.id==='cut'?t('track.piece.cut',{0:shortNumber(p.long)}):t('track.piece.'+p.id)+(p.angle?' '+shortNumber(p.angle)+'°':'');}
// What there is to say about a track: {laid, meets, size, open, facts: its measures, bad: [what is wrong]}
export function trackReport(track){
  const laid=layTrack(track),size=trackSize(track,laid),meets=trackMeets(track,laid),open=laid.ring?null:trackOpen(laid),bad=[];
  const facts=[t('track.long',{0:metres(laid.length)}),...laid.ring?[t('track.laps',{0:metres(laid.length*3,1)})]:[],t('track.size',{0:metres(size.x),1:metres(size.y)}),...size.up?[t('track.high',{0:fmt(size.up,0)})]:[],...meets.gap!==null&&!meets.clash.length?[t('track.gap',{0:fmt(meets.gap,0)})]:[]];
  if(meets.clash.length)bad.push(t('track.clash',{0:listJoin(meets.clash.map(i=>i+1)),1:TRACK_ROOM}));
  return{laid,size,meets,open,facts:facts.join(t('punct.sep')),bad};
}

/* ---------- the tray ---------- */
const trayIcon={straight:'M8 3v18M16 3v18',half:'M8 7v10M16 7v10',quarter:'M8 10v4M16 10v4',left:'M17 21v-5a9 9 0 0 0-9-9H4M8 3 4 7l4 4',right:'M7 21v-5a9 9 0 0 1 9-9h4M16 3l4 4-4 4',up:'M3 18h5l7-11h6',down:'M3 7h6l7 11h5',
  slantLeft:'M18 15v-4a6 6 0 0 0-12 0v5M3 13l3 3 3-3M3 21h18v-4z',slantRight:'M6 15v-4a6 6 0 0 1 12 0v5M15 13l3 3 3-3M3 21h18L3 17z',sway:'M9 3c5 4 5 6 0 9s-5 5 0 9M16 3c5 4 5 6 0 9s-5 5 0 9',lane:'M7 21C7 12 17 12 17 3M17 21c0-4-2-6-4-8M11 11C9 9 7 7 7 3',wave:'M2 14c2.500-6 4.500-6 7 0s4.500 6 7 0 4-5 6-2'};
function renderTray(){
  const full=S.track.parts.length>=TRACK_LIMITS.parts[1];
  $('#trackTray').innerHTML=Object.entries(TRACK_PIECES).map(([id,[,key]])=>'<button type="button" class="tray-piece" data-piece="'+id+'" title="'+t('track.add',{0:t('track.piece.'+id)})+'"'+(full?' disabled':'')+'><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+trayIcon[id]+'"/></svg><span>'+t('track.piece.'+id)+(['left','right'].includes(id)?' 45°':'')+'</span><kbd aria-hidden="true">'+key+'</kbd></button>').join('');
}
function addPiece(id){
  const parts=S.track.parts.slice();if(parts.length>=TRACK_LIMITS.parts[1]){toast(t('track.full',{0:TRACK_LIMITS.parts[1]}));return;}
  parts.splice(editing.at+1,0,TRACK_PIECES[id][0]());setTrack({...S.track,parts},editing.at+1);
}
function removePart(){
  const parts=S.track.parts.slice();if(parts.length<2){toast(t('track.lastPart'));return;}
  parts.splice(editing.at,1);setTrack({...S.track,parts},Math.max(0,editing.at-1));
}
function selectPart(i){const n=S.track.parts.length;editing.at=(i+n)%n;renderTrackEditor();}
const changePart=q=>setTrack({...S.track,parts:S.track.parts.map((p,k)=>k===editing.at?{...p,...q}:p)});
function movePart(way){
  const parts=S.track.parts.slice(),to=editing.at+way;if(to<0||to>=parts.length)return;
  [parts[editing.at],parts[to]]=[parts[to],parts[editing.at]];setTrack({...S.track,parts},to);
}
function closeUp(){
  const more=closeTrack(S.track);if(!more){toast(t('track.closeNone'),6000);return;}
  const cut=more.filter(q=>pieceOf(q).id==='cut').length,parts=[...S.track.parts,...more];
  if(setTrack({...S.track,parts},parts.length-1)){frameTrack();toast(t('track.closeDone',{0:more.length})+(cut?t('track.closeCut',{0:cut}):''),5000);}
}

/* ---------- the pane ---------- */
const actButton=(act,text,off,label='')=>'<button type="button" class="btn" data-act="'+act+'"'+(off?' disabled':'')+(label?' aria-label="'+label+'" title="'+label+'"':'')+'>'+text+'</button>';
const estimated=(k,v)=>['radius','ease','approach'].includes(k)&&v===TRACK_FIRST[k];
function partHTML(q,i,n){
  const steep=steepAngle(q),field=([k,limit,step])=>{const label=t('track.'+k),[lo,hi]=TRACK_LIMITS[limit];
    return'<div class="field"><label for="te-'+k+'">'+label+(estimated(k,q[k])?' <span class="origin estimate">'+t('coilSpec.estimate')+'</span>':'')+'</label><div class="stepper"><button type="button" class="btn" data-step="-1" data-key="'+k+'" aria-label="'+label+' −">−</button><input type="number" inputmode="decimal" id="te-'+k+'" data-value="'+k+'" min="'+lo+'" max="'+hi+'" step="any" value="'+shortNumber(q[k])+'"><button type="button" class="btn" data-step="1" data-key="'+k+'" data-by="'+step+'" aria-label="'+label+' ＋">＋</button></div></div>';};
  return'<div class="part-head">'+actButton('prev','‹',n<2,t('track.prev'))+'<h3>'+t('track.part',{0:i+1})+t('punct.sep')+escapeHTML(partTitle(q))+'</h3>'+actButton('next','›',n<2,t('track.next'))+'</div>'
    +(steep>0.05?'<p class="note">'+t('track.steep',{0:fmt(steep,1)})+'</p>':'')+(q.kind==='lane'?'<p class="note">'+t('track.laneNote')+'</p>':'')
    +(q.to?'<div class="seg" role="group" aria-label="'+t('track.to')+'">'+['left','right'].map(k=>'<button type="button" data-to="'+k+'" class="'+(k===q.to?'on':'')+'" aria-pressed="'+(k===q.to)+'">'+t('track.to.'+k)+'</button>').join('')+'</div>':'')
    +'<div class="part-fields">'+partFields(q).map(field).join('')+'</div>'
    +'<div class="part-acts">'+actButton('up',t('track.up'),!i)+actButton('down',t('track.down'),i===n-1)+actButton('copy',t('track.copy'))+actButton('remove',t('track.remove'),n<2)+'</div>'
    +'<div class="part-colors" role="group" aria-label="'+t('track.color')+'"><span>'+t('track.color')+'</span>'+['',...Object.keys(TRACK_COLORS)].map(k=>'<button type="button" data-color="'+k+'" class="'+(k===(q.color||'')?'on':'')+'" aria-pressed="'+(k===(q.color||''))+'" aria-label="'+t('track.color.'+(k||'auto'))+'" title="'+t('track.color.'+(k||'auto'))+'"'+(k?' style="background:'+TRACK_COLORS[k]+'"':'')+'>'+(k?'':t('track.color.auto'))+'</button>').join('')+'</div>';
}
function paneHTML(){
  const{track}=S,number=(k,label)=>'<div class="field"><label for="te-'+k+'">'+label+'</label><input type="number" inputmode="decimal" id="te-'+k+'" data-track-value="'+k+'" step="any" min="'+TRACK_LIMITS[k][0]+'" max="'+TRACK_LIMITS[k][1]+'" value="'+shortNumber(track[k])+'"></div>';
  const piece=p=>{const name=p.id==='cut'?t('track.piece.cut',{0:shortNumber(p.long)}):p.id==='bend'?t('track.piece.bend',{0:shortNumber(p.angle),1:shortNumber(p.radius)}):t('track.piece.'+p.id);return'<div class="fact"><span>'+name+'</span><b>× '+p.n+'</b></div>';};
  return'<section id="trackPart">'+partHTML(track.parts[editing.at],editing.at,track.parts.length)+'</section>'
    +'<section class="track-file"><h3>'+t('track.title')+'</h3><div class="field"><label for="teName">'+t('track.name')+'</label><input type="text" id="teName" maxlength="60" value="'+escapeHTML(track.name)+'"></div>'
    +'<div class="field"><label for="teStart">'+t('track.start')+'</label><select id="teStart">'+startOptions()+'</select></div><div class="track-files"><button type="button" class="btn" id="teOpen">'+t('track.open')+'</button><button type="button" class="btn" id="teSave">'+t('track.save')+'</button></div></section>'
    +foldHTML('trackPieces',t('track.needed'),countPieces(track).map(piece).join(''))
    +foldHTML('trackLanes',t('track.settings'),'<div class="field"><label for="teLanes">'+t('track.lanes')+'</label><select id="teLanes">'+TRACK_LANES.map(n=>'<option'+(n===track.lanes?' selected':'')+'>'+n+'</option>').join('')+'</select></div><div class="grid2">'+number('width',t('track.width'))+number('wall',t('track.wall'))+'</div><p class="note">'+t('track.note')+'</p>')
    +foldHTML('trackHow',t('track.how'),'<p class="note">'+t('track.howView')+'</p><p class="note">'+t('track.howKeys')+'</p>');
}
// The number of a field, or undefined (the reason is shown) when it cannot be used.
function trackNumber(el,key){
  const v=parseFloat(el.value),[lo,hi]=TRACK_LIMITS[key];if(v>=lo&&v<=hi)return v;
  toast(t('coilSpec.range',{0:el.closest('.field').querySelector('label').firstChild.textContent.trim(),1:lo,2:hi}));renderTrackEditor();
}
function bindPane(){
  const{track}=S,q=track.parts[editing.at],fields=partFields(q),limit=k=>fields.find(f=>f[0]===k);
  $$('#trackPane [data-value]').forEach(el=>el.onchange=()=>{const k=el.dataset.value,v=trackNumber(el,limit(k)[1]);if(v!==undefined)changePart({[k]:k==='count'?Math.round(v):v});});
  $$('#trackPane [data-step]').forEach(b=>b.onclick=()=>{const k=b.dataset.key,[,key,step]=limit(k);changePart({[k]:partStep(q[k],step,Number(b.dataset.step),key)});});
  $$('#trackPane [data-to]').forEach(b=>b.onclick=()=>changePart({to:b.dataset.to}));
  $$('#trackPane [data-color]').forEach(b=>b.onclick=()=>changePart({color:b.dataset.color||undefined}));
  const acts={prev:()=>selectPart(editing.at-1),next:()=>selectPart(editing.at+1),up:()=>movePart(-1),down:()=>movePart(1),remove:removePart,
    copy:()=>{const parts=track.parts.slice();parts.splice(editing.at+1,0,{...q});setTrack({...track,parts},editing.at+1);}};
  $$('#trackPane [data-act]').forEach(b=>b.onclick=acts[b.dataset.act]);
  $$('#trackPane [data-track-value]').forEach(el=>el.onchange=()=>{const k=el.dataset.trackValue,v=trackNumber(el,k);if(v!==undefined)setTrack({...track,[k]:v});});
  $('#teLanes').onchange=e=>setTrack({...track,lanes:Number(e.target.value)});$('#teName').onchange=e=>setTrack({...track,name:e.target.value});
  $('#teStart').onchange=e=>{if(e.target.value)startTrack(e.target.value);};$('#teOpen').onclick=pickTrackFile;$('#teSave').onclick=saveTrackFile;
  $$('#trackPane [data-fold]').forEach(el=>el.ontoggle=()=>{S.openFolds[el.dataset.fold]=el.open;});
}
/* Draws all of it again. The pane is new each time: the control that had the focus gets it back. */
function renderTrackEditor(){
  const{track}=S,{at}=editing,report=trackReport(track),{laid,meets,open}=report,had=document.activeElement,pane=$('#trackPane');
  const mark=had&&pane.contains(had)?had.id?'#'+had.id:['step','key','act','to','color'].filter(k=>had.dataset[k]!==undefined).map(k=>'[data-'+k+'="'+had.dataset[k]+'"]').join(''):'',top=pane.scrollTop;
  pane.innerHTML=paneHTML();bindPane();pane.scrollTop=top;if(mark)pane.querySelector(mark)?.focus({preventScroll:true});
  const missing=open?[...open.off>=1?[t('track.openOff',{0:fmt(open.off/10,0)})]:[],...Math.abs(open.up)>=1?[t('track.openUp',{0:fmt(Math.abs(open.up),0)})]:[],...Math.abs(open.turn)>=0.5?[t('track.openTurn',{0:fmt(Math.abs(open.turn),0)})]:[]]:[];
  $('#trackState').innerHTML='<p><b>'+report.facts+'</b></p>'+report.bad.map(s=>'<p class="bad">'+s+'</p>').join('')
    +(open?'<p>'+t('track.notClosed')+(missing.length?t('punct.open')+missing.join(t('punct.sep'))+t('punct.close'):'')+' <button type="button" class="btn" id="trackClose">'+t('track.close')+'</button></p>':'<p class="good">'+t('track.closed')+'</p>');
  if(open)$('#trackClose').onclick=closeUp;
  $('#trackUndo').disabled=!editing.undo.length;$('#trackRedo').disabled=!editing.redo.length;
  $$('#trackTray button').forEach(b=>{b.disabled=track.parts.length>=TRACK_LIMITS.parts[1];});
  if(editing.flat)drawFlatTrack(laid);else showTrackStage({track,laid,at,clash:meets.clash});
  const sideways=$('#trackProfile');sideways.hidden=!report.size.up;if(report.size.up)drawTrackSide(sideways,48,laid,null,null,at);
}
function drawFlatTrack(laid){const canvas=$('#trackFlat'),box=$('#trackView');drawTrackMap(canvas,Math.max(200,Math.min(box.clientWidth,box.clientHeight)),laid);}

/* ---------- opening, keys ---------- */
export function openTrackEditor(back=false){
  const overlay=$('#trackOverlay');if(S.modalOpen)closeModal(S.modalOpen);
  editing.back=back;editing.at=Math.min(editing.at,S.track.parts.length-1);if(!back||!editing.undo.length)editing.at=S.track.parts.length-1;
  renderTray();openModal(overlay,$('#trackDone'));
  const start=has3D=>{editing.flat=!has3D;$('#trackGl').hidden=$('#trackMarks').hidden=$('#trackViews').hidden=!has3D;$('#trackFlat').hidden=has3D;if(has3D){const box=$('#trackView');sizeTrackStage(box.clientWidth,box.clientHeight);}renderTrackEditor();if(has3D)frameTrack();};
  if(window.THREE)start(openTrackStage($('#trackGl'),$('#trackMarks'),selectPart));
  else{start(false);needThree().then(three=>{if(!editorOpen())return;if(three&&openTrackStage($('#trackGl'),$('#trackMarks'),selectPart))start(true);else toast(t('track.no3D'),5000);});}
}
function leaveTrackEditor(run){closeTrackStage();closeModal($('#trackOverlay'));if(run||editing.back)openCorner();}
function trackKey(e){
  if(!editorOpen())return;
  if(e.key==='Escape'){leaveTrackEditor();return;}
  if(e.target.closest('input,select,textarea'))return;
  const command=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
  if(command&&(key==='z'||key==='y')){e.preventDefault();if(key==='y'||e.shiftKey)stepTrack(editing.redo,editing.undo);else stepTrack(editing.undo,editing.redo);return;}
  if(command||e.altKey)return;
  const piece=Object.keys(TRACK_PIECES).find(id=>TRACK_PIECES[id][1]===e.key);
  if(piece)addPiece(piece);else if(key==='delete'||key==='backspace')removePart();else if(key==='arrowleft')selectPart(editing.at-1);else if(key==='arrowright')selectPart(editing.at+1);else return;
  e.preventDefault();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initTrackEditor(){
  try{const kept=JSON.parse(localStorage.getItem(TRACK_STORE)||'null');if(kept)S.track=readTrackFile(kept);}catch(e){/* cannot be read: the first track */}
  $('#trackFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)openTrackFile(file);};
  $('#trackMenu').onclick=()=>openTrackEditor();$('#trackDone').onclick=()=>leaveTrackEditor();$('#trackRun').onclick=()=>leaveTrackEditor(true);
  $('#trackUndo').onclick=()=>stepTrack(editing.undo,editing.redo);$('#trackRedo').onclick=()=>stepTrack(editing.redo,editing.undo);
  $('#trackTray').onclick=e=>{const b=e.target.closest('[data-piece]');if(b)addPiece(b.dataset.piece);};
  $('#trackViews').onclick=e=>{const b=e.target.closest('[data-track-view]');if(b)frameTrack(b.dataset.trackView==='all'?undefined:b.dataset.trackView);};
  document.addEventListener('keydown',trackKey);
  new ResizeObserver(()=>{if(!editorOpen())return;const box=$('#trackView');if(editing.flat)drawFlatTrack(layTrack(S.track));else sizeTrackStage(box.clientWidth,box.clientHeight);}).observe($('#trackView'));
}

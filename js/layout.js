// Open Jig Studio — page layout: tabs, pop-up menus, the panel footer and the phone navigation.
import { fitSelection, leaveSelection, refitSelection } from './canvas2d.js';
import { $, $$, COMPACT, PANEL_FOLDS, S, SHORT } from './state.js';
import { announceTool, setCutMode, setTool, syncLoopPreview } from './guide-lines.js';
import { renderLayers } from './objects.js';
import { closeAllPages, openPage, pageDone } from './pages.js';
import { renderToolBar } from './tool-bar.js';
import { open3D } from './view3d.js';

/* ---------- tabs ----------
   A [role=tablist] holds the tabs; aria-controls names the pane of each. */
// The library shows one view at a time on narrow screens: the tab picked is the view.
const LIB_VIEWS={tabPlates:'plates',tabProject:'project',tabChassis:'chassis'};
export function showTab(id){
  const tab=$(id);
  tab.parentElement.querySelectorAll('[role=tab]').forEach(b=>{
    const on=b===tab;
    b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
    document.getElementById(b.getAttribute('aria-controls')).hidden=!on;
  });
  if(LIB_VIEWS[tab.id]){$('#libPanel').dataset.view=LIB_VIEWS[tab.id];syncNav();} // chassis.js can switch the view of an open drop-down
  // the face preview shows on the Lines pane only; the bottom key follows the pane, wherever it was switched
  if(tab.parentElement.id==='designTabs'){syncLoopPreview();syncNav();renderToolBar();}
}
function bindTabs(list){
  const tabs=Array.from(list.querySelectorAll('[role=tab]'));
  tabs.forEach((b,i)=>{
    b.onclick=()=>{if(S.addOpen)toggleAdding();showTab('#'+b.id);b.closest('.panel').querySelector('.panel-body').scrollTop=0;};
    b.onkeydown=e=>{
      const step={ArrowRight:1,ArrowLeft:-1}[e.key];if(!step)return;
      e.preventDefault();const next=tabs[(i+step+tabs.length)%tabs.length];next.click();next.focus();
    };
  });
}

/* ---------- pop-up menus ----------
   Closed by a click outside, Esc, or a [data-menu-close] item. That item runs after the focus is
   back on the opener, so a dialog it opens returns the focus there and not into the closed menu. */
function bindMenu(btn,menu){
  const show=on=>{menu.classList.toggle('open',on);btn.setAttribute('aria-expanded',String(on));};
  btn.onclick=()=>show(!menu.classList.contains('open'));
  menu.addEventListener('click',e=>{if(e.target.closest('[data-menu-close]')){btn.focus();show(false);}},true);
  document.addEventListener('click',e=>{if(!menu.contains(e.target)&&!btn.contains(e.target))show(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.classList.contains('open')){show(false);btn.focus();}});
}

/* ---------- panes with a list of items (guide lines, openings) ----------
   On a compact screen the buttons that add an item fold into one as soon as there is an item, and
   the rows of the items that are not picked shrink to their number, so that the settings of the
   picked one are in view. The rest is in app.css (.item-pane); larger screens show everything. */
const itemCounts={};
export function syncItemPane(id,count){
  const pane=$(id),added=count>(itemCounts[id]||0);itemCounts[id]=count;
  if(added)S.addOpen=false;
  pane.classList.toggle('has-items',count>0);
  pane.classList.toggle('adding',S.addOpen);
  pane.querySelector('.add-more').setAttribute('aria-expanded',String(S.addOpen));
  if(added&&COMPACT.matches)$('#editBody').scrollTop=0;
  if(added&&!pageDone('add'))panelDone();
}
function toggleAdding(){
  S.addOpen=!S.addOpen;
  $$('.item-pane').forEach(p=>{p.classList.toggle('adding',S.addOpen);p.querySelector('.add-more').setAttribute('aria-expanded',String(S.addOpen));});
}

/* ---------- panel footer: the main action of the current tool ---------- */
export function syncPanelFoot(){
  const name=S.tool==='cut'?(S.cutMode==='design'?'design':'ref'):null;
  $('#panelFoot').hidden=!name;
  $$('#panelFoot [data-foot]').forEach(el=>{el.hidden=el.dataset.foot!==name;});
}

/* ---------- folding the panel of a phone ----------
   Folded, it shows the picked item (or its first line) and the main action in one row. The grip, a swipe
   on it and a tap on the row bring it back. */
function foldPanel(on){
  const panel=$('#editPanel');if(panel.classList.contains('folded')===on)return false;
  panel.classList.toggle('folded',on);
  $('#panelGrip').setAttribute('aria-expanded',String(!on));
  $('#editBody').inert=on;$('#editBody').scrollTop=0;
  return true;
}
/* On a screen of little height a panel gives the room back to the canvas once it has done its work: an item
   was added, the design applied, or the canvas touched. Below the canvas it folds to its row, beside it it
   closes. Changing a value is no such moment: the next step of the same value would have to open it again. */
export function panelDone(){
  const edit=$('#editPanel');
  if(!SHORT.matches||!edit.classList.contains('open')||edit.classList.contains('folded'))return;
  const focused=!!document.activeElement.closest('#editBody');
  if(PANEL_FOLDS.matches)foldPanel(true);else closePanels();
  if(focused)(edit.classList.contains('open')?$('#panelGrip'):$('#bottomNav .on')||$('#moreBtn')).focus({preventScroll:true});
  refitSelection();
}
// The canvas was touched: done once the last finger is up, so that it keeps its size during a drag or a
// pinch. The ruler and the alignment go on in the panel between two taps on the canvas.
function initCanvasTouch(){
  const down=new Set(),board=$('#board');
  board.addEventListener('pointerdown',e=>down.add(e.pointerId));
  ['pointerup','pointercancel'].forEach(type=>board.addEventListener(type,e=>{
    if(down.delete(e.pointerId)&&!down.size&&S.tool!=='ruler'&&!S.align)panelDone();
  }));
}
function initPanelGrip(){
  const grip=$('#panelGrip');let from=0,swiped=false;
  const fold=on=>{if(foldPanel(on))refitSelection();};
  grip.onpointerdown=e=>{from=e.clientY;swiped=false;grip.setPointerCapture(e.pointerId);};
  grip.onpointerup=e=>{const dy=e.clientY-from;if(Math.abs(dy)>12){swiped=true;fold(dy>0);}};
  grip.onclick=e=>{e.stopPropagation();if(!swiped||!e.detail)fold(!$('#editPanel').classList.contains('folded'));swiped=false;};
  // the body is inert while folded, so a tap on the row has the panel itself as its target; a tap on a
  // control that has just folded the panel bubbles up to here too, and must not open it again
  $('#editPanel').addEventListener('click',e=>{if(e.target===e.currentTarget)fold(false);});
  PANEL_FOLDS.addEventListener('change',()=>fold(false));
}

/* ---------- phone navigation: one panel at a time, opened from the bottom bar ----------
   Each key: its tool, the pane of the design tool it shows, the view of the edit panel. The jig set and
   the ruler are entries of the ⋯ menu on narrow screens. */
const NAV={move:{tool:'move'},lines:{tool:'cut',tab:'#tabLines'},openings:{tool:'cut',tab:'#tabOpenings'},roller:{tool:'roller'},
  layers:{tool:'move',view:'layers'},set:{tool:'cut',tab:'#tabSet'},ruler:{tool:'ruler'}};
export function closePanels(){closeAllPages();$('#libPanel').classList.remove('open');$('#editPanel').classList.remove('open');syncNav();}
// The library is a page on a phone (pages.js). On a tablet the plates drop down over the canvas from the plate row; the project and
// the chassis take the place of a panel. The focus goes to the plate picked, not to the search field,
// which would bring up the keyboard.
const LIB_TABS={plates:'#tabPlates',project:'#tabProject',chassis:'#tabChassis'};
// A page takes the place of these panels. One may still be open from a larger window; it is not closed as
// soon as the window gets smaller, because the keyboard of a tablet does that while its search field is in use.
function showPage(name){
  if(!openPage(name))return false;
  if(name==='layers')renderLayers(); // with the items of the plate, whatever the tool
  $('#libPanel').classList.remove('open');$('#editPanel').classList.remove('open');$('#editPanel').dataset.view='tool';syncNav();
  return true;
}
// The settings of the item in hand, from the tool bar of a phone.
export function openDetail(){showPage('detail');}
export function libView(){return $('#libPanel').classList.contains('open')?$('#libPanel').dataset.view:null;}
export function openLibrary(view='plates'){
  if(showPage(view))return;
  closePanels();showTab(LIB_TABS[view]);$('#libPanel').classList.add('open');syncNav();
  const card=view==='plates'&&$('#plateGrid [aria-pressed=true]');
  if(card){card.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});}
}
export function toggleLibrary(view){if(libView()===view)closePanels();else openLibrary(view);}
// The bottom key of the current tool and pane; none for the jig set and the ruler.
function navKey(){
  if(S.tool==='move')return $('#editPanel').dataset.view==='layers'?'layers':'move';
  if(S.tool==='cut')return $('#tabLines').getAttribute('aria-selected')==='true'?'lines':$('#tabOpenings').getAttribute('aria-selected')==='true'?'openings':null;
  return S.tool==='roller'?'roller':null;
}
// The layers have their own key on the phone; everywhere else they are part of the edit panel.
export function syncNav(){
  const panel=$('#editPanel'),view=libView();
  if(S.tool!=='move')panel.dataset.view='tool';
  const on=navKey();
  $$('#bottomNav [data-nav]').forEach(b=>{
    const lit=b.dataset.nav===on;
    b.classList.toggle('on',lit);
    if(lit)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  });
  $('#pickBtn').setAttribute('aria-expanded',String(view==='plates'));
  $('#chassisBtn').setAttribute('aria-pressed',String(view==='chassis'));
}
// fromMenu: an entry of the ⋯ menu always opens its panel; the bottom keys toggle. A phone has no panels:
// there a key only changes the tool, and the lit one does nothing.
function onNavButton(nav,fromMenu){
  if(nav==='3d'){closePanels();open3D();return;}
  if((nav==='layers'||nav==='set')&&showPage(nav))return; // the tool stays as it is
  if(COMPACT.matches&&!fromMenu&&navKey()===nav)return;
  const to=NAV[nav],panel=$('#editPanel'),view=to.view||'tool';
  const shown=!to.tab||$(to.tab).getAttribute('aria-selected')==='true';
  const same=panel.classList.contains('open')&&S.tool===to.tool&&(panel.dataset.view||'tool')===view&&shown&&!fromMenu;
  const enter=to.tool==='cut'&&S.tool!=='cut',leave=to.tool!=='cut'&&S.tool==='cut';
  if(S.addOpen)toggleAdding();
  setTool(to.tool);
  // the free and the holes cut have no design pane to show: leave them for the openings and the jig set
  if(to.tab&&to.tab!=='#tabLines'&&S.cutMode!=='design')setCutMode('design');
  if(!shown){showTab(to.tab);$('#editBody').scrollTop=0;}
  closePanels();foldPanel(false);
  panel.dataset.view=view;
  if(!same&&!COMPACT.matches)panel.classList.add('open');
  syncNav();
  if(leave)leaveSelection();
  if(enter)fitSelection();else refitSelection(); // the canvas changed its size with the panel
  announceTool(to.tool); // after the panel opened: a hidden panel can neither scroll nor animate
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initLayout(){
  $$('[role=tablist]').forEach(list=>{if(list.querySelector('[aria-controls]'))bindTabs(list);});
  bindMenu($('#moreBtn'),$('#moreMenu'));
  bindMenu($('#viewBtn'),$('#viewSet'));
  initPanelGrip();initCanvasTouch();
  $$('[data-nav]').forEach(b=>b.onclick=()=>onNavButton(b.dataset.nav,!!b.closest('#moreMenu')));
  $('#emptyOpenLib').onclick=()=>openLibrary('plates');
  $('#pickBtn').onclick=()=>toggleLibrary('plates');
  $('#chassisBtn').onclick=()=>toggleLibrary('chassis');
  $('#menuProject').onclick=()=>openLibrary('project');
  // The drop-down closes on a press anywhere else (not on click: the tap that opened it would close it),
  // and on Esc, which gives the focus back to the plate row.
  // A press on the canvas only closes it: the tool does not act on that tap. Not while a dialog is open.
  document.addEventListener('pointerdown',e=>{
    if(S.modalOpen||libView()!=='plates'||e.target.closest('#libPanel,#pickBtn'))return;
    closePanels();
    if(e.target.closest('#canvasWrap'))e.stopPropagation();
  },true);
  // On the way down, so that the same Esc does not also end a draft or the copy mode.
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||S.modalOpen||libView()!=='plates')return;
    e.stopPropagation();closePanels();$('#pickBtn').focus();
  },true);
  $$('.add-more').forEach(b=>b.onclick=()=>{if(!openPage('add'))toggleAdding();});
  // "toggle" does not bubble, so listen on the way down
  document.addEventListener('toggle',e=>{const id=e.target.dataset&&e.target.dataset.fold;if(id)S.openFolds[id]=e.target.open;},true);
}

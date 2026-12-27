// Open Jig Studio — page layout: tabs, pop-up menus, the panel footer and the phone navigation.
import { fitSelection, leaveSelection, refitSelection } from './canvas2d.js';
import { $, $$, COMPACT, S } from './state.js';
import { announceTool, setCutMode, setTool, syncLoopPreview } from './guide-lines.js';
import { renderLayers } from './objects.js';
import { closeAllPages, currentPage, openPage, pageDone } from './pages.js';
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
    b.onclick=()=>{showTab('#'+b.id);b.closest('.panel').querySelector('.panel-body').scrollTop=0;};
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
   On the settings page of a phone the rows of the items that are not picked shrink to their number, so that
   the settings of the picked one are in view (app.css, .item-pane); larger screens show everything. An item
   added from the page of the add buttons ends that page. */
const itemCounts={};
export function syncItemPane(id,count){
  const added=count>(itemCounts[id]||0);itemCounts[id]=count;
  $(id).classList.toggle('has-items',count>0);
  if(!added)return;
  if(COMPACT.matches)$('#editBody').scrollTop=0;
  pageDone('add');
}

/* ---------- panel footer: the main action of the current tool ---------- */
export function syncPanelFoot(){
  const name=S.tool==='cut'?(S.cutMode==='design'?'design':'ref'):S.tool==='motion'?'motion':null;
  $('#panelFoot').hidden=!name;
  $$('#panelFoot [data-foot]').forEach(el=>{el.hidden=el.dataset.foot!==name;});
}

/* ---------- phone navigation: one panel at a time, opened from the bottom bar ----------
   Each key: its tool, the pane of the design tool it shows, the view of the edit panel. The jig set, the brakes,
   the ruler and the motion are entries of the ⋯ menu on narrow screens. */
const NAV={move:{tool:'move'},lines:{tool:'cut',tab:'#tabLines'},openings:{tool:'cut',tab:'#tabOpenings'},roller:{tool:'roller'},
  layers:{tool:'move',view:'layers'},set:{tool:'cut',tab:'#tabSet'},brake:{tool:'brake'},ruler:{tool:'ruler'},motion:{tool:'motion'}};
// Work done in the 3D view, such as a cut, ends there: that page stays.
export function closePanels(){if(currentPage()!=='view3d')closeAllPages();$('#libPanel').classList.remove('open');$('#editPanel').classList.remove('open');syncNav();}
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
// The bottom key of the current tool and pane; none for the jig set, the brakes, the ruler and the motion.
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
  setTool(to.tool);
  // the free and the holes cut have no design pane to show: leave them for the openings and the jig set
  if(to.tab&&to.tab!=='#tabLines'&&S.cutMode!=='design')setCutMode('design');
  if(!shown){showTab(to.tab);$('#editBody').scrollTop=0;}
  closePanels();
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
  bindMenu($('#glShowBtn'),$('#glShowMenu'));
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
  // "toggle" does not bubble, so listen on the way down
  document.addEventListener('toggle',e=>{const id=e.target.dataset&&e.target.dataset.fold;if(id)S.openFolds[id]=e.target.open;},true);
}

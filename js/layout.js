// Open Jig Studio — page layout: tabs, pop-up menus, the panel footer and the phone navigation.
import { revealSelection } from './canvas2d.js';
import { $, $$, S } from './state.js';
import { announceTool, setTool } from './guide-lines.js';
import { open3D } from './view3d.js';

/* ---------- tabs ----------
   A [role=tablist] holds the tabs; aria-controls names the pane of each. */
export function showTab(id){
  const tab=$(id);
  tab.parentElement.querySelectorAll('[role=tab]').forEach(b=>{
    const on=b===tab;
    b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
    document.getElementById(b.getAttribute('aria-controls')).hidden=!on;
  });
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

/* ---------- panel footer: the main action of the current tool ---------- */
export function syncPanelFoot(){
  const name=S.tool==='cut'?(S.cutMode==='design'?'design':'ref'):S.tool==='hole'&&S.holeMode==='add'?'hole':null;
  $('#panelFoot').hidden=!name;
  $$('#panelFoot [data-foot]').forEach(el=>{el.hidden=el.dataset.foot!==name;});
}

/* ---------- phone navigation: one panel at a time, opened from the bottom bar ---------- */
const NAV_TOOLS={move:'move',cut:'cut',hole:'hole',layers:'move',roller:'roller',ruler:'ruler'};
export function closePanels(){$('#libPanel').classList.remove('open');$('#editPanel').classList.remove('open');syncNav();}
export function openLibrary(){closePanels();showTab('#tabPlates');$('#libPanel').classList.add('open');syncNav();}
// The layers have their own entry on the phone; everywhere else they are part of the edit panel.
export function syncNav(){
  const panel=$('#editPanel');
  if(S.tool!=='move')panel.dataset.view='tool';
  const on=$('#libPanel').classList.contains('open')?'lib':panel.dataset.view==='layers'?'layers':S.tool;
  $$('#bottomNav [data-nav]').forEach(b=>b.classList.toggle('on',b.dataset.nav===on));
  $('#navMoreBtn').classList.toggle('on',on==='roller'||on==='ruler');
}
function onNavButton(nav){
  if(nav==='3d'){closePanels();open3D();return;}
  if(nav==='lib'){if($('#libPanel').classList.contains('open'))closePanels();else openLibrary();return;}
  const panel=$('#editPanel'),view=nav==='layers'?'layers':'tool';
  const same=panel.classList.contains('open')&&S.tool===NAV_TOOLS[nav]&&(panel.dataset.view||'tool')===view;
  setTool(NAV_TOOLS[nav]);
  closePanels();
  panel.dataset.view=view;
  if(!same)panel.classList.add('open');
  syncNav();revealSelection();
  announceTool(NAV_TOOLS[nav]); // after the panel opened: a hidden panel can neither scroll nor animate
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initLayout(){
  $$('[role=tablist]').forEach(list=>{if(list.querySelector('[aria-controls]'))bindTabs(list);});
  bindMenu($('#moreBtn'),$('#moreMenu'));
  bindMenu($('#navMoreBtn'),$('#navMoreMenu'));
  $$('[data-nav]').forEach(b=>b.onclick=()=>onNavButton(b.dataset.nav));
  $('#emptyOpenLib').onclick=openLibrary;
  // "toggle" does not bubble, so listen on the way down
  document.addEventListener('toggle',e=>{const id=e.target.dataset&&e.target.dataset.fold;if(id)S.openFolds[id]=e.target.open;},true);
}

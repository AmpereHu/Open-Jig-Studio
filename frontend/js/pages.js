// Open Jig Studio — the pages of a phone: the lists as whole screens that slide in over the canvas, and the
// settings of the item in hand below a preview, with the ways back of a native app (header, browser, Esc).
import { $, $$, COMPACT, S } from './state.js';
import { closeAlign } from './align-panel.js';
import { previewView } from './canvas2d.js';
import { renderToolBar } from './tool-bar.js';
import { stepBack3D } from './tools3d.js';
import { applyI18n, t } from './i18n.js';

/* Each page: the elements it shows (add: those of the design tool's pane), its title, and what gets the focus afterwards when its opener is gone.
   The elements move into the page while it is open and back to their panel after that, so their ids and
   handlers are the same on every screen. */
const PAGES={
  plates:{content:['#panePlates'],title:'ui.tabPlates',from:'#pickBtn'},
  layers:{content:['#layerSection'],title:'object.027',from:'#bottomNav [data-nav=layers]'},
  project:{content:['#paneProject'],title:'ui.tabProject',from:'#moreBtn'},
  chassis:{content:['#paneChassis'],title:'ui.tabChassis',from:'#chassisBtn'},
  set:{content:['#paneSet'],title:'ui.tabSet',from:'#moreBtn'},
  add:{content:()=>$('#paneLines').hidden?['#paneOpenings>.add-grid','#chassisHoles','#holeDelete']
    :['#designControls>.add-grid','#loopSource','#otherCuts'],title:'ui.add',from:'#tbAdd'},
  // The settings are not moved: body[data-detail] turns the canvas into a preview and shows the edit panel
  // below or beside it (app.css). The tool bar names the page.
  detail:{split:true,from:'#tbItem'},
  // Whole screens of their own: a dialog or an overlay on larger screens, a page (.as-page) on a phone.
  view3d:{shell:'#glOverlay',head:'#glOverlay',body:'#glBody',title:'html.019',from:'#bottomNav [data-nav="3d"]'},
  export:{shell:'#exportOverlay',head:'#exportOverlay .disc-panel',body:'#exportOverlay .disc-body',title:'jigset.015',from:'#exportBtn'},
};
const SLIDE_MS=240;
const isSplit=name=>!!PAGES[name].split;
const views={}; // name -> {el, title, body, homes: [[element, mark of its place in the panel]], opener, scroll}
let settle=null; // ends the running slide at once

export function currentPage(){return S.pages.at(-1)??null;}
// False where there are no pages: the caller shows its panel instead. enter, for a screen of its own, gets it
// ready before it slides in and returns what to do once it is gone.
export function openPage(name,enter){
  if(!COMPACT.matches)return false;
  if(settle)settle();
  if(currentPage()===name)return true;
  if(S.pages.includes(name)){trimPages(S.pages.indexOf(name)+1,false);syncHistory();return true;}
  const view=views[name],{content}=PAGES[name];
  view.opener=document.activeElement;view.back.querySelector('span').textContent=t('ui.back');
  if(isSplit(name)){showSplit(view);return true;}
  if(PAGES[name].shell){showShell(name,view,enter);return true;}
  view.homes=(typeof content==='function'?content():content).map(s=>{
    const part=$(s),mark=document.createComment(name);
    part.before(mark);view.body.append(part);
    if(part.tagName==='DETAILS')part.open=true; // there is room for it; the summary of the layers is the title
    return[part,mark];
  });
  view.title.textContent=t(PAGES[name].title);
  $('#pages').append(view.el);view.el.hidden=false; // the last one is on top
  view.body.scrollTop=view.scroll;
  S.pages.push(name);syncCovered();syncHistory();
  view.title.focus({preventScroll:true}); // not a field, which would bring up the keyboard
  slide(view.el,true);
  return true;
}
// The canvas gets its size as a preview at once; only the settings slide.
function showSplit(view){
  document.body.toggleAttribute('data-detail',true);
  S.pages.push('detail');syncCovered();syncHistory();
  view.leave=previewView();renderToolBar();
  view.body.scrollTop=0;view.title.focus({preventScroll:true});
  slide(view.el,true);
}
function showShell(name,view,enter){
  view.title.textContent=t(PAGES[name].title);
  view.el.classList.add('open','as-page');view.body.scrollTop=0;
  S.pages.push(name);syncCovered();syncHistory();
  view.leave=enter&&enter();
  view.title.focus({preventScroll:true});
  slide(view.el,true);
}
export function closePage(){closeTo(S.pages.length-1);}
export function closeAllPages(animate=true){closeTo(0,animate);}
// The page has done its work: back to where it was opened. Not when the user has left it meanwhile.
export function pageDone(name){
  if(currentPage()!==name)return false;
  closePage();return true;
}
function closeTo(depth,animate=true){
  if(depth<0||S.pages.length<=depth)return;
  trimPages(depth,animate);syncHistory();
}
// Closes the pages above depth; only the top one is seen sliding out.
function trimPages(depth,animate){
  if(settle)settle();
  const closed=S.pages.splice(depth),top=views[closed.at(-1)],first=closed[0];
  closed.forEach(name=>{views[name].scroll=views[name].body.scrollTop;});
  closed.slice(0,-1).forEach(putAway);
  top.el.inert=true;syncCovered();
  const opener=views[first].opener,usable=opener&&opener!==document.body&&opener.getClientRects().length&&!closed.some(n=>views[n].el.contains(opener));
  const focus=()=>(usable?opener:$(PAGES[first].from)||$('#moreBtn')).focus({preventScroll:true});
  const split=isSplit(closed.at(-1)),done=()=>{putAway(closed.at(-1));if(split)focus();}; // its opener is hidden until then
  if(!split)focus();
  if(animate)slide(top.el,false,done);else done();
}
function putAway(name){
  const view=views[name];
  if(isSplit(name)){
    document.body.removeAttribute('data-detail');view.el.inert=false;
    closeAlign(); // lining up goes on between the settings and the canvas: it ends with them
    view.leave();renderToolBar();
    return;
  }
  if(PAGES[name].shell){
    view.el.classList.remove('open','as-page');view.el.inert=false;
    if(view.leave)view.leave();
    return;
  }
  view.el.hidden=true;view.homes.forEach(([part,mark])=>mark.replaceWith(part));view.homes=[];
}
// A timer ends the slide: an animation of a page in the background may never report its end.
function slide(el,entering,done=()=>{}){
  if(matchMedia('(prefers-reduced-motion:reduce)').matches){done();return;}
  const steps=[{transform:'translateX(100%)'},{transform:'none'}];
  const run=el.animate(entering?steps:steps.reverse(),{duration:SLIDE_MS,easing:'cubic-bezier(.2,.7,.3,1)',fill:'both'});
  const timer=setTimeout(()=>settle(),SLIDE_MS+20);
  settle=()=>{clearTimeout(timer);settle=null;done();run.cancel();};
}
// Everything below the top page is out of reach. data-covered lets closeModal() keep it so.
function syncCovered(){
  const covered=S.pages.some(name=>!isSplit(name)); // the preview of the settings stays in use
  document.querySelectorAll('.topbar,#main,.bottombar').forEach(el=>{
    el.toggleAttribute('data-covered',covered);
    el.inert=covered||!!S.modalOpen;
  });
  S.pages.forEach((name,i)=>{views[name].el.inert=i<S.pages.length-1;});
}

/* ---------- browser history ----------
   One entry for each open page, numbered in its state. S.pages is what counts: the screen changes first
   and the history follows. A step the app takes itself comes back as a popstate, which only checks
   whether the pages have changed again since. */
let travelling=false;
function historyDepth(){return Number(history.state&&history.state.ojsDepth)||0;}
function syncHistory(){
  if(travelling)return;
  const depth=historyDepth(),want=S.pages.length;
  try{
    for(let d=depth+1;d<=want;d++)history.pushState({ojsDepth:d},'');
    if(depth>want){travelling=true;history.go(want-depth);}
  }catch(e){travelling=false;/* no history here (some embedded browsers): the pages work without the system's back */}
}
function onPopState(e){
  if(travelling){travelling=false;syncHistory();return;}
  const depth=historyDepth();
  if(depth<S.pages.length){
    const overlay=$('.overlay.open:not(.as-page)');
    // something is open over the page: that is what the user leaves
    if(S.modalOpen)document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    else if(overlay)overlay.querySelector('[data-close]').click();
    else if(currentPage()==='view3d'&&stepBack3D());
    else trimPages(depth,!e.hasUAVisualTransition); // the browser may have shown its own transition
  }
  syncHistory(); // also a step forward: a closed page does not open again
}

/* ---------- init: build the pages (called once by app.js) ---------- */
const headHTML=name=>'<header class="page-head"><button class="page-back"><i aria-hidden="true"></i><span></span></button>'
  +'<h2 class="page-title" id="page-'+name+'" tabindex="-1"></h2></header>';
// In the header of the 3D page, so that its panel needs no room for them.
const UNDO_HTML='<div class="page-acts"><button class="tbtn icon" data-do="undo" data-i18n-attr="aria-label:html.001"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3"/></svg></button>'
  +'<button class="tbtn icon" data-do="redo" data-i18n-attr="aria-label:html.002"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l5 5-5 5M20 10H10a5 5 0 0 0 0 10h3"/></svg></button></div>';
export function initPages(){
  for(const name of Object.keys(PAGES)){
    if(isSplit(name))continue;
    const{shell,head,body}=PAGES[name];
    if(shell){
      $(head).insertAdjacentHTML('afterbegin',headHTML(name));
      if(name==='view3d'){$(head).querySelector('.page-head').insertAdjacentHTML('beforeend',UNDO_HTML);applyI18n($(head));}
      const el=$(shell),back=el.querySelector('.page-back');back.onclick=closePage;
      views[name]={el,back,title:el.querySelector('.page-title'),body:$(body),homes:[],opener:null,scroll:0};
      continue;
    }
    const el=document.createElement('section');
    el.className='page';el.dataset.page=name;el.hidden=true;el.setAttribute('aria-labelledby','page-'+name);
    el.innerHTML=headHTML(name)+'<div class="panel-body page-body"></div>';
    $('#pages').append(el);
    const back=el.querySelector('.page-back');back.onclick=closePage;
    views[name]={el,back,title:el.querySelector('.page-title'),body:el.querySelector('.page-body'),homes:[],opener:null,scroll:0};
  }
  views.detail={el:$('#editPanel'),back:$('#detailBack'),title:$('#detailTitle'),body:$('#editBody'),homes:[],opener:null,scroll:0};
  $('#detailBack').onclick=closePage;
  $('#detailUndo').onclick=()=>$('#undoBtn').click();
  $$('[data-do]').forEach(b=>b.onclick=()=>$('#'+b.dataset.do+'Btn').click());
  window.addEventListener('popstate',onPopState);
  COMPACT.addEventListener('change',()=>{if(!COMPACT.matches)closeAllPages(false);});
  // On the way down: a draft under the page is out of sight, so this Esc must not end it.
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||!S.pages.length||S.modalOpen||$('.overlay.open:not(.as-page)'))return;
    if(isSplit(currentPage())&&(S.align||S.pick||S.penDraft||S.cutoutPicking||S.measureDraft.length))return; // in view there: it ends first
    e.preventDefault();e.stopPropagation();
    if(currentPage()!=='view3d'||!stepBack3D())closePage();
  },true);
  syncHistory(); // after a reload the history may still stand on a page
}

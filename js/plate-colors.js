// Open Jig Studio — plate colours: the palette, its swatches in the panels and the layer list.
import { refresh } from './canvas2d.js';
import { $$, S, objectPlates, pushHistory } from './state.js';
import { t } from './i18n.js';

/* inst.color holds a key of this table, or null for the colour of the theme. The keys are stored in
   project files, so they cannot be renamed. The colours keep clear of the ones that mean something
   on the canvas: the selection, the red of removed material and the teal of the chassis. */
export const PLATE_COLORS={
  yellow:'#e6c84f',orange:'#e2914f',pink:'#e09bbd',purple:'#9d7fd0',
  indigo:'#5a68b8',lime:'#b4cc5a',green:'#5f9c62',grey:'#98a1ab'
};
export function plateColorKey(v){return Object.hasOwn(PLATE_COLORS,v)?v:null;}
export function plateFill(inst){return PLATE_COLORS[inst.color]||null;}
// A darker shade for edges and the sides in 3D.
export function darkShade(hex,k=0.6){
  return '#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*k).toString(16).padStart(2,'0')).join('');
}
// Colour shared by the plates: a key, null for the theme colour, undefined when they differ.
export function commonColor(plates){
  const c=plates[0].color??null;
  return plates.every(i=>(i.color??null)===c)?c:undefined;
}
function colorDotStyle(color){return color?' style="background:'+PLATE_COLORS[color]+'"':'';}
// Without a colour an uncut plate is dark carbon and a jig is light.
function carbonClass(plates){return plates.some(i=>i.isJig)?'':' carbon';}
export function swatchesHTML(plates){
  const current=commonColor(plates);
  return '<div class="swatches" role="group" aria-label="'+t('color.title')+'">'
    +[null,...Object.keys(PLATE_COLORS)].map(c=>{
      const name=t('color.'+(c||'theme'));
      return '<button class="swatch'+(c?'':' theme'+carbonClass(plates))+'" data-color="'+(c||'')+'" aria-pressed="'+(c===current)+'" aria-label="'+name+'" title="'+name+'"><i'+colorDotStyle(c)+'></i></button>';
    }).join('')+'</div>';
}
export function colorFieldHTML(plates){
  return '<div class="field" style="margin-top:10px"><label>'+t('color.title')+'</label>'+swatchesHTML(plates)+'</div>';
}
// Wire the swatches inside root: one click colours all the plates.
export function bindSwatches(root,plates){
  $$(root+' [data-color]').forEach(b=>b.onclick=()=>{
    pushHistory();
    plates.forEach(i=>{i.color=plateColorKey(b.dataset.color);});
    S.colorFor=null;refresh();
  });
}

/* ---------- layer list ----------
   The dot of a row opens the swatches below it. S.colorFor is the row: a plate uid or 'o' + object id. */
export function colorDotHTML(row,plates){
  const c=commonColor(plates);
  return '<button class="color-dot'+carbonClass(plates)+(c===undefined?' mixed':'')+'" data-color-row="'+row+'" aria-expanded="'+(S.colorFor===String(row))+'" aria-label="'+t('color.change')+'" title="'+t('color.change')+'"><i'+colorDotStyle(c)+'></i></button>';
}
export function colorTrayHTML(row,plates){
  return S.colorFor===String(row)?'<div class="color-tray" id="colorTray">'+swatchesHTML(plates)+'</div>':'';
}
export function bindColorDots(){
  $$('#layerList [data-color-row]').forEach(b=>b.onclick=()=>{
    const row=b.dataset.colorRow;
    S.colorFor=S.colorFor===row?null:row;refresh();
    const again=$$('#layerList [data-color-row]').find(x=>x.dataset.colorRow===row);if(again)again.focus();
  });
  if(S.colorFor===null)return;
  bindSwatches('#colorTray',S.colorFor[0]==='o'?objectPlates(parseInt(S.colorFor.slice(1))):S.instances.filter(i=>i.uid===parseInt(S.colorFor)));
}

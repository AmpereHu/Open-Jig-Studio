// Open Jig Studio — cutting layout (nesting) on sheets.
import { downloadNestDXF } from './exporters.js';
import { $, S, bboxOf, escapeHTML, fmt, instArea, pointInPoly, noteHTML, statHTML } from './state.js';
import { t } from './i18n.js';
import { cutHoles } from './geometry.js';
import { darkShade, plateFill } from './plate-colors.js';

/* ---------- nesting ---------- */
export function sheetDims(){
  const preset=$('#sheetPreset').value;
  if(preset!=='custom'){const[w,h]=preset.split('x').map(Number);return{w,h};}
  return{w:Math.max(20,parseFloat($('#sheetW').value)||150),h:Math.max(20,parseFloat($('#sheetH').value)||100)};
}
export function nestGroup(items,sheet,kerf){
  // shelf packing, items may rotate 90°
  const sorted=items.slice().sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h));
  const sheets=[];const unplaced=[];
  function newSheet(){const s={shelves:[],placed:[]};sheets.push(s);return s;}
  sorted.forEach(it=>{
    const orients=[{w:it.w,h:it.h,rot:0},{w:it.h,h:it.w,rot:90}]
      .filter(o=>o.w+kerf*2<=sheet.w+0.001&&o.h+kerf*2<=sheet.h+0.001);
    if(!orients.length){unplaced.push(it);return;}
    let done=false;
    for(const sh of sheets){
      for(const shelf of sh.shelves){
        for(const o of orients){
          if(o.h<=shelf.h+0.001&&shelf.x+o.w+kerf<=sheet.w-kerf+0.001){
            sh.placed.push({it,x:shelf.x,y:shelf.y,w:o.w,h:o.h,rot:o.rot});
            shelf.x+=o.w+kerf;done=true;break;
          }
        }
        if(done)break;
      }
      if(done)break;
      // new shelf on this sheet
      const usedY=sh.shelves.length?sh.shelves[sh.shelves.length-1].y+sh.shelves[sh.shelves.length-1].h+kerf:kerf;
      const o=orients.slice().sort((a,b)=>a.h-b.h).find(o=>usedY+o.h<=sheet.h-kerf+0.001);
      if(o){
        const shelf={y:usedY,h:o.h,x:kerf+o.w+kerf};
        sh.shelves.push(shelf);
        sh.placed.push({it,x:kerf,y:usedY,w:o.w,h:o.h,rot:o.rot});
        done=true;break;
      }
    }
    if(!done){
      const sh=newSheet();
      const o=orients.slice().sort((a,b)=>a.h-b.h)[0];
      sh.shelves.push({y:kerf,h:o.h,x:kerf+o.w+kerf});
      sh.placed.push({it,x:kerf,y:kerf,w:o.w,h:o.h,rot:o.rot});
    }
  });
  return{sheets,unplaced};
}

export function runNest(){
  const sheet=sheetDims(),kerf=Math.max(0,parseFloat($('#kerf').value)||0);
  const vis=S.instances.filter(i=>i.visible);
  const groups=[1.5,3].map(thick=>{
    const items=vis.filter(i=>i.thick===thick).map(inst=>{
      const bb=bboxOf(inst.outline);
      // ox/oy: bounding-box centre; cut jigs keep plate-local coords, so the outline is not centred at 0,0
      return{inst,w:bb.w,h:bb.h,ox:(bb.x0+bb.x1)/2,oy:(bb.y0+bb.y1)/2,area:instArea(inst)};
    });
    const res=items.length?nestGroup(items,sheet,kerf):{sheets:[],unplaced:[]};
    return{thick,items,...res};
  });
  S.lastNest={sheet,kerf,groups};
  const totalSheets=groups.reduce((s,g)=>s+g.sheets.length,0);
  const totalArea=groups.reduce((s,g)=>s+g.items.reduce((a,i)=>a+i.area,0),0);
  const placedArea=groups.reduce((s,g)=>s+g.sheets.reduce((a,sh)=>a+sh.placed.reduce((x,p)=>x+p.it.area,0),0),0);
  const util=totalSheets?placedArea/(totalSheets*sheet.w*sheet.h)*100:0;
  const unplaced=groups.reduce((s,g)=>s+g.unplaced.length,0);
  const stat=(label,value,unit)=>statHTML(label,value+' <small>'+unit+'</small>','stat');
  $('#nestStats').innerHTML=
    stat(t('nesting.001'),vis.length,t('nesting.002'))
    +stat(t('nesting.003'),totalSheets,t('nesting.004')+' '+sheet.w+'×'+sheet.h)
    +stat(t('nesting.005'),fmt(util,1),'%')
    +groups.filter(g=>g.items.length).map(g=>stat(g.thick+t('nesting.006'),g.items.length,t('nesting.007')+' '+g.sheets.length+' '+t('nesting.008'))).join('')
    +(unplaced?'<div class="stat" style="border-color:var(--spring-border)"><div class="k" style="color:var(--red)">'+t('nesting.009')
      +'</div><div class="v" style="color:var(--red)">'+unplaced+' <small>'+t('nesting.010')+'</small></div></div>':'');
  $('#nestSheets').innerHTML=groups.map(g=>g.sheets.map((sh,si)=>{
    const shapes=sh.placed.map(p=>{
      const inst=p.it.inst,cx=p.x+p.w/2,cy=p.y+p.h/2,fill=plateFill(inst);
      const d='M'+inst.outline.map(pt=>fmt(pt[0],2)+' '+fmt(pt[1],2)).join('L')+'Z';
      const slotD=inst.slots.map(s=>'M'+s.map(pt=>fmt(pt[0],2)+' '+fmt(pt[1],2)).join('L')+'Z').join(' ');
      const holes=cutHoles(inst.holes,inst.slots).filter(h=>pointInPoly(h[0],h[1],inst.outline))
        .map(h=>'<circle cx="'+fmt(h[0],2)+'" cy="'+fmt(h[1],2)+'" r="'+fmt(h[2],2)+'" style="fill:var(--mat)"/>').join('');
      return '<g transform="translate('+fmt(cx,2)+' '+fmt(cy,2)+') scale(1 -1) rotate('+p.rot+') translate('+fmt(-p.it.ox,3)+' '+fmt(-p.it.oy,3)+')">'
        +'<path d="'+d+' '+slotD+'" fill-rule="evenodd" style="fill:'+(fill||'var(--plate-fill)')+';stroke:'+(fill?darkShade(fill):'var(--plate-stroke)')+'" stroke-width="0.6"/>'+holes+'</g>'
        +'<text x="'+fmt(cx,1)+'" y="'+fmt(cy+1.6,1)+'" font-size="4.6" font-weight="700" fill="#fff"'+(fill?' stroke="#1c2129" stroke-width="0.9" paint-order="stroke"':'')+' text-anchor="middle" font-family="IBM Plex Mono,monospace">#'+escapeHTML(inst.srcId)+'</text>';
    }).join('');
    return '<div class="sheet-card"><h3>'+g.thick+t('nesting.011')+(si+1)+' '+t('nesting.012')+'</h3>'
      +'<div class="sub">'+sheet.w+' × '+sheet.h+t('nesting.013')+kerf+t('nesting.014')+sh.placed.length+' '+t('nesting.015')+'</div>'
      +'<svg viewBox="0 0 '+sheet.w+' '+sheet.h+'" role="img" aria-label="'+g.thick+t('nesting.016')+(si+1)+' '+t('nesting.017')+'">'
      +'<defs><pattern id="grid'+g.thick+'-'+si+'" width="10" height="10" patternUnits="userSpaceOnUse">'
      +'<path d="M10 0H0V10" fill="none" style="stroke:var(--cv-grid-major)" stroke-width="0.4"/></pattern></defs>'
      +'<rect width="'+sheet.w+'" height="'+sheet.h+'" fill="url(#grid'+g.thick+'-'+si+')"/>'
      +shapes+'</svg></div>';
  }).join('')).join('')||noteHTML(t('nesting.018'));
}
export function openNest(){runNest();$('#nestOverlay').classList.add('open');}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initNesting(){
  $('#runNest').onclick=runNest;
  ['sheetPreset','sheetW','sheetH','kerf'].forEach(id=>document.getElementById(id).addEventListener('change',runNest));
  $('#openNest').onclick=openNest;
  $('#nestDxf').onclick=downloadNestDXF;
}

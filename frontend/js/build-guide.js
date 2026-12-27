// Open Jig Studio — the build guide: a parts list, what to cut out of every plate and where its jig goes, and how the
// parts go together. A sheet of paper in a dialog, in the language of the page; the browser prints it or saves it as
// PDF. What it says is worked out in build-plan.js; nothing here changes the design.
import { buildOrder, partPlan, sharePlates } from './build-plan.js';
import { BRAKE_COLORS, brakeCorners, brakePlace } from './brake-shape.js';
import { brakeAbout, brakeWork } from './brakes.js';
import { coilSpec, shortCoil } from './coils.js';
import { sawnPieces } from './flex-car.js';
import { coilName } from './spring-dialog.js';
import { holdGap, stlThickness } from './exporters.js';
import { rollerSpans } from './fit-check.js';
import { polygonDifferenceLoops, polygonIntersectionLoops } from './geometry.js';
import { currentLocale, listJoin, t } from './i18n.js';
import { holdPlan } from './jig-hold.js';
import { isPocket } from './jig-pocket.js';
import { coilSpan } from './motion.js';
import { linksNow } from './motion-panel.js';
import { plateLabel } from './objects.js';
import { screwAt, screwCounts, screwLong } from './screws.js';
import { pendingOpenings } from './slots.js';
import { $, D2R, S, bboxOf, bindModal, centroid, escapeHTML, fmt, openModal, pointInPoly, polyArea, toast, xform } from './state.js';
import { APP_VERSION } from './version.js';

const GUIDE={part:['#a9c7e4','#f0c98b','#b5d9b0','#dcb9dd','#f2b3a6','#bcd8d8'],off:'#eceef1',ink:'#22272e',cut:'#d0342c',jig:'#d98324',old:'#dfe3e8',now:'#a9c7e4'};
const YAW=25*D2R,TILT=38*D2R; // of the drawings that show the parts from above and in front
const mm1=v=>fmt(v,1),codeOf=k=>{let s='';for(k++;k>0;k=Math.floor((k-1)/26))s=String.fromCharCode(65+(k-1)%26)+s;return s;};
const n2=v=>fmt(v,2),pathOf=(loop,f=p=>p)=>'M'+loop.map(p=>{const[x,y]=f(p);return n2(x)+' '+n2(-y);}).join('L')+'Z';
const pathsOf=(loops,f)=>loops.map(l=>pathOf(l,f)).join('');
const circle=(x,y,r,style)=>'<circle cx="'+n2(x)+'" cy="'+n2(-y)+'" r="'+n2(r)+'" '+style+'/>';
const line=(a,b,style)=>'<line x1="'+n2(a[0])+'" y1="'+n2(-a[1])+'" x2="'+n2(b[0])+'" y2="'+n2(-b[1])+'" '+style+'/>';
const label=(x,y,s,fs,fill=GUIDE.ink,more='')=>'<text x="'+n2(x)+'" y="'+n2(-y+fs*0.35)+'" font-size="'+n2(fs)+'" text-anchor="middle" fill="'+fill+'" stroke="#fff" stroke-width="'+n2(fs*0.22)+'" paint-order="stroke" stroke-linejoin="round"'+more+'>'+escapeHTML(String(s))+'</text>';
const balloon=(x,y,s,fs,fill)=>circle(x,y,fs*0.82,'fill="'+fill+'"')+'<text x="'+n2(x)+'" y="'+n2(-y+fs*0.35)+'" font-size="'+n2(fs)+'" font-weight="700" text-anchor="middle" fill="#fff">'+escapeHTML(String(s))+'</text>';
const svg=(b,pad,body,alt,cls='')=>'<svg class="'+cls+'" role="img" aria-label="'+escapeHTML(alt)+'" viewBox="'+[b.x0-pad,-b.y1-pad,b.w+2*pad,b.h+2*pad].map(n2).join(' ')+'">'+body+'</svg>';

/* ---------- what there is ---------- */
function guideData(){
  const plates=S.instances.filter(i=>i.visible&&!isPocket(i)),stock=sharePlates(plates.map(partPlan));
  stock.forEach((s,k)=>{s.code=codeOf(k);s.parts.forEach((p,j)=>{p.code=s.parts.length>1?s.code+(j+1):s.code;p.stock=s;p.color=GUIDE.part[j%GUIDE.part.length];});});
  const parts=stock.flatMap(s=>s.parts),links=linksNow(),screws=S.screws.filter(s=>screwAt(s,plates));
  const coils=S.coils.filter(q=>plates.some(i=>i.uid===q.uid)),rollers=S.rollers.filter(r=>plates.some(i=>i.uid===r.uid&&i.holes[r.holeIdx]));
  const motions=S.motions.filter(m=>links.get(m.id)),bodies=new Map(motions.map(m=>[m.id,links.get(m.id).body||[]]));
  const brakes=S.brakes.filter(b=>plates.some(i=>i.uid===b.uid));
  return{plates,stock,parts,screws,coils,rollers,brakes,order:buildOrder(plates,screws,coils,motions,bodies),hidden:S.instances.filter(i=>!i.visible).length,pockets:S.instances.filter(i=>i.visible&&isPocket(i)),byUid:new Map(parts.map(p=>[p.inst.uid,p]))};
}
const partName=p=>p.inst.isJig?plateLabel(p.inst):t('guide.plateNo',{0:p.inst.srcId});
const sourceOf=s=>s.src?t('guide.plateNo',{0:s.src.id}):t('guide.ownShape');
const countBy=(list,key)=>{const n=new Map();list.forEach(v=>{const k=key(v);n.set(k,(n.get(k)||0)+1);});return[...n];};

/* ---------- the parts list ---------- */
function stockSVG(s){
  const edge=s.src?s.src.outline:s.parts[0].outline,b=bboxOf(edge),fs=Math.max(b.w/22,3.2);
  const holes=s.src?s.src.holes:s.parts[0].holes,slots=s.src?s.src.slots||[]:[];
  return svg(b,2,'<path d="'+pathsOf([edge,...slots])+'" fill-rule="evenodd" fill="'+GUIDE.off+'" stroke="#8b929b" stroke-width=".4"/>'
    +s.parts.map(p=>'<path d="'+pathsOf([p.outline,...p.inst.slots.map(l=>l.map(q=>[q[0]+p.d[0],q[1]+p.d[1]]))])+'" fill-rule="evenodd" fill="'+p.color+'" stroke="'+GUIDE.ink+'" stroke-width=".5"/>').join('')
    +holes.map(h=>circle(h[0],h[1],h[2],'fill="#fff" stroke="#8b929b" stroke-width=".3"')).join('')
    +s.parts.map(p=>{const c=centroid(p.outline);return label((c[0]+(p.box.x0+p.box.x1)/2)/2,(c[1]+(p.box.y0+p.box.y1)/2)/2,p.code,fs,GUIDE.ink,' font-weight="700"');}).join(''),sourceOf(s),'g-stock');
}
const workText=p=>listJoin([p.runs.length&&t('guide.nCuts',{0:p.runs.length}),p.drills.length&&t('guide.nDrills',{0:p.drills.length}),p.slots.length&&t('guide.nSlots',{0:p.slots.length})].filter(Boolean))||t('guide.noWork');
const row=cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';
const table=(heads,rows)=>'<table><thead><tr>'+heads.map(h=>'<th scope="col">'+escapeHTML(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
function listHTML(d){
  const plates=d.stock.map(s=>'<section class="g-plate"><div class="g-pic">'+stockSVG(s)+'</div><div><h3>'+s.code+'<span>'+escapeHTML(sourceOf(s)+t('punct.comma')+t('guide.thick',{0:fmt(s.thick,1)}))+'</span></h3>'
    +table([t('guide.part'),t('guide.name'),t('guide.size'),t('guide.work')],s.parts.map(p=>row(['<b>'+p.code+'</b>',escapeHTML(partName(p)),mm1(p.box.w)+' × '+mm1(p.box.h),escapeHTML(workText(p))])))+'</div></section>').join('');
  const small=[];
  screwCounts(d.screws,d.plates).forEach(([len,n])=>small.push([len===null?t('guide.screwLong'):t('guide.screw',{0:len}),n]));
  if(d.screws.length)small.push([t('guide.nut'),d.screws.length]);
  countBy(d.coils,q=>shortCoil(q)).forEach(([name,n])=>small.push([t('guide.coil',{0:name}),n]));
  const{flex,ballast}=S.corner;if(flex.on)['front','rear'].forEach(end=>{const q=flex[end],spec=S.springTable.coils.find(s=>s.key===q.spec)||S.springTable.coils[0];small.push([t('guide.flexCoil',{0:t('flex.'+end),1:coilName(spec)})+(q.cut<1?t('punct.comma')+t('flex.part',{0:Math.round(q.cut*100)}):''),q.n]);if(sawnPieces())small.push([t('guide.shaft',{0:t('flex.'+end)}),q.n]);});
  countBy(ballast,q=>q.g).forEach(([g,n])=>small.push([t('guide.ballast',{0:fmt(g,1)}),n]));
  countBy(d.rollers,r=>r.dia).forEach(([dia,n])=>small.push([t('guide.roller',{0:dia}),n]));
  countBy(d.rollers.filter(r=>r.lift),r=>r.lift).forEach(([v,n])=>small.push([t('guide.spacer',{0:fmt(v,1)}),n]));
  countBy(d.brakes,b=>t('guide.brake',{0:brakeAbout(b),1:mm1(b.w),2:mm1(b.l)})).forEach(([name,n])=>small.push([name,n]));
  countBy(d.brakes.filter(b=>b.lift),b=>b.lift).forEach(([v,n])=>small.push([t('guide.brakeSpacer',{0:fmt(v,1)}),n]));
  const jigs=d.parts.filter(p=>p.inst.isJig),prints=[...jigs.map(p=>[p.code,partName(p),stlThickness(p.inst)]),...d.pockets.map(i=>['',plateLabel(i),stlThickness(i)])];
  return'<h2>'+escapeHTML(t('guide.list'))+'</h2><p>'+escapeHTML(t('guide.buy',{0:d.stock.length,1:d.parts.length}))+'</p>'+plates
    +'<div class="g-two">'+(small.length?'<section><h3>'+escapeHTML(t('guide.small'))+'</h3>'+table([t('guide.item'),t('guide.count')],small.map(([a,n])=>row([escapeHTML(a),n])))+(d.screws.length?'<p class="g-note">'+escapeHTML(t('guide.nutNote'))+'</p>':'')+(d.rollers.length?'<p class="g-note">'+escapeHTML(t('guide.rollerNote'))+'</p>':'')+'</section>':'')
    +(prints.length?'<section><h3>'+escapeHTML(t('guide.jigs'))+'</h3>'+table([t('guide.part'),t('guide.name'),t('guide.jigThick')],prints.map(([c,name,h])=>row(['<b>'+c+'</b>',escapeHTML(name),fmt(h,1)+' mm'])))+'</section>':'')+'</div>';
}

/* ---------- cutting one plate ---------- */
// The jig round a part, in the coordinates of the part: {base, walls, nuts}, or null when it has none or cannot be built.
function jigOf(inst){
  const gap=holdGap(inst);if(gap===null)return null;
  try{
    const base=stlThickness(inst),plan=holdPlan(inst,base,gap);
    return{base:plan.layers.filter(l=>l.z1<=base+1e-9).at(-1).loops,walls:plan.layers.filter(l=>l.z0>=base-1e-9).flatMap(l=>l.loops),nuts:plan.nuts};
  }catch(err){return null;}
}
// What comes out of the same plate before p.
const earlier=p=>p.stock.parts.slice(0,p.stock.parts.indexOf(p)).filter(q=>!q.plain);
// mm² of the walls of a jig that stand where the plate still is, so that it does not go in.
function wallsInWay(p,jig){
  const left=gone=>gone.length?polygonDifferenceLoops(p.edge,gone):[p.edge],sum=loops=>loops.reduce((n,l)=>n+polyArea(l),0),rest=left(earlier(p).map(q=>q.outline)).filter(l=>polyArea(l)>0);
  return jig.walls.filter(w=>polyArea(w)>0).reduce((n,w)=>n+rest.reduce((m,r)=>m+Math.abs(sum(polygonIntersectionLoops(w.map(q=>[q[0]+p.d[0],q[1]+p.d[1]]),r))),0),0);
}
const nearestOn=(p,pts)=>{let best=null;for(let k=1;k<pts.length;k++){const a=pts[k-1],b=pts[k],dx=b[0]-a[0],dy=b[1]-a[1],f=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1))),q=[a[0]+dx*f,a[1]+dy*f],d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(!best||d<best.d)best={d,q};}return best.q;};
// Half way along a run, with the way out of the part.
function middleOf(run,ccw){
  let left=run.length/2;
  for(let k=1;k<run.pts.length;k++){
    const a=run.pts[k-1],b=run.pts[k],l=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(left<=l||k===run.pts.length-1)return{p:[a[0]+(b[0]-a[0])*left/l,a[1]+(b[1]-a[1])*left/l],n:[ccw*(b[1]-a[1])/l,-ccw*(b[0]-a[0])/l]};
    left-=l;
  }
}
/* The plate as it lies in its jig, seen from above. The numbers are those of cutText(): holes first, then openings, then
   the strokes of the saw, while the plate is still large enough to hold. */
function cutSVG(p){
  const flip=p.inst.flip?-1:1,own=q=>[(q[0]+p.d[0])*flip,q[1]+p.d[1]],at=q=>[q[0]*flip,q[1]],jig=jigOf(p.inst);
  const edge=p.edge.map(at),all=jig?[...edge,...jig.walls.flat().map(own)]:edge,b=bboxOf(all),fs=Math.max(b.w,b.h*1.7)/46,gone=earlier(p),ccw=(polyArea(p.outline)>0?1:-1),out=[],texts=[],taken=[];
  // words that would lie on others are left out: the text has them as well
  const put=(x,y,s,fill,size=fs)=>{const w=String(s).length*size*0.3,h=size*0.55;if(taken.some(q=>Math.abs(q[0]-x)<q[2]+w&&Math.abs(q[1]-y)<q[3]+h))return false;taken.push([x,y,w,h]);texts.push(label(x,y,s,size,fill));return true;};
  const mark=(x,y,n)=>{taken.push([x,y,fs*0.9,fs*0.9]);texts.push(balloon(x,y,n,fs,GUIDE.cut));};
  const thin='stroke="#5b6470" stroke-width="'+n2(fs*0.07)+'" stroke-dasharray="'+n2(fs*0.3)+' '+n2(fs*0.2)+'"';
  if(jig)out.push('<path d="'+pathsOf(jig.base,own)+'" fill-rule="evenodd" fill="'+GUIDE.jig+'" fill-opacity=".16" stroke="'+GUIDE.jig+'" stroke-width="'+n2(fs*0.08)+'"/>');
  out.push('<path d="'+pathsOf([edge])+'" fill="'+GUIDE.off+'" fill-opacity=".75" stroke="#8b929b" stroke-width="'+n2(fs*0.08)+'" stroke-dasharray="'+n2(fs*0.5)+' '+n2(fs*0.3)+'"/>');
  gone.forEach(q=>out.push('<path d="'+pathsOf([q.outline],at)+'" fill="#fff" stroke="#8b929b" stroke-width="'+n2(fs*0.08)+'" stroke-dasharray="'+n2(fs*0.2)+' '+n2(fs*0.3)+'"/>'));
  if(jig)out.push('<path d="'+pathsOf(jig.walls,own)+'" fill-rule="evenodd" fill="'+GUIDE.jig+'" fill-opacity=".75"/>');
  out.push('<path d="'+pathsOf([p.outline.map(at),...p.inst.slots.map(l=>l.map(own))])+'" fill-rule="evenodd" fill="'+GUIDE.now+'" stroke="'+GUIDE.ink+'" stroke-width="'+n2(fs*0.12)+'"/>');
  (p.src?p.src.holes:p.holes).filter(h=>!gone.some(q=>pointInPoly(h[0],h[1],q.outline))).forEach(h=>{const[x,y]=at(h);taken.push([x,y,h[2],h[2]]);out.push(circle(...at(h),h[2],'fill="#fff" stroke="#5b6470" stroke-width="'+n2(fs*0.07)+'"'));});
  if(jig)jig.nuts.map(own).forEach(q=>out.push(circle(...q,1.9,'fill="none" stroke="'+GUIDE.jig+'" stroke-width="'+n2(fs*0.2)+'"')));
  let n=0;
  p.drills.forEach(({h,near})=>{
    const c=at(h);near.forEach(o=>{const q=at(o.h);out.push(line(c,q,thin));});
    out.push(circle(...c,h[2],'fill="#fff" stroke="'+GUIDE.cut+'" stroke-width="'+n2(fs*0.2)+'"'));mark(c[0],c[1]+h[2]+fs*1.1,++n);
  });
  p.slots.forEach(s=>{
    const c=at(s.c);out.push('<path d="'+pathOf(s.poly,at)+'" fill="none" stroke="'+GUIDE.cut+'" stroke-width="'+n2(fs*0.2)+'"/>');mark(...c,++n);
  });
  p.runs.forEach(r=>{
    const{p:m,n:o}=middleOf(r,ccw),c=at([m[0]+o[0]*fs*1.5,m[1]+o[1]*fs*1.5]);
    out.push('<path d="M'+r.pts.map(q=>{const[x,y]=at(q);return n2(x)+' '+n2(-y);}).join('L')+(r.closed?'Z':'')+'" fill="none" stroke="'+GUIDE.cut+'" stroke-width="'+n2(fs*0.26)+'" stroke-linecap="round" stroke-linejoin="round"/>');
    mark(...c,++n);r.at=n;
  });
  p.runs.forEach(r=>{
    if(r.near&&r.near.d>=1){const h=at(r.near.h),q=at(nearestOn(r.near.h,r.pts));out.push(line(h,q,thin));}
    r.sides.forEach(s=>{
      const l=s.long,o=[ccw*(s.b[1]-s.a[1])/l,-ccw*(s.b[0]-s.a[0])/l],m=[(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2];
      [[0,1],[0,-1],[0.28,1],[-0.28,1],[0.28,-1],[-0.28,-1]].some(([f,k])=>put(...at([m[0]+(s.b[0]-s.a[0])*f+o[0]*fs*k,m[1]+(s.b[1]-s.a[1])*f+o[1]*fs*k]),mm1(l),GUIDE.cut,fs*0.85));
    });
  });
  // over all, below and to the left
  const box=bboxOf(p.outline.map(at)),y=b.y0-fs*1.6,x=b.x0-fs*1.6,dim='stroke="'+GUIDE.ink+'" stroke-width="'+n2(fs*0.08)+'"';
  out.push(line([box.x0,y],[box.x1,y],dim),line([box.x0,y-fs*0.4],[box.x0,y+fs*0.4],dim),line([box.x1,y-fs*0.4],[box.x1,y+fs*0.4],dim),line([x,box.y0],[x,box.y1],dim),line([x-fs*0.4,box.y0],[x+fs*0.4,box.y0],dim),line([x-fs*0.4,box.y1],[x+fs*0.4,box.y1],dim));
  texts.push(label((box.x0+box.x1)/2,y-fs*0.9,mm1(box.w),fs));
  texts.push('<g transform="rotate(-90 '+n2(x-fs*0.9)+' '+n2(-(box.y0+box.y1)/2)+')">'+label(x-fs*0.9,(box.y0+box.y1)/2,mm1(box.h),fs)+'</g>');
  const whole={x0:b.x0-fs*2.6,y0:b.y0-fs*2.6,x1:b.x1,y1:b.y1};whole.w=whole.x1-whole.x0;whole.h=whole.y1-whole.y0;
  return{html:svg(whole,fs*1.8,out.join('')+texts.join(''),p.code+' '+partName(p),'g-cut'),jig};
}
const nearText=near=>near.length>1?t('guide.nearTwo',{0:mm1(near[0].d),1:mm1(near[1].d)}):near.length?t('guide.nearOne',{0:mm1(near[0].d)}):'';
const sentence=list=>list.filter(Boolean).join(t('punct.comma'))+t('punct.period');
function cutText(p){
  const out=[];
  p.drills.forEach(({h,near})=>out.push(sentence([t('guide.drill',{0:fmt(h[2]*2,1)}),nearText(near)])));
  p.slots.forEach(s=>out.push(sentence([t('guide.slot',{0:mm1(s.w),1:mm1(s.h)}),nearText(s.near)])));
  p.runs.forEach(r=>{
    const longs=r.sides.map(s=>mm1(s.long));
    out.push(sentence([t(r.closed?'guide.cutRound':r.sides.length===1&&r.length-r.sides[0].long<0.1?'guide.cutStraight':'guide.cutBent',{0:mm1(r.length)}),longs.length>1&&t('guide.sides',{0:listJoin(longs)}),r.near&&r.near.d>=1&&t('guide.nearCut',{0:mm1(r.near.d)})]));
  });
  return out;
}
function jigText(p,jig){
  if(!p.inst.isJig)return t('guide.jigNone');
  if(p.inst.template)return t('guide.jigTemplate');
  if(!jig)return t('guide.jigFlat');
  return[t(p.inst.flip?'guide.jigTurned':'guide.jigIn'),jig.nuts.length?t('guide.jigBolts',{0:jig.nuts.length}):t('guide.jigClamp')].join(' ');
}
function cutsHTML(d){
  const work=d.parts.filter(p=>!p.plain);if(!work.length)return'';
  return'<h2 class="g-page">'+escapeHTML(t('guide.cutting'))+'</h2><p class="g-key">'+[['#a9c7e4','guide.keyKeep'],['#e3e6ea','guide.keyOff'],[GUIDE.cut,'guide.keyCut'],[GUIDE.jig,'guide.keyJig']].map(([c,k])=>'<span><i style="background:'+c+'"></i>'+escapeHTML(t(k))+'</span>').join('')+'</p>'
    +work.map(p=>{
      const{html,jig}=cutSVG(p),rest=p.stock.parts.slice(p.stock.parts.indexOf(p)+1).filter(q=>!q.plain);
      return'<section class="g-block"><h3>'+p.code+'<span>'+escapeHTML(partName(p)+t('punct.comma')+t('guide.from',{0:sourceOf(p.stock)}))+'</span></h3>'+html
        +'<p>'+escapeHTML(jigText(p,jig))+'</p><ol>'+cutText(p).map(s=>'<li>'+escapeHTML(s)+'</li>').join('')+'</ol>'
        +(rest.length?'<p class="g-note">'+escapeHTML(t('guide.keepRest',{0:listJoin(rest.map(q=>q.code))}))+'</p>':'')
        +(jig&&wallsInWay(p,jig)>0.5?'<p class="g-bad">'+escapeHTML(t('guide.wallInWay'))+'</p>':'')
        +(p.outside>0.05?'<p class="g-bad">'+escapeHTML(t('guide.outside',{0:mm1(p.outside)}))+'</p>':'')+'</section>';
    }).join('');
}

/* ---------- putting it together ---------- */
const viewed=(x,y,z)=>{const c=Math.cos(YAW),s=Math.sin(YAW);return[x*c-y*s,(x*s+y*c)*Math.sin(TILT)+z*Math.cos(TILT)];};
const away=(x,y)=>x*Math.sin(YAW)+y*Math.cos(YAW);
const shade=(hex,f)=>'#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*f).toString(16).padStart(2,'0')).join('');
const ring=(x,y,r,n=20)=>Array.from({length:n},(_,k)=>[x+r*Math.cos(k*2*Math.PI/n),y+r*Math.sin(k*2*Math.PI/n)]);
// A flat body from z0 to z1: its underside, the walls that face the viewer, its top. loops[0] is the outline.
function slabSVG(loops,z0,z1,fill,seen,width=.25){
  const at=z=>p=>viewed(p[0],p[1],z),d=z=>pathsOf(loops,at(z)),dark=shade(fill,.62),walls=[];
  loops.forEach((l,k)=>{
    const turn=(polyArea(l)>0?1:-1)*(k?-1:1);
    l.forEach((a,i)=>{const b=l[(i+1)%l.length],nx=turn*(b[1]-a[1]),ny=-turn*(b[0]-a[0]);if(away(nx,ny)<0)walls.push('M'+[at(z0)(a),at(z0)(b),at(z1)(b),at(z1)(a)].map(q=>n2(q[0])+' '+n2(-q[1])).join('L')+'Z');});
    l.forEach(p=>seen.push(at(z0)(p),at(z1)(p)));
  });
  return'<path d="'+d(z0)+'" fill-rule="evenodd" fill="'+shade(fill,.5)+'"/><path d="'+walls.join('')+'" fill="'+dark+'" stroke="'+dark+'" stroke-width=".1"/><path d="'+d(z1)+'" fill-rule="evenodd" fill="'+fill+'" stroke="'+GUIDE.ink+'" stroke-width="'+width+'"/>';
}
/* The parts so far, with those of a step lifted off and apart. lift: uid -> mm; now: uids in colour; screws: ids with their
   number; rollers: shown as well. */
function sceneSVG(d,uids,{now=[],lift=new Map(),screws=[],coils=[],rollers=[],brakes=[]},alt){
  const items=[],seen=[],up=uid=>lift.get(uid)||0,plate=uid=>d.byUid.get(uid).inst,top=[];
  uids.forEach(uid=>{
    const i=plate(uid),z=i.z+up(uid),w=p=>xform(i,p),loops=[i.outline.map(w),...i.slots.map(s=>s.map(w)),...d.byUid.get(uid).inst.holes.filter(h=>!i.slots.some(s=>s.some(q=>Math.hypot(q[0]-h[0],q[1]-h[1])<h[2]))).map(h=>ring(...w(h),h[2],14))];
    items.push({z,far:away(...centroid(loops[0])),html:slabSVG(loops,z,z+i.thick,now.includes(uid)?GUIDE.now:GUIDE.old,seen)});
  });
  coils.forEach(q=>{
    const i=plate(q.uid),spec=coilSpec(q),{a:A,b:B}=coilSpan(i,q),z=A[2]+up(q.uid),l=Math.hypot(B[0]-A[0],B[1]-A[1])||1,ux=(B[0]-A[0])/l,uy=(B[1]-A[1])/l,r=spec.od/2,turns=6,pts=[];
    for(let k=0;k<=turns*12;k++){const f=k/(turns*12),v=k*Math.PI/6;pts.push(q.stand?viewed(A[0]+r*Math.cos(v),A[1]+r*Math.sin(v),z+(B[2]-A[2])*f):viewed(A[0]+ux*l*f-uy*r*Math.cos(v),A[1]+uy*l*f+ux*r*Math.cos(v),z+r*Math.sin(v)));}
    seen.push(...pts);const way='M'+pts.map(p=>n2(p[0])+' '+n2(-p[1])).join('L');
    items.push({z:q.stand?Math.min(z,z+B[2]-A[2])+0.01:z+r,far:away(...A),html:'<path d="'+way+'" fill="none" stroke="'+GUIDE.ink+'" stroke-width=".8"/><path d="'+way+'" fill="none" stroke="'+(spec.color==='#2b2b2e'?'#6a7079':spec.color)+'" stroke-width=".5"/>'});
  });
  brakes.forEach(b=>{const q=brakePlace(b,plate(b.uid)),loop=brakeCorners(b,q);items.push({z:q.low-0.02,far:away(...q.at),html:slabSVG([loop],q.low,q.top,BRAKE_COLORS[b.sponge],seen)});});
  rollers.forEach(r=>{
    const i=plate(r.uid),c=xform(i,i.holes[r.holeIdx]),{wheel:[z0,z1],hub:[h0,h1]}=rollerSpans(r,i),under=r.side==='bottom';
    const hub=[Math.min(h0,z0),z0],end=[z1,Math.max(h1,z1)],wheel={z:z0,far:away(...c),html:(hub[1]>hub[0]?slabSVG([ring(...c,1.5)],...hub,'#b9bec5',seen):'')+slabSVG([ring(...c,r.dia/2,36)],z0,z1,'#7fb9a8',seen)+(end[1]>end[0]?slabSVG([ring(...c,1.5)],...end,'#b9bec5',seen):'')};
    if(under)wheel.z-=0.01;items.push(wheel);
  });
  items.sort((a,b)=>a.z-b.z||b.far-a.far);
  const marks=[],b0=bboxOf(seen),fs=Math.max(b0.w,b0.h*1.4)/46,taken=[];
  screws.forEach(id=>{
    const s=d.screws.find(q=>q.id===id),at=screwAt(s,d.plates),on=s.holes.filter(h=>uids.includes(h.uid)).map(h=>plate(h.uid)),z0=Math.min(...on.map(i=>i.z+up(i.uid))),z1=Math.max(...on.map(i=>i.z+i.thick+up(i.uid)));
    const lo=viewed(...at,z0-3),hi=viewed(...at,z1+3),cap=(z,h)=>slabSVG([ring(...at,h?1.9:2.3,h?16:6)],z,z+(h?1.5:1.6),h?'#aab1ba':'#c9a14a',[],.15),headUp=s.head!=='bottom';
    marks.push('<line x1="'+n2(lo[0])+'" y1="'+n2(-lo[1])+'" x2="'+n2(hi[0])+'" y2="'+n2(-hi[1])+'" stroke="'+GUIDE.cut+'" stroke-width="'+n2(fs*0.09)+'" stroke-dasharray="'+n2(fs*0.45)+' '+n2(fs*0.25)+'"/>',cap(z0-4.6,!headUp),cap(z1+3,headUp));
    seen.push(viewed(...at,z0-4.6));top.push({id,p:viewed(...at,z1+4.6)});
  });
  top.sort((a,b)=>a.p[1]-b.p[1]).forEach(({id,p})=>{
    let y=p[1]+fs*1.1;while(taken.some(q=>Math.hypot(q[0]-p[0],q[1]-y)<fs*1.75))y+=fs*0.4;
    taken.push([p[0],y]);seen.push([p[0],y+fs]);
    marks.push('<line x1="'+n2(p[0])+'" y1="'+n2(-p[1])+'" x2="'+n2(p[0])+'" y2="'+n2(-y)+'" stroke="'+GUIDE.cut+'" stroke-width="'+n2(fs*0.08)+'"/>',balloon(p[0],y,id,fs*0.85,GUIDE.cut));
  });
  now.forEach(uid=>{const p=d.byUid.get(uid),i=p.inst,c=xform(i,centroid(i.outline)),q=viewed(...c,i.z+i.thick+up(uid));marks.push(label(...q,p.code,fs*1.05,GUIDE.ink,' font-weight="700"'));});
  return svg(bboxOf(seen),fs*1.2,items.map(i=>i.html).join('')+marks.join(''),alt,'g-scene');
}
// The screws of a step in groups that are put in the same way.
function screwLines(d,ids){
  const groups=new Map();
  ids.forEach(id=>{const s=d.screws.find(q=>q.id===id),len=screwLong(s,d.plates)?.len??null,k=s.kind+s.head+len;if(!groups.has(k))groups.set(k,{s,len,ids:[]});groups.get(k).ids.push(id);});
  return[...groups.values()].map(({s,len,ids:own})=>sentence([t('guide.screws',{0:listJoin(own.map(String))}),len===null?t('guide.screwLong'):t('guide.lenOf',{0:len}),t(s.head==='bottom'?'guide.headDown':'guide.headUp'),t(s.kind==='axle'?'guide.axle':'guide.fixed')]));
}
function stepsHTML(d){
  if(d.plates.length<2)return'';
  const code=u=>d.byUid.get(u).code,done=[],doneCoils=[],out=[],{steps}=d.order;
  steps.forEach((s,k)=>{
    const text=[],zs=[...new Set(s.uids.map(u=>d.byUid.get(u).inst.z))].sort((a,b)=>a-b),lift=new Map(s.uids.map(u=>[u,(k?16:0)+zs.indexOf(d.byUid.get(u).inst.z)*9]));
    if(s.uids.length>1){text.push(t('guide.stack',{0:listJoin(s.uids.map(code))}));text.push(...screwLines(d,s.inner));}
    if(s.before.length)text.push(t('guide.before',{0:listJoin(s.before.map(String))}));
    if(k)text.push(t(s.screws.length?'guide.place':'guide.placeLoose',{0:listJoin(s.uids.map(code))}));
    else if(s.uids.length===1)text.push(t('guide.first',{0:code(s.uids[0])}));
    const own=s.coils.map(id=>d.coils.find(q=>q.id===id)).filter(Boolean);
    countBy(own,shortCoil).forEach(([name,n])=>text.push(t('guide.putCoil',{0:name,1:n})));
    text.push(...screwLines(d,s.screws));
    s.motions.forEach(id=>{const m=S.motions.find(q=>q.id===id);text.push(t({turn:'guide.tryTurn',slide:'guide.trySlide',tilt:'guide.tryTilt'}[m.kind],{0:m.name}));});
    done.push(...s.uids);
    const fig=sceneSVG(d,done,{now:s.uids,lift,screws:[...s.inner,...s.screws],coils:[...doneCoils,...own]},t('guide.step',{0:k+1}));doneCoils.push(...own);
    out.push([t('guide.step',{0:k+1}),listJoin(s.uids.map(u=>code(u)+' '+partName(d.byUid.get(u)))),fig,text]);
  });
  const text=countBy(d.rollers,r=>[r.dia,r.side==='bottom'?'guide.under':'guide.above',r.lift||0].join('|')).map(([k,n])=>{const[dia,side,v]=k.split('|');return sentence([t('guide.putRoller',{0:dia,1:n}),t(side),+v&&t('guide.withSpacer',{0:fmt(+v,1)})]);});
  d.brakes.forEach(b=>text.push(sentence([t('guide.putBrake',{0:brakeAbout(b),1:d.byUid.get(b.uid).code}),...brakeWork(b)])));
  if(d.screws.length)text.push(t('guide.checkScrews'));
  out.push([t('guide.last'),'',sceneSVG(d,done,{coils:doneCoils,rollers:d.rollers,brakes:d.brakes},t('guide.last')),text]);
  return'<h2 class="g-page">'+escapeHTML(t('guide.assembly'))+'</h2><p>'+escapeHTML(t('guide.assemblyNote'))+'</p>'
    +out.map(([head,sub,fig,lines])=>'<section class="g-block"><h3>'+escapeHTML(head)+'<span>'+escapeHTML(sub)+'</span></h3>'+fig+'<ol>'+lines.map(s=>'<li>'+escapeHTML(s)+'</li>').join('')+'</ol></section>').join('');
}

/* ---------- the sheet ---------- */
const projectTitle=()=>(S.projectMeta.name||'').trim()||t('guide.title');
function guideHTML(){
  const d=guideData(),notes=[pendingOpenings()||S.auxLines.length?t('guide.pending'):'',d.hidden?t('guide.hidden',{0:d.hidden}):''].filter(Boolean);
  return'<header><h1>'+escapeHTML(projectTitle())+'</h1><p>'+escapeHTML([t('guide.title'),new Date().toLocaleDateString(currentLocale()),'Open Jig Studio '+APP_VERSION].join(t('punct.sep')))+'</p><p class="g-note">'+escapeHTML(t('guide.foot'))+'</p></header>'
    +notes.map(s=>'<p class="g-bad">'+escapeHTML(s)+'</p>').join('')+(d.parts.length?listHTML(d)+cutsHTML(d)+stepsHTML(d):'<p>'+escapeHTML(t('guide.empty'))+'</p>');
}
function openGuide(){
  if(!S.instances.some(i=>i.visible&&!isPocket(i))){toast(t('guide.empty'));return;}
  $('#guideSheet').innerHTML=guideHTML();openModal($('#guideOverlay'),$('#guidePrint'));
}
// The name of the page is the name the browser gives the PDF.
function printGuide(){
  const was=document.title;document.title=projectTitle();
  addEventListener('afterprint',()=>{document.title=was;},{once:true});print();
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initBuildGuide(){
  bindModal([],$('#guideOverlay'),$('#guideClose'));
  $('#guideBtn').onclick=$('#guideMenu').onclick=openGuide;
  $('#guidePrint').onclick=printGuide;
}

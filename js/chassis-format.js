// Open Jig Studio — chassis file format dialog: coordinates, fields and an example to start from.
// Limits are read from CHASSIS_LIMITS, the ones the import enforces, so the text cannot drift from it.
import { CHASSIS_LIMITS } from './chassis-data.js';
import { download } from './exporters.js';
import { $, bindModal, toast } from './state.js';
import { t } from './i18n.js';

/* ---------- example ----------
   A simplified, altered shape for illustration: not the dimensions of a real chassis. Right side
   only, front to rear; exampleChassis() adds the mirrored left side. */
const EXAMPLE_OUTLINE=[[10,63],[20,67],[34,65],[36,60],[31,56],[18,52],[17,30],[26,24],
  [26,-24],[17,-30],[17,-50],[13,-60],[30,-61],[36,-65],[32,-70],[14,-72]];
const EXAMPLE_HOLES=[[9,57],[13,42],[21,15],[21,-15],[13,-42],[9,-55]];
const EXAMPLE_SLOTS=[[[24,61],[30,61]],[[18,-66],[26,-66]]];
const EXAMPLE_TIRES=[[29,42],[29,-42]];

function exampleChassis(){
  const flip=([x,y])=>[-x,y],both=pts=>pts.flatMap(p=>[p,flip(p)]);
  return{
    id:t('chassisFormat.exampleId'),units:'mm',
    outline:[...EXAMPLE_OUTLINE,...EXAMPLE_OUTLINE.map(flip).reverse()],
    holes:both(EXAMPLE_HOLES),holeRadius:1,
    slots:EXAMPLE_SLOTS.flatMap(([a,b])=>[{a,b},{a:flip(a),b:flip(b)}]),slotDrawnRadius:1.5,
    wheelbase:84,
    tires:both(EXAMPLE_TIRES).map(([x,y])=>({x,y,w:12,h:22})),
    source:{url:'https://example.com/',license:t('chassisFormat.exampleLicense'),accuracy:t('chassisFormat.exampleAccuracy')}
  };
}
// Four points or one object per line: readable in the dialog and still plain JSON.
function chassisJSON(data){
  const rows=(items,perLine)=>{
    const lines=[];
    for(let i=0;i<items.length;i+=perLine)lines.push('    '+items.slice(i,i+perLine).map(v=>JSON.stringify(v)).join(', '));
    return'[\n'+lines.join(',\n')+'\n  ]';
  };
  const value=v=>Array.isArray(v)?rows(v,Array.isArray(v[0])?4:1):JSON.stringify(v);
  return'{\n'+Object.entries(data).map(([k,v])=>'  '+JSON.stringify(k)+': '+value(v)).join(',\n')+'\n}\n';
}

/* ---------- coordinate diagram ---------- */
// The example seen from above, in mm; SVG y points down, so every y is negated.
function chassisDiagram(c){
  const line=(x1,y1,x2,y2,cls)=>'<line class="'+cls+'" x1="'+x1+'" y1="'+(-y1)+'" x2="'+x2+'" y2="'+(-y2)+'"/>';
  const text=(x,y,label,attrs='')=>'<text x="'+x+'" y="'+(-y)+'"'+attrs+'>'+label+'</text>';
  const callout=(x,y,labelY,name)=>line(x,y,41,labelY,'cf-lead')+text(43,labelY-2,name);
  const axle=c.wheelbase/2;
  return'<svg viewBox="-54 -90 126 168" role="img" aria-label="'+t('chassisFormat.diagram')+'">'
    +c.tires.map(w=>'<rect class="cf-tire" x="'+(w.x-w.w/2)+'" y="'+(-w.y-w.h/2)+'" width="'+w.w+'" height="'+w.h+'" rx="1.5"/>').join('')
    +'<polygon class="cf-body" points="'+c.outline.map(([x,y])=>x+','+(-y)).join(' ')+'"/>'
    +c.slots.map(s=>'<line class="cf-slot" x1="'+s.a[0]+'" y1="'+(-s.a[1])+'" x2="'+s.b[0]+'" y2="'+(-s.b[1])+'" stroke-width="'+2*c.slotDrawnRadius+'"/>').join('')
    +c.holes.map(([x,y])=>'<circle class="cf-hole" cx="'+x+'" cy="'+(-y)+'" r="'+c.holeRadius+'"/>').join('')
    +line(-40,0,42,0,'cf-axis')+line(0,-74,0,77,'cf-axis')
    +'<path class="cf-arrow" d="M45 0l-4-2v4zM0-80l-2 4h4z"/><circle class="cf-arrow" r="1.5"/>'
    +text(47,-2,'+x')+text(0,82,'+y '+t('chassisFormat.front'),' text-anchor="middle"')+text(-3,3,'(0, 0)',' text-anchor="end"')
    +callout(34,65,70,'outline')+callout(30,61,58,'slots')+callout(35,42,42,'tires')+callout(21,15,15,'holes')
    +line(-42,axle,-42,-axle,'cf-dim')+line(-45,axle,-39,axle,'cf-dim')+line(-45,-axle,-39,-axle,'cf-dim')
    +text(-46,0,'wheelbase',' text-anchor="middle" transform="rotate(-90 -46 0)"')
    +'</svg>';
}

/* ---------- field table ---------- */
function fieldRows(){
  const L=CHASSIS_LIMITS,range=([a,b])=>({0:a,1:b});
  return[ // [field, required, shape, meaning]
    ['units',true,'"mm"',t('chassisFormat.units')],
    ['outline',true,'[[x, y], …]',t('chassisFormat.outline',range(L.outline))],
    ['holes',true,'[[x, y], …]',t('chassisFormat.holes',{0:L.holes})],
    ['id',false,'"…"',t('chassisFormat.id',{0:L.id})],
    ['holeRadius',false,'1',t('chassisFormat.holeRadius',range(L.radius))],
    ['slots',false,'[{"a": [x, y], "b": [x, y]}, …]',t('chassisFormat.slots',{0:L.slots})],
    ['slotDrawnRadius',false,'1.5',t('chassisFormat.slotDrawnRadius',range(L.radius))],
    ['wheelbase',false,'80',t('chassisFormat.wheelbase',range(L.wheelbase))],
    ['tires',false,'[{"x": 0, "y": 0, "w": 0, "h": 0}, …]',t('chassisFormat.tires',{...range(L.tireSize),2:L.tires})],
    ['source',false,'{"url": "…", "license": "…", "accuracy": "…"}',t('chassisFormat.source',{0:L.sourceText})]
  ].map(([name,required,shape,meaning])=>'<tr><th scope="row"><code>'+name+'</code>'
    +(required?'<span class="req">'+t('chassisFormat.required')+'</span>':'')+'</th><td><code>'+shape+'</code><p>'+meaning+'</p></td></tr>').join('');
}

function renderChassisFormat(){
  const example=exampleChassis();
  $('#chassisDiagram').innerHTML=chassisDiagram(example);
  $('#chassisCoordRange').textContent=t('chassisFormat.coordRange',{0:CHASSIS_LIMITS.xy});
  $('#chassisFields').innerHTML=fieldRows();
  $('#chassisExample').textContent=chassisJSON(example);
}
// Where the browser blocks the clipboard, the text is selected for copying by hand.
async function copyExample(){
  const pre=$('#chassisExample');
  try{
    await navigator.clipboard.writeText(pre.textContent);
    toast(t('chassisFormat.copied'));
  }catch(e){
    getSelection().selectAllChildren(pre);
    toast(t('chassisFormat.copyBlocked'));
  }
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initChassisFormat(){
  bindModal($('#chassisFormatBtn'),$('#chassisFormatOverlay'),$('#chassisFormatClose'),renderChassisFormat);
  $('#chassisExampleCopy').onclick=copyExample;
  $('#chassisExampleSave').onclick=()=>download('chassis-example.json',$('#chassisExample').textContent,'application/json');
}

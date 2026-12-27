// Open Jig Studio — brakes: a sponge glued to the underside of a plate, cut at an angle, grooved and pressed with heat.
// What it looks like from below, how hard it pushes back, and where on a track it can reach the floor. Neither the page nor S is touched.
// S.brakes: {id, uid, x, y: middle, in the coordinates of the plate, deg: that its own y is turned from that of the plate,
// w, l: mm along its x and y, sponge, thick: mm, lift: mm of spacer over it, cut: {deg, thin: 'front' | 'back'}, groove:
// {kind, wide, gap, deep}, press: {kind, to: mm, part: %, wide, gap}, grip, firm, gain}. front is its +y. What is not there is
// not done, or the listed value. Order of the work: pressed, cut at an angle, grooved.
import { xform } from './state.js';

// Friction on a track, as one player measured it by pulling a car (2023); others rank the white one higher.
export const BRAKE_SPONGES={grey:1.74,black:1.16,red:0.83,white:0.7,blue:0.32,green:0.3};
export const BRAKE_COLORS={grey:'#8d939b',black:'#33363b',red:'#c2483d',white:'#e9e7e0',blue:'#3f74b5',green:'#4d9360'};
export const BRAKE_FIRM=50; // kPa that press a sponge to three quarters of its thickness: an estimate, no figure was found
// What grooves add to the friction. Players report this order; the size of it is an estimate, no figure was found.
export const GROOVE_GAIN={none:1,along:1.05,across:1.08,grid:1.1,slant:1.05};
export const GROOVES=['none','along','across','grid','slant'],PRESSES=['none','all','front','back','sides','middle','along','across','wedgeFront','wedgeBack'];
export const BRAKE_LIMITS={w:[5,105],l:[3,60],thick:[0.5,6],lift:[0,30],x:[-200,200],y:[-200,200],deg:[-180,180],cutDeg:[0,60],wide:[0.5,10],gap:[1,30],deep:[0.3,5],to:[0.3,5],part:[10,90],grip:[0.05,3],firm:[5,1000],gain:[0.5,2]};
export const BRAKE_FIRST={sponge:'grey',thick:2,w:80,l:12},GROOVE_FIRST={wide:1,gap:5,deep:1},PRESS_FIRST={part:50,wide:3,gap:6};
export const BRAKE_MAX=12,BRAKE_CLEAR=1; // in a design; mm to the ground that the rules ask for
const BRAKE_LEAST=0.3,FINE=0.5; // mm: what a cut leaves of the sponge; size of the fields that its shape is worked out in
const SOLID=0.12;         // part of a new sponge that is rubber, not air: an estimate
const MOUNT_RATE=1e8;     // g/s²: 100 N/mm, how the plate, its mount and the track give way: an estimate
const TABLE_STEP=0.05;    // mm

const ok=(v,k)=>typeof v==='number'&&Number.isFinite(v)&&v>=BRAKE_LIMITS[k][0]&&v<=BRAKE_LIMITS[k][1];
// A brake with the fields that belong to it and are within the limits, or null. id and uid as they come.
export function cleanBrake(raw){
  if(!raw||typeof raw!=='object'||!['x','y','w','l','thick'].every(k=>ok(raw[k],k))||!Object.hasOwn(BRAKE_SPONGES,raw.sponge))return null;
  const b={id:raw.id,uid:raw.uid,x:raw.x,y:raw.y,deg:ok(raw.deg,'deg')?raw.deg:0,w:raw.w,l:raw.l,sponge:raw.sponge,thick:raw.thick},{cut,groove,press}=raw,all=(o,keys)=>keys.every(k=>ok(o[k],k));
  if(ok(raw.lift,'lift')&&raw.lift)b.lift=raw.lift;
  if(cut&&ok(cut.deg,'cutDeg')&&cut.deg&&['front','back'].includes(cut.thin))b.cut={deg:cut.deg,thin:cut.thin};
  if(groove&&GROOVES.slice(1).includes(groove.kind)&&all(groove,['wide','gap','deep']))b.groove={kind:groove.kind,wide:groove.wide,gap:groove.gap,deep:groove.deep};
  if(press&&PRESSES.slice(1).includes(press.kind)&&all(press,['to','part','wide','gap']))b.press={kind:press.kind,to:press.to,part:press.part,wide:press.wide,gap:press.gap};
  ['grip','firm','gain'].forEach(k=>{if(ok(raw[k],k))b[k]=raw[k];});
  return b;
}
// Of a file: the brakes that can be used, with new ids; what cannot goes into lost, by its place in the list.
export function cleanBrakes(raw,plates,lost=[]){
  return(Array.isArray(raw)?raw.slice(0,BRAKE_MAX):[]).flatMap((v,k)=>{const b=cleanBrake(v);if(!b||!plates.some(i=>i.uid===b.uid&&!i.pocket)){lost.push(k+1);return[];}return[{...b,id:k+1}];});
}
export function brakeGrip(b){return b.grip??BRAKE_SPONGES[b.sponge];}
export function brakeFirm(b){return b.firm??BRAKE_FIRM;}
export function brakeGain(b){return b.gain??GROOVE_GAIN[b.groove?.kind||'none'];}

/* ---------- its shape ---------- */
// How many grooves or strips there are over a width, and whether a place is in one: evenly spaced round the middle.
export function stripes(size,{wide,gap}){return Math.max(1,Math.floor((size-gap)/(wide+gap)+1e-9));}
const inStripe=(v,size,q)=>{const n=stripes(size,q),pace=q.wide+q.gap,k=Math.max(0,Math.min(n-1,Math.round(v/pace+(n-1)/2)));return Math.abs(v-(k-(n-1)/2)*pace)<q.wide/2-1e-9;};
function pressedAt(b,x,y){
  const p=b.press;if(!p)return 0;const u=0.5+y/b.l,part=p.part/100; // u: 0 at the back, 1 in front
  return{all:1,front:+(u>=1-part),back:+(u<=part),sides:+(Math.abs(x)>=b.w/2*(1-part)),middle:+(Math.abs(x)<=b.w/2*part),along:+inStripe(x,b.w,p),across:+inStripe(y,b.l,p),wedgeFront:u,wedgeBack:1-u}[p.kind];
}
const groovedAt=(b,x,y)=>{const g=b.groove;if(!g)return false;const a=()=>inStripe(x,b.w,g),c=()=>inStripe(y,b.l,g);return g.kind==='along'?a():g.kind==='across'?c():g.kind==='grid'?a()||c():inStripe((x+y)/Math.SQRT2,(b.w+b.l)/Math.SQRT2,g);};
/* {nx, ny, dx, dy: fields of the grid, t: thickness of each, mm, dense: how many times as dense as new, high: the thickest},
   from the back left corner, x first, y towards the front. */
export function brakeGrid(b){
  const nx=Math.max(4,Math.round(b.w/FINE)),ny=Math.max(4,Math.round(b.l/FINE)),dx=b.w/nx,dy=b.l/ny,t=new Float64Array(nx*ny),dense=new Float64Array(nx*ny),to=Math.min(b.press?.to??0,b.thick);let high=0;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const k=j*nx+i;t[k]=b.thick-pressedAt(b,(i+0.5)*dx-b.w/2,(j+0.5)*dy-b.l/2)*(b.thick-to);dense[k]=b.thick/t[k];high=Math.max(high,t[k]);}
  // the slope runs to the thin edge; one too steep for the thickness only takes that edge off
  if(b.cut){const k=Math.tan(b.cut.deg*Math.PI/180),rest=Math.max(BRAKE_LEAST,high-k*b.l);for(let j=0;j<ny;j++){const way=(b.cut.thin==='front'?ny-j-0.5:j+0.5)*dy;for(let i=0;i<nx;i++)t[j*nx+i]=Math.min(t[j*nx+i],rest+k*way);}}
  if(b.groove)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)if(groovedAt(b,(i+0.5)*dx-b.w/2,(j+0.5)*dy-b.l/2)){const k=j*nx+i;t[k]=Math.max(Math.min(BRAKE_LEAST,t[k]),t[k]-b.groove.deep);}
  high=0;for(const v of t)high=Math.max(high,v);
  return{nx,ny,dx,dy,t,dense,high};
}
// Where it is on the board: {at: middle, right, front: ways of its x and y, top, low: heights of its two faces}. grid: of brakeGrid()
export function brakePlace(b,inst,grid=brakeGrid(b)){
  const c=Math.cos(b.deg*Math.PI/180),s=Math.sin(b.deg*Math.PI/180),at=xform(inst,[b.x,b.y]),way=(x,y)=>{const p=xform(inst,[b.x+x,b.y+y]);return[p[0]-at[0],p[1]-at[1]];},top=inst.z-(b.lift||0);
  return{at,right:way(c,s),front:way(-s,c),top,low:top-grid.high};
}
export function brakeCorners(b,{at,right,front}){return[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[0,1].map(k=>at[k]+right[k]*u*b.w/2+front[k]*v*b.l/2));}

/* ---------- how hard it pushes back ----------
   Foam gets stiffer with the square of its density and hard once its cells are closed, at a strain of 1 − 1.4 × the part
   that is solid (Gibson and Ashby). Pressed with heat it is denser: stiffer, with less way left. */
const closedAt=dense=>1-1.4*Math.min(0.6,SOLID*dense);
const stiffOf=firm=>firm*1e-3/(0.25/(1-0.25/closedAt(1))); // N/mm²
export function foamPush(firm,dense,strain){ // N/mm²
  const end=closedAt(dense),e=strain/end,E=stiffOf(firm)*dense*dense;
  return e<0.95?E*strain/(1-e):E*end*(19+400*(e-0.95)); // goes on as steeply as it is there
}
/* For the simulation: {high, cells: [{x, y: middle in its own coordinates, area: mm², F: force (g·mm/s²) for each TABLE_STEP that
   the floor is over the lowest point of the sponge}], step}. The floor is flat over a cell; plate and track give way too. */
export function brakeCells(b,grid=brakeGrid(b)){
  const{nx,ny,dx,dy,t,dense,high}=grid,cx=Math.max(2,Math.min(10,Math.round(b.w/8))),cy=Math.max(2,Math.min(8,Math.round(b.l/2))),firm=brakeFirm(b),cells=[],steps=Math.ceil((high+1.5)/TABLE_STEP);
  const from=(k,n,c)=>Math.round(k*n/c);
  for(let v=0;v<cy;v++)for(let u=0;u<cx;u++){
    const kinds=new Map(),i0=from(u,nx,cx),i1=from(u+1,nx,cx),j0=from(v,ny,cy),j1=from(v+1,ny,cy);
    for(let j=j0;j<j1;j++)for(let i=i0;i<i1;i++){const k=j*nx+i,key=t[k].toFixed(4)+','+dense[k].toFixed(3),q=kinds.get(key);if(q)q.n++;else kinds.set(key,{t:t[k],dense:dense[k],n:1});}
    const pushed=d=>{let n=0;for(const q of kinds.values()){const s=d-(high-q.t);if(s>0)n+=q.n*foamPush(firm,q.dense,Math.min(s/q.t,1.2));}return n*dx*dy*1e6;};
    const share=MOUNT_RATE/(cx*cy),F=new Float64Array(steps+1);
    for(let k=1;k<=steps;k++){let a=0,z=k*TABLE_STEP;const D=z;for(let r=0;r<26;r++){const m=(a+z)/2;if(m+pushed(m)/share<D)a=m;else z=m;}F[k]=share*(D-(a+z)/2);}
    cells.push({x:(i0+i1)/2*dx-b.w/2,y:(j0+j1)/2*dy-b.l/2,area:(i1-i0)*(j1-j0)*dx*dy,F});
  }
  return{high,cells,cx,cy,step:TABLE_STEP};
}

/* ---------- where it can touch ----------
   A car that rolls through with both axles on the floor and does not bounce: over each part of the track the most by which the
   floor comes up at a place `ahead` mm in front of the middle between the axles, and how it lies there against the car.
   bottom: [[ahead, height over the ground]] of the sponge. Result: Map part → {deep: mm into the sponge, negative: room that is left, slope: degrees, > 0
   when the floor rises towards the front}. */
export function brakeReach(track,base,bottom,pace=12){
  const out=new Map(),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],less=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const at=(s,far)=>{const p=track.at(s,0);let q=s+far;for(let k=0;k<2;k++){const d=less(track.at(q,0),p);q=s+far*far/(Math.sign(far)*Math.hypot(...d)||1);}return q;};
  for(let s=track.from+base+60;s<track.to-base-60;s+=pace){
    const rear=track.at(s,0),front=track.at(at(s,base),0),d=less(front,rear),long=Math.hypot(...d),e=d.map(v=>v/long),f=track.frame(s,{leg:0}),U=[f.Ux,f.Uy,f.Uz],lean=dot(U,e),up=U.map((v,k)=>v-lean*e[k]),l=Math.hypot(...up);
    for(const[ahead,high]of bottom){
      const far=ahead+base/2,there=far?at(s,far):s,{part}=track.legs[track.frame(there,{leg:0}).leg];if(part<0)continue;
      const rise=dot(less(track.at(there,0),rear),up)/l,was=out.get(part);if(was&&was.deep>=rise-high)continue;
      const a=track.at(there-2,0),b=track.at(there+2,0),go=less(b,a);out.set(part,{deep:rise-high,rise,slope:Math.atan2(dot(go,up)/l,dot(go,e))*180/Math.PI});
    }
  }
  return out;
}
// The lowest point of the sponge at some places along it: [[its own y, mm below its top]].
export function brakeProfile(b,grid=brakeGrid(b),n=5){
  return Array.from({length:n},(_,k)=>{const j=Math.min(grid.ny-1,Math.round(k*(grid.ny-1)/(n-1)));let t=0;for(let i=0;i<grid.nx;i++)t=Math.max(t,grid.t[j*grid.nx+i]);return[(j+0.5)*grid.dy-b.l/2,t];});
}

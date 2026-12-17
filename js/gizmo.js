// Open Jig Studio — the axis gizmo of the 3D view, in the manner of Blender.
// Six balls show where the axes of the board point: filled and lettered for +X, +Y and +Z, hollow for
// the other ends. A click on a ball looks along its axis, a second click from the opposite side, and
// dragging the gizmo turns the view. The balls are buttons, so they also work from the keyboard.
import { $, $$, S } from './state.js';
import { orbit, showView } from './view3d.js';

const GIZMO_AXES={right:[1,0,0],left:[-1,0,0],front:[0,1,0],back:[0,-1,0],top:[0,0,1],bottom:[0,0,-1]};
const OPPOSITE={right:'left',left:'right',front:'back',back:'front',top:'bottom',bottom:'top'};
const GIZMO_ARM=39,GIZMO_BALL=11; // px from the centre to a ball, and from its centre to where the line ends
const GIZMO_NEAR=24; // px; a tap this close to a ball counts as on it

// right, up: the directions of the screen; toward: the direction of the viewer (unit vectors).
export function drawGizmo(right,up,toward){
  const dot=(a,v)=>a[0]*v.x+a[1]*v.y+a[2]*v.z;
  $$('#glGizmo button').forEach(b=>{
    const axis=GIZMO_AXES[b.dataset.view],x=dot(axis,right)*GIZMO_ARM,y=-dot(axis,up)*GIZMO_ARM,depth=dot(axis,toward);
    b.style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px)';
    b.style.zIndex=depth>=0?2+Math.round(depth*10):0; // the lines are at 1
    b.style.opacity=(0.8+0.2*depth).toFixed(2);
    const line=$('#glGizmo line[data-axis='+b.dataset.view+']');
    if(line){
      const far=Math.hypot(x,y),k=Math.max(0,far-GIZMO_BALL)/(far||1);
      line.setAttribute('x2',(x*k).toFixed(2));line.setAttribute('y2',(y*k).toFixed(2));
    }
  });
}
function ballAt(e){
  const under=e.target.closest('button');
  if(under||e.detail===0)return under;
  let best=null,near=GIZMO_NEAR;
  $$('#glGizmo button').forEach(b=>{
    const r=b.getBoundingClientRect(),d=Math.hypot(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
    if(d<near){near=d;best=b;}
  });
  return best;
}

/* ---------- init: bind this module's controls (called once by app.js) ---------- */
export function initGizmo(){
  const box=$('#glGizmo');let from=null,dragged=false;
  box.addEventListener('pointerdown',e=>{if(e.button===0&&!from){from={id:e.pointerId,x:e.clientX,y:e.clientY};dragged=false;}});
  box.addEventListener('pointermove',e=>{
    if(!from||e.pointerId!==from.id)return;
    const dx=e.clientX-from.x,dy=e.clientY-from.y;
    if(!dragged){
      if(Math.hypot(dx,dy)<(e.pointerType==='touch'?8:4))return;
      dragged=true;box.setPointerCapture(e.pointerId);box.classList.add('turning');
    }
    from.x=e.clientX;from.y=e.clientY;orbit(dx*1.5,dy*1.5);
  });
  const end=e=>{if(from&&e.pointerId===from.id){from=null;box.classList.remove('turning');}};
  box.addEventListener('pointerup',end);box.addEventListener('pointercancel',end);
  box.addEventListener('click',e=>{
    if(dragged){dragged=false;return;}
    const ball=ballAt(e);if(!ball||!S.gl)return;
    const{view}=ball.dataset;
    showView(S.gl.cam.view===view?OPPOSITE[view]:view);
  });
}

// Open Jig Studio — the chassis file format: its limits and its check.
// Nothing here touches the page, so the STEP import, the pack tool and node checks can load it.

/* ---------- file format ----------
   {id, units:'mm', outline:[[x,y]…], holes:[[x,y]…], holeRadius:number|null,
    slots:[{a:[x,y],b:[x,y]}…], slotDrawnRadius:number|null, wheelbase, tires:[{x,y,w,h}…],
    source:{url,license,accuracy}}
   Origin at the chassis centre, x to the right, front towards +y. Only units, outline and holes
   are required; other keys are ignored. Users read the format in the dialog of
   js/chassis-format.js: a new or changed field needs a row there too. */
// [min, max] or a maximum; lengths in mm, texts in characters. xy: largest |x| or |y|.
export const CHASSIS_LIMITS={xy:300,outline:[3,3000],holes:500,slots:200,tires:12,
  radius:[0.1,20],wheelbase:[1,300],tireSize:[0.1,200],id:40,sourceText:300};

// Tells a chassis file, complete or not, from a project file or a legacy design, which hold plate instances.
export function isChassisData(data){
  return !!data&&typeof data==='object'&&!data.format&&!data.instances&&(data.outline!==undefined||data.holes!==undefined);
}

/* ---------- check ----------
   A problem is thrown as a message key with its parameters, and worded when shown. Parameter 0 is
   the path of the value in the file; a number in it is an item counted from 1: ['holes',4,'x']. */
export function chassisFail(key,params){throw Object.assign(new Error(key),{key,params});}
// Returns a clean copy in the same format, so a stored chassis goes through the same check.
export function sanitizeChassis(data){
  const L=CHASSIS_LIMITS,isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const shown=v=>{const s=JSON.stringify(v);return s.length>40?s.slice(0,40)+'…':s;};
  const present=(v,at)=>{if(v===undefined)chassisFail('chassisError.missing',{0:at});return v;};
  const shape=(ok,at,form)=>{if(!ok)chassisFail('chassisError.shape',{0:at,1:form});};
  const num=(v,[min,max],at)=>{
    if(typeof present(v,at)!=='number')chassisFail('chassisError.number',{0:at,1:shown(v)});
    if(!(v>=min&&v<=max))chassisFail('chassisError.range',{0:at,1:v,2:min,3:max});
    return v;
  };
  const optional=(name,range)=>data[name]===undefined||data[name]===null?null:num(data[name],range,[name]);
  const coord=(v,at)=>num(v,[-L.xy,L.xy],at);
  const point=(p,at)=>{
    shape(Array.isArray(present(p,at))&&p.length>1,at,'[x, y]');
    return[coord(p[0],[...at,'x']),coord(p[1],[...at,'y'])];
  };
  const list=(name,raw,[min,max],form,fn)=>{
    shape(Array.isArray(present(raw,[name])),[name],'['+form+', …]');
    if(raw.length<min||raw.length>max)chassisFail('chassisError.count',{0:[name],1:raw.length,2:min,3:max});
    return raw.map((v,i)=>fn(v,[name,i+1]));
  };
  if(!isObject(data))chassisFail('chassisError.root');
  if(data.format||data.instances)chassisFail('chassisError.project');
  if(present(data.units,['units'])!=='mm')chassisFail('chassisError.units',{0:['units'],1:shown(data.units)});
  const slotForm='{"a": [x, y], "b": [x, y]}',tireForm='{"x": 0, "y": 0, "w": 0, "h": 0}';
  const text=(v,max)=>typeof v==='string'?v.slice(0,max):'';
  const src=isObject(data.source)?data.source:{};
  return{
    id:text(data.id,L.id),units:'mm',
    outline:list('outline',data.outline,L.outline,'[x, y]',point),
    holes:list('holes',data.holes,[0,L.holes],'[x, y]',point),
    holeRadius:optional('holeRadius',L.radius),
    slots:list('slots',data.slots??[],[0,L.slots],slotForm,(s,at)=>{
      shape(isObject(s),at,slotForm);
      return{a:point(s.a,[...at,'a']),b:point(s.b,[...at,'b'])};
    }),
    slotDrawnRadius:optional('slotDrawnRadius',L.radius),
    wheelbase:optional('wheelbase',L.wheelbase),
    tires:list('tires',data.tires??[],[0,L.tires],tireForm,(w,at)=>{
      shape(isObject(w),at,tireForm);
      return{x:coord(w.x,[...at,'x']),y:coord(w.y,[...at,'y']),w:num(w.w,L.tireSize,[...at,'w']),h:num(w.h,L.tireSize,[...at,'h'])};
    }),
    source:{url:text(src.url,L.sourceText),license:text(src.license,L.sourceText),accuracy:text(src.accuracy,L.sourceText)}
  };
}

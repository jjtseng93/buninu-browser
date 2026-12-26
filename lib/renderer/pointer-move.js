// Preserve the original input sample across redispatch. Most pages do
// not call getCoalescedEvents(), so create its PointerEvent lazily.
const samples=new WeakMap();
export const pointerSample=event=>samples.get(event);

// Pointer Events §4.1, §9. The pending override is observable immediately
// through hasPointerCapture(), but got/lost are sent before the next event.
const pointerProperties=['width','height','pressure','tangentialPressure','tiltX','tiltY','twist','altitudeAngle','azimuthAngle'];

function ancestors(target){
  const result=[];
  for(let node=target;node?.nodeType===1;node=node.assignedSlot??node.parentElement??node.parentNode?.host)result.push(node);
  return result;
}

export function createPointerInput(current){
  const devices=new Map();
  function capture(node,id,operation,Exception){
    const state=devices.get(id);
    if(operation==='has')return state?.pending===node;
    if(!state||!state.active)throw new Exception('No active pointer with that ID','NotFoundError');
    if(operation==='release'){
      if(state.pending===node)state.pending=null;
      return;
    }
    if(!node.isConnected)throw new Exception('Pointer capture requires a connected element','InvalidStateError');
    if(!state.buttons||node.ownerDocument!==current().document)return;
    state.pending=node;
  }
  function device(options){
    const type=options.pointerType==='touch'||options.pointerType==='pen'?options.pointerType:'mouse';
    const id=type==='mouse'?1:options.pointerId??(type==='touch'?2:3);
    let state=devices.get(id);
    if(!state||state.type!==type){
      state={id,type,active:type!=='touch',primary:true,buttons:0,presses:new Map(),
        pending:null,captured:null,previous:null,suppressMouse:false,touchTarget:null};
      devices.set(id,state);
    }
    return state;
  }
  function properties(s,options,x,y,moving=false){
    const result={
      clientX:x,clientY:y,screenX:x,screenY:y,
      movementX:moving&&s.x!=null?x-s.x:0,movementY:moving&&s.y!=null?y-s.y:0,
      pointerType:s.type,pointerId:s.id,isPrimary:s.primary,buttons:s.buttons,
      width:1,height:1,pressure:s.buttons?0.5:0,button:moving?-1:0,
      altKey:!!(options.modifiers&1),ctrlKey:!!(options.modifiers&2),
      metaKey:!!(options.modifiers&4),shiftKey:!!(options.modifiers&8),
    };
    for(const name of pointerProperties)if(options[name]!==undefined)result[name]=options[name];
    s.x=x;s.y=y;
    return result;
  }
  function fire(node,type,init){
    if(!node)return;
    const {window,realm}=current();
    const Constructor=type.startsWith('mouse')?window.MouseEvent:window.PointerEvent;
    const event=new Constructor(type,init);
    if(type==='pointermove'||type==='pointerrawupdate')samples.set(event,{target:node,init});
    if(realm)return realm.dispatch(node,event);
    return !node.dispatchEvent(event);
  }
  function process(s,props){
    const {document}=current();
    if(s.pending&&!s.pending.isConnected)s.pending=null;
    const next=s.pending,previous=s.captured;
    if(previous===next)return;
    const init={...props,movementX:0,movementY:0,button:-1,bubbles:true,composed:true,cancelable:false};
    if(previous)fire(previous.isConnected?previous:document,'lostpointercapture',init);
    if(next){
      boundaries(s,next,props);
      if(next.isConnected)fire(next,'gotpointercapture',init);
    }
    s.captured=next;
  }
  function boundaries(s,target,props){
    const previous=s.previous;
    if(previous===target)return;
    s.previous=target;
    const before=ancestors(previous),after=ancestors(target);
    let a=before.length,b=after.length;
    while(a&&b&&before[a-1]===after[b-1]){a--;b--}
    for(const prefix of s.type==='touch'||!s.primary?['pointer']:['pointer','mouse']){
      const init={...props,movementX:0,movementY:0,button:prefix==='pointer'?-1:0,bubbles:true,cancelable:true,composed:true};
      if(previous){
        init.relatedTarget=target;
        fire(previous,prefix+'out',init);
        const leave={...init,bubbles:false,cancelable:false,composed:false};
        for(let i=0;i<a;i++)fire(before[i],prefix+'leave',leave);
      }
      if(target){
        init.relatedTarget=previous;
        fire(target,prefix+'over',init);
        const enter={...init,bubbles:false,cancelable:false,composed:false};
        for(let i=b-1;i>=0;i--)fire(after[i],prefix+'enter',enter);
      }
    }
  }
  function touch(s,type,props){
    if(!s.touchTarget)return;
    s.contact={...props,target:s.touchTarget};
    const contacts=[];
    for(const device of devices.values())if(device.type==='touch'&&device.buttons&&device.contact)contacts.push(device.contact);
    return current().realm?.dispatchTouch(s.touchTarget,type,s.contact,contacts);
  }
  function begin(s,target,options,x,y){
    if(s.type==='touch'){
      s.primary=![...devices.values()].some(p=>p!==s&&p.type==='touch'&&p.buttons);
      s.active=true;
      s.touchTarget=target;
    }
    const props=properties(s,options,x,y);
    if(s.type!=='mouse')boundaries(s,target,props);
    if(s.type==='touch'||s.type==='pen')s.pending=target;
  }
  function retarget(s,target,options,x,y){
    if(!s.pending&&!s.captured)return target;
    const props=properties(s,options,x,y);
    process(s,props);
    const result=s.captured??target;
    boundaries(s,result,props);
    return result;
  }
  function move(s,hit,x,y,options){
    if(s.type==='touch'&&!s.buttons)return;
    const props=properties(s,options,x,y,true);
    process(s,props);
    const target=s.captured??hit;
    boundaries(s,target,props);
    const init={...props,bubbles:true,composed:true,cancelable:true};
    if(current().realm?.rawPointerUpdates)fire(target,'pointerrawupdate',{...init,cancelable:false});
    fire(target,'pointermove',init);
    if(s.type==='touch')touch(s,'touchmove',props);
    else if(!s.suppressMouse&&s.primary)fire(target,'mousemove',{...init,button:0});
  }
  function end(s,hit,props){
    if(s.buttons)return;
    s.pending=null;
    const hadCapture=!!s.captured;
    process(s,props);
    if(s.type==='touch'){
      touch(s,'touchend',props);
      boundaries(s,null,props);
      s.touchTarget=s.contact=null;
      s.active=false;
      devices.delete(s.id);
    }else if(hadCapture)boundaries(s,hit,props);
  }
  return {capture,device,properties,retarget,begin,move,end,touch,clear:()=>devices.clear()};
}

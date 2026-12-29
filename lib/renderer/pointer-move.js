import {composedParentElement} from '../happy-dom/shadow-tree.js';
import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import {disconnectedFromDocument, proxy} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Pointer Events §9.5: capture belongs to this connection, not to a node
// that could have been removed and reinserted between input events. A DOM
// atomic move does not disconnect it. Share one token for simultaneous IDs.
let connections;
const disconnect = Element.prototype[disconnectedFromDocument];
Element.prototype[disconnectedFromDocument] = function() {
  if (connections) {
    const target = this[proxy] ?? this;
    const token = connections.get(target);
    if (token) {
      connections.delete(target);
      token.node = null;
    }
  }
  return disconnect.call(this);
};
function captureToken(node) {
  if (!node?.isConnected) return null;
  connections ??= new WeakMap();
  let token = connections.get(node);
  if (!token) connections.set(node, token = {node, document:node.ownerDocument});
  return token;
}

// Preserve the original input sample across redispatch. Most pages do
// not call getCoalescedEvents(), so create its PointerEvent lazily.
const samples=new WeakMap();
export const pointerSample=event=>samples.get(event);

// Pointer Events §4.1, §9. The pending override is observable immediately
// through hasPointerCapture(), but got/lost are sent before the next event.
const pointerProperties=['width','height','pressure','tangentialPressure','tiltX','tiltY','twist','altitudeAngle','azimuthAngle'];

function ancestors(target){
  const result=[];
  for(let node=target;node?.nodeType===1;node=composedParentElement(node))result.push(node);
  return result;
}

export function createPointerInput(current,panPolicy,scroll,hitTest){
  const devices=new Map();
  const touchMouse={};
  let checkingHit=false;
  // A new touch sequence receives a new pointer ID. The primary contact's
  // tap count belongs to the pointing device and survives pointerup.
  let lastTap=null;
  function tapCount(target,x,y,time){
    const same=lastTap?.target.deref()===target && time-lastTap.time<400 &&
      Math.abs(x-lastTap.x)<=12 && Math.abs(y-lastTap.y)<=12;
    const count=same?lastTap.count+1:1;
    lastTap={target:new WeakRef(target),x,y,time,count};
    return count;
  }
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
        pendingToken:null,override:null,suppressMouse:false,touchTarget:null,
        get previous(){return this.pointerPath?.[0]?.node;},
        get pending() { return this.pendingToken?.node ?? null; },
        set pending(node) { this.pendingToken = captureToken(node); },
        // A lost capture event on a disconnected target goes to its document.
        get captured() { return this.override?.node ?? this.override?.document ?? null; },
      };
      devices.set(id,state);
    }
    return state;
  }
  function properties(s,options,x,y,moving=false){
    const result={
      clientX:x,clientY:y,screenX:x+(current().screenX??0),screenY:y+(current().screenY??0),
      movementX:moving&&s.x!=null?x-s.x:0,movementY:moving&&s.y!=null?y-s.y:0,
      pointerType:s.type,pointerId:s.id,isPrimary:s.primary,buttons:s.buttons,
      width:1,height:1,pressure:s.buttons?0.5:0,button:moving?-1:0,
      altKey:!!(options.modifiers&1),ctrlKey:!!(options.modifiers&2),
      metaKey:!!(options.modifiers&4),shiftKey:!!(options.modifiers&8),
    };
    for(const name of pointerProperties)if(options[name]!==undefined)result[name]=options[name];
    s.x=x;s.y=y;s.sample=result;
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
    const next=s.pending,previous=s.captured;
    const token=next?s.pendingToken:null;
    if(previous===next)return;
    const init={...props,movementX:0,movementY:0,button:-1,bubbles:true,composed:true,cancelable:false};
    if(previous)fire(previous.isConnected?previous:document,'lostpointercapture',init);
    if(next){
      boundaries(s,next,props);
      if(token.node)fire(next,'gotpointercapture',init);
    }
    s.override=token;
  }
  // Keep the connection of every ancestor on the old path. Removing and
  // reinserting an element loses its over state even if the next hit is on
  // that very element. The first surviving ancestor still owns its enter.
  function boundary(state,prefix,target,props) {
    const field=prefix==='pointer'?'pointerPath':'mousePath';
    const path=state[field];
    if(target?path?.[0]?.node===target:!path?.length)return;
    const removed=path?.length&&!path[0].node;
    const before=path?.map(token=>token.node).filter(Boolean)??[];
    const previous=before[0]??null;
    const after=ancestors(target);
    state[field]=after.map(captureToken).filter(Boolean);
    let a=before.length,b=after.length;
    while(a&&b&&before[a-1]===after[b-1]){a--;b--}
    const init={...props,movementX:0,movementY:0,
      button:prefix==='mouse'?0:state.type==='touch'?props.button:-1,
      bubbles:true,cancelable:true,composed:true};
    if(previous){
      init.relatedTarget=target;
      if(!removed)fire(previous,prefix+'out',init);
      const leave={...init,bubbles:false,cancelable:false,composed:false};
      for(let i=0;i<a;i++)if(before[i].isConnected)fire(before[i],prefix+'leave',leave);
    }
    if(target?.isConnected){
      init.relatedTarget=removed?null:previous;
      fire(target,prefix+'over',init);
      const enter={...init,bubbles:false,cancelable:false,composed:false};
      for(let i=b-1;i>=0;i--)if(after[i].isConnected)fire(after[i],prefix+'enter',enter);
    }
  }
  function boundaries(s,target,props) {
    boundary(s,'pointer',target,props);
    if(s.type!=='touch'&&s.primary)boundary(s,'mouse',target,props);
  }
  function tapMouse(target,props,move=true){
    const init={...props,button:0,buttons:0,detail:0};
    boundary(touchMouse,'mouse',target,init);
    if(move&&target?.isConnected)fire(target,'mousemove',init);
  }
  function modifiers(bits){
    for(const s of devices.values())if(s.sample){
      s.sample.altKey=!!(bits&1);
      s.sample.ctrlKey=!!(bits&2);
      s.sample.metaKey=!!(bits&4);
      s.sample.shiftKey=!!(bits&8);
    }
  }
  // Layout and scrolling can move an element under a hovering pointer
  // without producing a new physical motion sample.
  function recheck(hover) {
    if(checkingHit)return;
    checkingHit=true;
    try{
      for(const s of devices.values()){
        if(s.type==='touch'||!s.pointerPath?.length||!s.sample||s.pending||s.captured||s.pressedFrame)continue;
        const target=hitTest(s);
        if(s.previous===target&&s.mousePath?.[0]?.node===target)continue;
        if(s.previous!==target)hover(target);
        boundaries(s,target,{...s.sample,buttons:s.buttons});
      }
    }finally{checkingHit=false;}
  }
  function touch(s,type,props){
    if(!s.touchTarget)return;
    s.contact={...props,target:s.touchTarget};
    const contacts=[];
    for(const device of devices.values())if(device.type==='touch'&&device.buttons&&device.contact)contacts.push(device.contact);
    const prevented=current().realm?.dispatchTouch(s.touchTarget,type,s.contact,contacts,!s.pan?.axis);
    if(prevented&&s.pan&&!s.pan.axis){
      s.pan.allowed=0;
      const press=s.presses.get(0);
      if(press)press.cancelledTouch=true;
    }
    return prevented;
  }
  function begin(s,target,options,x,y){
    if(s.type==='touch'){
      s.primary=![...devices.values()].some(p=>p!==s&&p.type==='touch'&&p.buttons);
      s.active=true;
      s.touchTarget=target;
      // Freeze touch-action before handlers can mutate the current gesture.
      s.pan={x,y,allowed:panPolicy(target),axis:null};
    }
    const props=properties(s,options,x,y);
    // Non-hovering contacts enter at the instant the primary button is
    // pressed. Their exit events similarly carry the release sample.
    if(s.type==='touch')boundaries(s,target,{...props,buttons:1,pressure:options.pressure??0.5});
    else if(s.type!=='mouse')boundaries(s,target,props);
    if(s.type==='touch'||s.type==='pen')s.pending=target;
  }
  function retarget(s,target,options,x,y){
    if(!s.pending&&!s.captured&&!s.pointerPath?.length)return target;
    const props=properties(s,options,x,y);
    process(s,props);
    const result=s.captured??target;
    boundaries(s,result,props);
    return result;
  }
  function pan(s,props){
    const gesture=s.pan;
    if(!gesture?.allowed)return;
    const dx=gesture.x-props.clientX,dy=gesture.y-props.clientY;
    if(!gesture.axis){
      if(Math.hypot(dx,dy)<8)return;
      const horizontal=Math.abs(dx)>Math.abs(dy);
      const direction=horizontal?(dx<0?1:2):(dy<0?4:8);
      if(!(gesture.allowed&direction)){
        gesture.allowed=0;
        return;
      }
      // Near the diagonal a two-axis gesture may pan both ways, provided
      // touch-action and the scrollable ancestors permit both directions.
      const axes=(dx<0?1:2)|(dy<0?4:8);
      const diagonal=Math.min(Math.abs(dx),Math.abs(dy))*2>=Math.max(Math.abs(dx),Math.abs(dy));
      gesture.axis=diagonal&&(gesture.allowed&axes)===axes?'both':horizontal?'x':'y';
      // Chromium sends a neutral sample when the browser takes over the
      // gesture. The actual contact is still available to Touch Events.
      const cancel={pointerType:s.type,pointerId:s.id,isPrimary:s.primary,button:0,buttons:0,
        pressure:0,width:1,height:1,bubbles:true,composed:true,cancelable:false};
      fire(s.captured??s.previous,'pointercancel',cancel);
      s.active=false;
      s.pending=null;
      process(s,cancel);
      boundaries(s,null,cancel);
    }
    gesture.x=props.clientX;
    gesture.y=props.clientY;
    scroll(s.touchTarget,gesture.axis==='y'?0:dx,gesture.axis==='x'?0:dy,gesture);
  }
  function move(s,hit,x,y,options,enterFrame=false){
    if(s.type==='touch'&&!s.buttons)return;
    const props=properties(s,options,x,y,true);
    if(s.pan?.axis){
      touch(s,'touchmove',props);
      pan(s,props);
      return;
    }
    process(s,props);
    let target=s.captured??hit;
    boundaries(s,target,props);
    // The embedded document owns the movement sample. Its container in
    // the parent receives the crossing events for the viewport boundary.
    if(enterFrame||!target?.isConnected)return;
    if(current().realm?.rawPointerUpdates){
      const page=current();
      fire(target,'pointerrawupdate',{...props,bubbles:true,composed:true,cancelable:false});
      if(!page.realm||page!==current())return;
      // A raw-update handler can replace the target before pointermove.
      if(!s.captured&&(current().dirty||!target.isConnected))target=hitTest(s);
    }
    finishMove(s,target,props);
  }
  function finishMove(s,target,props=s.sample){
    boundaries(s,target,props);
    if(!target?.isConnected)return;
    const init={...props,bubbles:true,composed:true,cancelable:true};
    fire(target,'pointermove',init);
    if(s.type==='touch'){
      touch(s,'touchmove',props);
      pan(s,props);
    }
    else if(!s.suppressMouse&&s.primary)fire(target,'mousemove',{...init,button:0});
  }
  function end(s,hit,props){
    if(s.buttons)return;
    s.pending=null;
    const hadCapture=!!s.captured;
    process(s,props);
    if(s.type==='touch'){
      const prevented=touch(s,'touchend',props);
      boundaries(s,null,props);
      s.touchTarget=s.contact=null;
      s.active=false;
      devices.delete(s.id);
      return prevented;
    }else if(hadCapture&&(!hit||hit.isConnected))boundaries(s,hit,props);
  }
  return {capture,device,properties,retarget,begin,move,finishMove,end,touch,tapCount,tapMouse,modifiers,recheck,
    clear(){devices.clear();touchMouse.mousePath=null;lastTap=null;}};
}

// The callback list belongs to the element, including across source changes.
// A document only schedules a rendering opportunity when an observed video
// actually presents a picture. Never generate frames from a playback timer.
const observers=new WeakMap();

export function installVideoFrameCallbacks({prototype,receiver,realm,now,request,preview,capture,alive}) {
  const pending=new Map();
  function flush(timestamp){
    const frames=[...pending.values()];
    pending.clear();
    for(const {state,handles,metadata} of frames){
      for(const handle of handles){
        if(!alive())return;
        const callback=state.callbacks.get(handle);
        if(!callback)continue;
        state.callbacks.delete(handle);
        // A callback may cancel another one or mutate its metadata object.
        callback(timestamp,{...metadata,expectedDisplayTime:Math.max(timestamp,metadata.presentationTime)});
      }
    }
  }
  const methods={
    requestVideoFrameCallback(callback) {
      const node=receiver(this);
      if(typeof callback!=='function')throw new realm.inputValueIntrinsics.TypeError('Expected a callback');
      let state=observers.get(node);
      if(!state)observers.set(node,state={next:0,callbacks:new Map()});
      do{state.next=state.next+1>>>0;}while(!state.next||state.callbacks.has(state.next));
      state.callbacks.set(state.next,capture(callback));
      if(state.callbacks.size===1)preview(node);
      return state.next;
    },
    cancelVideoFrameCallback(handle) {
      const node=receiver(this);
      if(!arguments.length||typeof handle==='bigint'||typeof handle==='symbol')
        throw new realm.inputValueIntrinsics.TypeError('Expected a callback handle');
      const id=+handle>>>0;
      observers.get(node)?.callbacks.delete(id);
    }
  };
  for(const [name,value] of Object.entries(methods))
    Object.defineProperty(prototype,name,{value,writable:true,configurable:true,enumerable:true});
  return {
    initialize(global){
      for(const fn of Object.values(methods))Object.setPrototypeOf(fn,global.Function.prototype);
    },
    requested:node=>!!observers.get(node)?.callbacks.size,
    presented(node,width,height,mediaTime,presentedFrames) {
      const state=observers.get(node);
      if(!state?.callbacks.size)return;
      const metadata={width,height,mediaTime,presentedFrames,presentationTime:now()};
      // Multiple pictures between two paints are coalesced. Snapshot the
      // handles before dispatch so a re-entrant request waits for new pixels.
      const schedule=!pending.size;
      pending.set(node,{state,metadata,handles:[...state.callbacks.keys()]});
      if(schedule)request(flush);
    },
  };
}

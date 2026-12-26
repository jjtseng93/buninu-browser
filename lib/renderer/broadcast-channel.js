import {rememberMessageOrigin} from './origin.js';
import {encodingString} from './encoding-string.js';
import {serialize,deserialize} from 'bun:jsc';
import {sharedData} from './clone-graph.js';
import { engineGlobal } from "./engine-globals.js";
import {callRenderer,answerThread} from './thread-call.js';

// Bun supplies the structured-clone transport. Names are scoped by browser
// origin; the native channels and their event objects never reach page code.
const NativeBroadcastChannel = globalThis.BroadcastChannel;
const SharedBuffer = globalThis.SharedArrayBuffer;
const states = new WeakMap();
let subscribe;

// One native endpoint per local channel mirrors the already cloned graph.
// Posting a remote arrival on that endpoint reaches the local subscribers
// without echoing it back. No page getter participates in a second clone.
export function installBroadcastRelay(send) {
  let generation;
  const mirrors=new Map();
  subscribe=(origin,name,key)=>{
    if(origin==='null')return;
    let entry=mirrors.get(key);
    if(!entry){
      const native=new NativeBroadcastChannel(key);
      entry={native,count:0,pending:new Int32Array(new SharedBuffer(4))};
      mirrors.set(key,entry);
      const transmit=(op,bytes)=>send({type:'broadcast',generation,op,origin,name,bytes});
      const retire=()=>{
        if(entry.count||Atomics.load(entry.pending,0)||mirrors.get(key)!==entry)return;
        mirrors.delete(key);
        native.close();
        transmit('close');
      };
      entry.retire=retire;
      native.onmessage=native.onmessageerror=event=>{
        if(mirrors.get(key)!==entry)return;
        let bytes=null;
        if(event.type==='message'&&!containsSharedData(event.data)){
          try{bytes=serialize(event.data)}catch{}
        }
        transmit('post',bytes);
        if(Atomics.load(entry.pending,0))Atomics.sub(entry.pending,0,1);
        retire();
      };
      transmit('open');
    }
    entry.count++;
    return {pending:entry.pending,close(){entry.count--;entry.retire()}};
  };
  return {
    reset(epoch){
      for(const entry of mirrors.values())entry.native.close();
      mirrors.clear();generation=epoch;
    },
    receive(message){
      if(message.generation!==generation)return;
      const entry=mirrors.get(JSON.stringify([message.origin,message.name]));
      if(!entry)return;
      try{entry.native.postMessage(deserialize(message.bytes))}
      catch{entry.native.postMessage({data:null,failed:true})}
    },
  };
}

// Bun transports local messages between threads. Only the renderer owns
// the browser-wide mirror. Establish it before even the first synchronous
// post, and retain it until queued posts survive an immediate close().
export function installThreadBroadcasts(send){
  let serial=0;
  subscribe=(origin,name)=>{
    if(origin==='null')return;
    const id=++serial;
    const pending=callRenderer(send,{op:'broadcast-open',id,name});
    return {pending,close:()=>send({op:'broadcast-close',id})};
  };
}

export function threadBroadcasts(origin){
  const live=new Map();
  return {
    open(request){
      answerThread(request,()=>{
        const {id,name}=request;
        const handle=subscribe?.(origin,name,JSON.stringify([origin,name]));
        if(handle)live.set(id,handle);
        return handle?.pending;
      });
    },
    close(id){live.get(id)?.close();live.delete(id)},
    dispose(){
      for(const handle of live.values())handle.close();
      live.clear();
    },
  };
}

// JSC's byte serializer copies SharedArrayBuffer to an ordinary buffer.
// Across agent clusters the receiver must get messageerror instead.
function containsSharedData(root){
  const pending=[root],seen=new Set();
  while(pending.length){
    const item=pending.pop();
    if(!item||typeof item!=='object'||seen.has(item))continue;
    if(sharedData(item))return true;
    if(ArrayBuffer.isView(item)||item instanceof ArrayBuffer)continue;
    seen.add(item);
    if(item instanceof Map)item.forEach((v,k)=>pending.push(k,v));
    else if(item instanceof Set)item.forEach(v=>pending.push(v));
    else for(const key of Object.keys(item))pending.push(item[key]);
  }
  return false;
}

export function createBroadcastChannels({ origin, eventTargets, realm, runTask, DOMException, ports }) {
  const {EventTarget, dispatchTaskEvent, defineHandler} = eventTargets;
  const invalid = message => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  // Renderer workers have separate module state but share Bun's channel
  // transport, so a counter would collide for unrelated opaque documents.
  const scope = origin === "null" ? `opaque:${engineGlobal("crypto").randomUUID()}` : origin;
  const live = new Set();
  const context = {disposed:false, live, handlers:{}};
  const stateOf = object => {
    const state = states.get(object);
    if (!state) throw invalid("Illegal invocation");
    return state;
  };
  function BroadcastChannel(name) {
    if (!new.target) throw invalid("Constructor BroadcastChannel requires 'new'");
    if (!arguments.length) throw invalid("BroadcastChannel requires a name");
    const self = Reflect.construct(EventTarget, [], new.target);
    const channelName = encodingString(name, (_name, message) => invalid(message));
    // A saved constructor from a detached frame still constructs an inert
    // channel. Do not reopen native resources after its realm was disposed.
    const key = JSON.stringify([scope, channelName]);
    const native = context.disposed ? null : new NativeBroadcastChannel(key);
    const state = { native, name: channelName, closed: false, context };
    states.set(self, state);
    if (!native) return self;
    state.relay=subscribe?.(origin,channelName,key);
    live.add(state);
    for (const type of ["message", "messageerror"]) {
      native.addEventListener(type, incoming => {
        if (context.disposed || state.closed) return;
        runTask(() => {
          if (context.disposed || state.closed) return;
          const packet=type==='message'?(ports?.receive(incoming.data)??incoming.data):{data:null,failed:true};
          const event = realm.messageEvent(packet.failed?'messageerror':type, {
            data: realm.exposeClonedData?.(packet.data) ?? packet.data, origin });
          rememberMessageOrigin(event,origin);
          // Public dispatchEvent deliberately clears isTrusted. Delivery is
          // internal, just like XHR, and must not call page-overridden methods.
          dispatchTaskEvent(self, event);
        });
      });
    }
    return self;
  }
  BroadcastChannel.prototype = Object.create(EventTarget.prototype, {
    constructor: { value: BroadcastChannel, writable: true, configurable: true },
    name: { get() { return stateOf(this).name; }, enumerable: true, configurable: true },
    postMessage: { value(message) {
      const state = stateOf(this);
      if (!arguments.length) throw invalid("postMessage requires a message");
      // HTML checks messaging eligibility before the closed flag or cloning.
      // In particular, detached-frame channels silently ignore even an
      // uncloneable value, but Web IDL argument checks still run first.
      if (state.context.disposed) return;
      if (state.closed) throw new DOMException("The channel is closed", "InvalidStateError");
      // The page exposes Bun's DOMException. Native clone errors already have
      // the correct brand; author getter exceptions must retain their identity.
      const packet=ports?.encode(message)??{data:message};
      const pending=state.relay?.pending;
      if(pending)Atomics.add(pending,0,1);
      try{state.native.postMessage(packet)}
      catch(error){if(pending)Atomics.sub(pending,0,1);throw error}
    }, writable: true, enumerable: true, configurable: true },
    close: { value() {
      const state = stateOf(this);
      if (state.closed) return;
      state.closed = true;
      state.native?.close();
      state.relay?.close();
      state.native = null;
      state.context.live.delete(state);
    }, writable: true, enumerable: true, configurable: true },
    [Symbol.toStringTag]: { value: "BroadcastChannel", configurable: true },
  });
  Object.setPrototypeOf(BroadcastChannel,EventTarget);
  Object.defineProperty(BroadcastChannel,'prototype',{writable:false});
  for (const type of ["message", "messageerror"]) {
    // Replacing an event handler preserves its position among listeners.
    defineHandler(BroadcastChannel.prototype, type);
    const descriptor = Object.getOwnPropertyDescriptor(BroadcastChannel.prototype, `on${type}`);
    context.handlers[type] = descriptor;
    Object.defineProperty(BroadcastChannel.prototype, `on${type}`, {
      ...descriptor,
      get() { return stateOf(this).context.handlers[type].get.call(this); },
      set(handler) { stateOf(this).context.handlers[type].set.call(this, handler); },
    });
  }
  return { BroadcastChannel,
    initialize(global) {
      for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(BroadcastChannel.prototype)))
        for(const fn of [descriptor.get,descriptor.set,descriptor.value])
          if(typeof fn==='function'&&fn!==BroadcastChannel)Object.setPrototypeOf(fn,global.Function.prototype);
    },
    dispose() {
    context.disposed = true;
    for (const state of live) { state.native.close(); state.relay?.close(); state.native = null; }
    live.clear();
  } };
}

/**
 * Cross-document messaging for one document's realm (HTML §9.3, §9.4):
 * window.postMessage between the frames of a page, the WindowProxy-like
 * objects that stand for other frames, and MessageChannel / MessagePort.
 *
 * Frames are reached through window handles (see page-renderer.js): host
 * objects with the frame's origin, its parent and a way to deliver a message
 * into its current realm. A remote handle uses a private port transport.
 * Transferring a port moves its pending queue to the receiving realm.
 *
 * A frame's WindowProxy outlives the child document it first exposed.
 * Resolve the current Window on each access, including an origin change.
 */

import {entryWindow,incumbentWindow,windowFunction,originalWindowFunction} from './script-settings.js';
import {encodingString} from './encoding-string.js';
import {creationRealmOf} from './callback-realm.js';
import {MessageChannel as NativeMessageChannel,MessagePort as NativeMessagePort} from 'node:worker_threads';
import {types} from 'node:util';
import { registerWindow,registerFrameWindow,windowTarget } from './window-brand.js';
import {opaqueOriginKey,rememberMessageOrigin} from './origin.js';
import {restrictedLocation} from './location-ancestor-origins.js';
import { uncloneableFacade } from './uncloneable.js';
import {moduleSource,restoreModule,inheritModuleSources} from './wasm-source.js';
import {bitmapSlots,hasBitmaps,checkBitmap,closeBitmap} from './bitmap-transfer.js';
import {hasImageData,imageDataRecord} from './image-data.js';
import {hasVideoFrames,isVideoFrame,isFrameClosed,closeFrame,frameSnapshot} from './video-frame.js';
import {hasCodecData,isCodecData,isAudioData,isAudioClosed,closeAudio,codecSnapshot} from './codec-data.js';
import { snapshotGraph, sharedData } from './clone-graph.js';
import { cloneException } from './dom-exception.js';
import { handles, hasFileHandles, snapshotFileHandle } from '../file-system/handles.js';
import { validPath, validToken } from '../file-system/locator.js';

// Native cloning loses the private slots of our filesystem handles. Look
// only at data descriptors, never run getters or proxies during discovery.
// An accessor can itself create a handle, so let the snapshotter read it
// once. Binary payloads never need a walk of their individual elements.
const memoryBuffer=Object.getOwnPropertyDescriptor(WebAssembly.Memory.prototype,'buffer').get;
function needsSnapshot(message,isolated){
  if(isolated&&!hasFileHandles&&!hasVideoFrames&&!hasCodecData&&!hasBitmaps&&!hasImageData||message===null||typeof message!=='object')return false;
  const pending=[message],seen=new Set();
  const add=value=>{if(value!==null&&typeof value==='object')pending.push(value)};
  while(pending.length){
    const value=pending.pop();
    if(hasImageData&&imageDataRecord(value)||hasBitmaps&&bitmapSlots.has(value))return true;
    if(moduleSource(value)||handles.has(value)||hasVideoFrames&&isVideoFrame(value)||hasCodecData&&isCodecData(value)||types.isNativeError(value)||!isolated&&sharedData(value))return true;
    if(types.isProxy(value)||ArrayBuffer.isView(value)||types.isAnyArrayBuffer(value))continue;
    if(seen.has(value)){
      // Bun clones two references to a Memory as two different wrappers.
      try{memoryBuffer.call(value);return true}catch{}
      continue;
    }
    seen.add(value);
    if(types.isMap(value))Map.prototype.forEach.call(value,(v,k)=>{add(k);add(v)});
    else if(types.isSet(value))Set.prototype.forEach.call(value,add);
    else for(const key of Object.keys(value)){
      const descriptor=Object.getOwnPropertyDescriptor(value,key);
      if(!descriptor||!('value' in descriptor))return true;
      add(descriptor.value);
    }
  }
  return false;
}

// Captured before lockdown: messages are cloned by the host.
const hostStructuredClone = globalThis.structuredClone;
const nativePortClose=NativeMessagePort.prototype.close;
const nativePortUnref=NativeMessagePort.prototype.unref;
const hostQueueMicrotask=globalThis.queueMicrotask;

// Some Bun versions return the sender's MessagePort identity from a native
// in-process clone. Repair only the resulting graph, never author objects.
// Shared references in ordinary records, Map keys, Set entries and cycles
// must all point at the new receiving facade.
export function replaceClonedTransfers(root,replacements) {
  const pending=[],seen=new WeakSet();
  const replace=value=>{
    if(replacements.has(value))return replacements.get(value);
    if(value!==null&&typeof value==='object'&&!seen.has(value)){seen.add(value);pending.push(value);}
    return value;
  };
  const result=replace(root);
  while(pending.length){
    const value=pending.pop();
    if(types.isMap(value)){
      const entries=[...Map.prototype.entries.call(value)];Map.prototype.clear.call(value);
      for(const [key,item]of entries)Map.prototype.set.call(value,replace(key),replace(item));
    }else if(types.isSet(value)){
      const entries=[...Set.prototype.values.call(value)];Set.prototype.clear.call(value);
      for(const item of entries)Set.prototype.add.call(value,replace(item));
    }else if(Array.isArray(value)||Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null||types.isNativeError(value)){
      for(const [key,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(value)))
        if('value' in descriptor){const next=replace(descriptor.value);if(next!==descriptor.value)Object.defineProperty(value,key,{...descriptor,value:next});}
    }
  }
  return result;
}

function freshNativePort() {
  const channel=new NativeMessageChannel();
  nativePortClose.call(channel.port2);
  nativePortUnref.call(channel.port1);
  return channel.port1;
}

// A canvas is transferable but cannot be cloned as an ordinary EventTarget.
// Use a private native transfer slot so Bun serializes the graph once, skips
// expandos and rejects omitted transfers. No port endpoint is exposed.
const canvasTransfers=new WeakMap();
export function transferableCanvas(prototype,adapter) {
  const canvas=freshNativePort();
  Object.setPrototypeOf(canvas,prototype);
  canvasTransfers.set(canvas,adapter);
  return canvas;
}
export function describeThreadCanvas(canvas) {
  return canvasTransfers.get(canvas).describe(canvas);
}
// Message delivery is a task, not a timer: setImmediate runs it on the next
// turn of the event loop, where setTimeout(0) waits for the next millisecond
// tick (pages that yield through a MessageChannel do it thousands of times).
const hostQueueTask = globalThis.setImmediate ?? ((task) => globalThis.setTimeout(task, 0));

/**
 * One end of a message channel. `owner` is the messaging of the realm that
 * holds the port now (null while it is in transit); messages wait in `queue`
 * until that realm has started the port.
 */
class PortEndpoint {
  constructor(native) {this.native=native;nativePortUnref.call(native);}
  peer = null;
  owner = null;
  facade = null;
  queue = [];
  scheduled = 0;
  generation = 0;
  started = false;
  closed = false;

  enqueue(message, earlier = false) {
    if (this.returnQueue && !earlier && !this.closed) {this.returnQueue.push(message);return;}
    if (this.closed) {discardPortTransfers(message.ports);return;}
    if (this.forward) {this.forward(message);return;}
    this.queue.push(message);
    this.flush();
  }

  finishReturn() {
    const pending=this.returnQueue;
    this.returnQueue=null;
    for(const packet of pending??[])this.enqueue(packet);
  }

  flush() {
    // Pending messages belong to the endpoint, including after transfer.
    // Scheduling a task must not remove its message from this queue.
    while (this.owner && this.started && !this.closed && this.scheduled < this.queue.length) {
      this.owner.deliverToPort(this, this.queue[this.scheduled++], this.generation);
    }
  }
}

// Only a renderer transport may create an endpoint without a local peer.
// It still has a real transferable native slot and normal queue semantics.
export function remotePortEndpoint(enqueue) {
  const endpoint=new PortEndpoint(freshNativePort());
  if(enqueue)endpoint.peer={enqueue};
  return endpoint;
}

/** Discard only in-transit endpoints whose message can no longer be delivered.
 * This host-only cleanup never invokes author methods and never closes a port
 * already adopted by its receiver. Queued nested transfers are discarded too.
 */
export function discardPortTransfers(ports) {
  const pending=[...ports],seen=new Set();
  while(pending.length){
    const endpoint=pending.pop();
    if(endpoint.owner||seen.has(endpoint))continue;
    seen.add(endpoint);endpoint.closed=true;
    endpoint.threadPort?.close();
    endpoint.threadRelay?.close();
    nativePortClose.call(endpoint.native);
    endpoint.generation++;endpoint.scheduled=0;
    const peer=endpoint.peer;endpoint.peer=null;
    if(peer?.peer===endpoint)peer.peer=null;
    for(const packet of endpoint.queue)for(const child of packet.ports)pending.push(child);
    for(const packet of endpoint.returnQueue??[])for(const child of packet.ports)pending.push(child);
    endpoint.returnQueue=null;
    endpoint.queue.length=0;
  }
}

// Every realm's port objects, by object: a same-origin frame may pass a port
// of its own realm to another realm's postMessage.
const portEndpoints = new WeakMap();
const portContexts = new WeakMap();
const channelPorts = new WeakMap();
// Keep the brand after closing or transferring a port, without retaining it.
const messageObjects = new WeakSet();
export function isMessageObject(value) { return messageObjects.has(value)||isVideoFrame(value)||isCodecData(value); }

// The window handle of the realm running page code. A
// same-origin frame calls another frame's postMessage directly; the message
// is still from the caller (HTML's incumbent settings object). Keep it across
// promise continuations too: a synchronous stack loses the sender after await.
// This host-only context is never exposed to page scripts.
const windowRecords=new WeakMap();
const childWindows = new WeakMap();

// Keep the empty forwarding target extensible. Copying a non-configurable
// property onto it would pin data from a previous document across navigation.
function childWindow(handle,accessible,restricted){
  let proxy=childWindows.get(handle);
  if(proxy)return proxy;
  function current(){
    const redirected=handle.redirected?.();
    const global=!redirected&&accessible(handle)&&handle.global();
    return global||restricted(redirected||handle);
  }
  const expose=(value,target)=>value===target?proxy:windowFunction(value,handle);
  proxy=new Proxy(Object.create(null),{
    get(_target,key){
      const target=current();
      return expose(Reflect.get(target,key),target);
    },
    has:(_target,key)=>Reflect.has(current(),key),
    set(_target,key,value){return Reflect.set(current(),key,value)},
    getOwnPropertyDescriptor(_target,key){
      const target=current(),d=Reflect.getOwnPropertyDescriptor(target,key);
      if(!d)return undefined;
      if('value' in d)d.value=expose(d.value,target);
      return {...d,configurable:true};
    },
    defineProperty(_target,key,d){
      return d.configurable!==false&&Reflect.defineProperty(current(),key,d);
    },
    deleteProperty:(_target,key)=>Reflect.deleteProperty(current(),key),
    ownKeys:()=>Reflect.ownKeys(current()),
    getPrototypeOf:()=>Reflect.getPrototypeOf(current()),
    setPrototypeOf:(_target,p)=>Reflect.getPrototypeOf(current())===p,
    preventExtensions:()=>false,
  });
  childWindows.set(handle,proxy);
  return registerFrameWindow(proxy,current);
}

// A listener can be created, registered and dispatched in three different
// windows. Prefer the author's own realm over the registration context.
export function windowListenerOwner(self,listener){
  return creationRealmOf(originalWindowFunction(listener))?.window??incumbentWindow()??self;
}

/** The origin a document's URL serializes to ("null" when opaque). */
export function originOf(url) {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.origin : "null";
  } catch {
    return "null";
  }
}

/**
 * Message ports for one realm (a document's or a worker's): MessageChannel,
 * MessagePort, and moving ports in and out of the realm with postMessage.
 * `makeEvent(data, ports)` builds the realm's message event; `queueTask`
 * runs a task of the realm; DOM EventTarget owns event dispatch and listeners.
 */
export function createPorts({ eventTargets, makeEvent, queueTask, DOMException, isolated=false, typeError = message => new TypeError(message) }) {
  const endpoints = portEndpoints;
  const owned = new Set();
  const context = {handlers:{}};

  function MessagePort() {
    throw typeError("Illegal constructor");
  }
  // A port that was transferred away keeps its listeners but no endpoint: it does nothing.
  const endpointOf = (port) => {
    if (!portContexts.has(port)) throw typeError("Illegal invocation");
    return endpoints.get(port) ?? null;
  };
  function start(port) {
    const endpoint = endpointOf(port);
    if (!endpoint || endpoint.started) return;
    endpoint.started = true;
    endpoint.flush();
  }

  const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
  function sequence(transfer, iterator) {
    if (typeof iterator !== 'function') throw typeError('Expected an iterable transfer sequence');
    return Array.from({[Symbol.iterator]() { return Reflect.apply(iterator, transfer, []); }}, item => {
      if (!object(item)) throw typeError('Transfer entries must be objects');
      return item;
    });
  }
  function transferList(options, allowSequence) {
    if (options == null) return [];
    if (!object(options)) throw typeError('Expected transfer options');
    // postMessage accepts a sequence or a dictionary. structuredClone only
    // accepts the dictionary, even if that object is itself iterable.
    if (allowSequence) {
      const iterator = options[Symbol.iterator];
      if (iterator != null) return sequence(options, iterator);
    }
    const transfer = options.transfer;
    if (transfer === undefined) return [];
    if (!object(transfer)) throw typeError('Expected a transfer sequence');
    return sequence(transfer, transfer[Symbol.iterator]);
  }
  function packMessage(message, options) {
    return packList(message, transferList(options, true));
  }

  /**
   * A message and its transfer list as they leave this realm: the data
   * cloned (other transferables, such as ArrayBuffers, move with it) and the
   * ports taken out. Serialization failures leave transfers untouched.
   */
  function pack(message, transfer, external=false) {
    if(transfer!==undefined&&!object(transfer))throw typeError('Expected a transfer sequence');
    const list=transfer===undefined?[]:sequence(transfer,transfer[Symbol.iterator]);
    return packList(message, list, external);
  }
  let hydrateFile;
  const dataError=()=>new DOMException('The message could not be cloned','DataCloneError');
  const nativeTransfer=item=>portContexts.has(item)||canvasTransfers.has(item);
  // The side table travels in the same native clone graph, never inside
  // author data. Isolated CPU workers without OPFS keep the native path.
  // Outside isolation a getter can introduce shared data anywhere in a
  // message and must be read exactly once, before transfer commits.
  function encode(message,external=false) {
    if(!external&&!needsSnapshot(message,isolated))return {data:message};
    return snapshot(message,false,external);
  }
  function snapshot(message,storage=false,external=false) {
    let modules,nativeModules;
    const encodeModule=item=>{
      // JSC creates one wrapper per occurrence. Carry the module once
      // and repair aliases, preserving native clones within a process.
      const target={};
      if(external)(modules??=[]).push([target,moduleSource(item)]);
      else (nativeModules??=[]).push([target,item]);
      return target;
    };
    const {root,handles,errors,memories,images}=snapshotGraph(message,null,item=>channelPorts.has(item),
      item=>(hasVideoFrames&&frameSnapshot(item,dataError))||(hasCodecData&&codecSnapshot(item,dataError))||
        (hasImageData&&api.imageData?.snapshot(item))||
        (hasBitmaps&&bitmapSlots.has(item)&&api.snapshotBitmap(item,dataError)),null,dataError,null,snapshotFileHandle,
      storage?null:nativeTransfer,!storage&&isolated,encodeModule);
    if(storage&&images?.some(record=>record.frame))throw dataError();
    return handles || memories || modules || nativeModules || errors.length || images
      ? {data:root,metadata:{handles,errors,memories,modules,nativeModules,images}} : {data:root};
  }
  function finishCopy(from,to){
    if(from.metadata?.nativeModules)inheritModuleSources(from.metadata.nativeModules,to.metadata.nativeModules);
    return to;
  }
  function copy(message,list,external) {
    if (!external&&!needsSnapshot(message,isolated))return {data:clone(message,DOMException,list)};
    let from;
    if(!list.length){
      from=snapshot(message,false,external);
      return finishCopy(from,clone(from,DOMException));
    }
    // The engine validates the entire transfer list before entering the
    // graph. Defer author getters until that step has succeeded.
    const copy=clone({get packet(){return from=snapshot(message,false,external)}},DOMException,list);
    return finishCopy(from,copy.packet);
  }
  function decode(packet) {
    if(!packet.metadata)return packet.data;
    const {handles,errors,memories,modules,nativeModules,canvases,images}=packet.metadata;
    if(images){
      for(const record of images){
        const {target,frame,bitmap}=record;
        if(bitmap)api.restoreBitmap(target,bitmap,dataError);
        else if(!frame)api.imageData.hydrate(target,record);
        else{
          if(!api.hydrateCodecData||packet.allowModules===false)throw dataError();
          api.hydrateCodecData(target,frame);
        }
      }
    }
    if(canvases){
      const replacements=new Map(canvases.map(([marker,info])=>[marker,api.hydrateCanvas(info)]));
      packet.data=replaceClonedTransfers({data:packet.data,errors},replacements).data;
    }
    if(nativeModules)packet.data=replaceClonedTransfers({data:packet.data,errors},new Map(nativeModules)).data;
    if(modules){
      if(!packet.allowModules)throw dataError();
      const replacements=new Map(modules.map(([marker,source])=>[marker,restoreModule(source)]));
      packet.data=replaceClonedTransfers({data:packet.data,errors},replacements).data;
    }
    if(memories)packet.data=replaceClonedTransfers({data:packet.data,errors},new Map(memories)).data;
    if(handles){
      if(!hydrateFile)throw dataError();
      for(const h of handles){
        if(!validPath(h.path)||!validToken(h.bucket)||
            h.kind!=='directory'&&!(h.kind==='file'&&h.path))throw dataError();
        hydrateFile(h.target,h);
      }
    }
    for(const {error,cause} of errors)
      Object.defineProperty(error,'cause',{value:cause,configurable:true,writable:true});
    return packet.data;
  }
  function receive(packet) {
    if(!packet.metadata&&!packet.canvases?.length)return packet;
    try{
      // A cooperative transfer already has one private native slot per
      // canvas. Re-home it in place to keep aliases in the cloned graph.
      for (const canvas of packet.canvases ?? []) {
        const source = canvasTransfers.get(canvas);
        if (api.canvasTransfer && source !== api.canvasTransfer) {
          api.canvasTransfer.adopt(canvas,source);
          canvasTransfers.set(canvas,api.canvasTransfer);
        }
      }
      decode(packet);
      return packet;
    }
    catch{
      discardPortTransfers(packet.ports??[]);
      return {data:null,failed:true,ports:[]};
    }
  }
  function packList(message, list, external=false) {
    // Convert even an empty-looking author iterable before taking this path.
    if (!list.length) return {...copy(message,list,external),ports:list};
    for(const value of list)if(portContexts.has(value)&&(!endpoints.has(value)||endpoints.get(value).closed))
      throw new DOMException('MessagePort is already detached','DataCloneError');
    const ports = list.filter((item) => endpoints.has(item));
    if (new Set(list).size !== list.length) throw new DOMException("An object is transferred twice", "DataCloneError");
    const canvases=list.filter(item=>canvasTransfers.has(item));
    const transferableFrame=item=>isVideoFrame(item)||isAudioData(item)||bitmapSlots.has(item);
    const frames=hasVideoFrames||hasCodecData||hasBitmaps?list.filter(transferableFrame):[];
    if (ports.length || canvases.length || frames.length) {
      const checkTransfers=()=>{
        for(const canvas of canvases)canvasTransfers.get(canvas).check(canvas);
        for(const item of frames){
          if(bitmapSlots.has(item))checkBitmap(item,dataError);
          else if(isVideoFrame(item)?isFrameClosed(item):isAudioClosed(item))throw dataError();
        }
      };
      checkTransfers();
      // Chromium finalizes ArrayBuffers before disentangling ports. A getter
      // that moves a listed port therefore leaves buffers detached even when
      // the later port move fails. Serialization errors still detach nothing.
      // Getters can acquire a context or re-transfer a canvas. Recheck at
      // the end of serialization, before native buffers are detached.
      let from;
      const payload={get packet(){return from=encode(message,external)},ports};
      if(canvases.length)payload.canvases=canvases;
      if(canvases.length||frames.length)
        Object.defineProperty(payload,'validate',{enumerable:true,get:checkTransfers});
      // Only detach frames after the full graph and native transfers succeed.
      const envelope = clone(payload, DOMException, frames.length?list.filter(item=>!transferableFrame(item)):list);
      for(const frame of frames){
        if(isVideoFrame(frame))closeFrame(frame);
        else if(bitmapSlots.has(frame))closeBitmap(frame);
        else closeAudio(frame);
      }
      finishCopy(from,envelope.packet);
      // No author callback runs between native serialization and this move.
      const taken = take(ports,envelope.ports);
      // The clone preserves aliases between data and the transfer list,
      // including references inside cyclic objects, Map keys and Set entries.
      // Adopt each native port when it reaches its receiver. Work around
      // native same-identity transfers without reading any sender expandos.
      const replacements=new Map();
      const moved=[];
      for(const [i,canvas] of canvases.entries()){
        const slot=envelope.canvases[i];
        const next=canvasTransfers.get(canvas).move(canvas);
        moved.push(next);
        replacements.set(slot,next);
        hostQueueMicrotask(()=>{
          nativePortClose.call(canvas);
          if(slot!==canvas)nativePortClose.call(slot);
        });
      }
      for(let i=0;i<taken.length;i++)if(envelope.ports[i]!==taken[i].native)replacements.set(envelope.ports[i],taken[i].native);
      if(replacements.size)replaceClonedTransfers(envelope,replacements);
      return {data:envelope.packet.data,metadata:envelope.packet.metadata,ports:taken,canvases:moved};
    }
    return {...copy(message,list,external),ports};
  }

  /** Takes the ports of a transfer list out of this realm. */
  function take(transfer, clonedPorts = undefined) {
    const list = transfer == null ? [] : Array.from(transfer);
    const taken = [];
    for (const item of list) {
      const endpoint = endpoints.get(item);
      if (!endpoint||endpoint.closed) throw new DOMException("Only attached MessagePort objects can be transferred", "DataCloneError");
      if (taken.includes(endpoint)) throw new DOMException("A port is transferred twice", "DataCloneError");
      taken.push(endpoint);
    }
    // Private direct moves also transfer native slots. pack() has already
    // cloned the entire graph once and supplies its corresponding identities.
    clonedPorts ??= hostStructuredClone(list,{transfer:list});
    for (const [index,endpoint] of taken.entries()) {
      const previous=endpoint.native;
      endpoints.delete(endpoint.facade);
      // The realm holding it may be another frame's.
      endpoint.owner?.release(endpoint);
      endpoint.generation++;endpoint.scheduled=0;
      Object.assign(endpoint, { owner: null, facade: null, started: false });
      endpoint.native=clonedPorts[index]===previous?freshNativePort():clonedPorts[index];
      // A surrounding native serialization may still be using this identity
      // after a getter transfers it reentrantly. Release its native resources
      // at the checkpoint; the private port brand is detached immediately.
      hostQueueMicrotask(()=>nativePortClose.call(previous));
      nativePortUnref.call(endpoint.native);
    }
    return taken;
  }

  /** This realm's port object for an endpoint (it now holds that end). */
  function adopt(endpoint) {
    if (endpoint.facade && endpoint.owner === api) return endpoint.facade;
    const backing=Reflect.construct(eventTargets.EventTarget,[],MessagePort);
    // Renderer queues still own task scheduling and lifetime. Native port
    // slots supply structured-clone branding/transfer without traversing
    // author graphs or treating a platform object as an ordinary record.
    const port = endpoint.native;
    Object.setPrototypeOf(port, MessagePort.prototype);
    eventTargets.registerIndexedTarget(backing,port);
    messageObjects.add(port);
    portContexts.set(port,context);
    endpoints.set(port, endpoint);
    Object.assign(endpoint, { owner: api, facade: port });
    owned.add(endpoint);
    return port;
  }

  MessagePort.prototype = {
    constructor: MessagePort,
    postMessage(message, options = undefined) {
      const endpoint = endpointOf(this);
      if (!arguments.length) throw typeError('postMessage requires a message');
      const list=transferList(options,true);
      if(list.includes(this))throw new DOMException("Cannot transfer the sending port","DataCloneError");
      const packed = packList(message,list);
      if (!endpoint || endpoint.closed || !endpoint.peer) {discardPortTransfers(packed.ports);return;}
      endpoint.peer.enqueue(packed);
    },
    start() {
      start(this);
    },
    close() {
      const endpoint = endpointOf(this);
      if (!endpoint || endpoint.closed) return;
      endpoint.closed = true;
      endpoint.threadPort?.close();
      endpoint.generation++;endpoint.scheduled=0;
      const peer=endpoint.peer;endpoint.peer=null;
      if(peer?.peer===endpoint)peer.peer=null;
      // Closing cancels this endpoint's pending deliveries. Messages already
      // sent to its peer remain queued there, including before peer.start().
      for(const packet of endpoint.queue)discardPortTransfers(packet.ports);
      endpoint.queue.length=0;
    },
  };
  Object.setPrototypeOf(MessagePort.prototype,eventTargets.EventTarget.prototype);
  Object.setPrototypeOf(MessagePort,eventTargets.EventTarget);
  Object.defineProperty(MessagePort,'prototype',{writable:false});
  Object.defineProperties(MessagePort.prototype,{
    constructor:{value:MessagePort,writable:true,configurable:true,enumerable:false},
    [Symbol.toStringTag]:{value:'MessagePort',configurable:true},
  });
  for (const type of ["message", "messageerror"]) {
    eventTargets.defineHandler(MessagePort.prototype,type,endpointOf);
    context.handlers[type]=Object.getOwnPropertyDescriptor(MessagePort.prototype,`on${type}`);
    Object.defineProperty(MessagePort.prototype, `on${type}`, {
      configurable: true,
      enumerable: true,
      get() {
        endpointOf(this);
        return portContexts.get(this).handlers[type].get.call(this);
      },
      set(value) {
        endpointOf(this);
        portContexts.get(this).handlers[type].set.call(this,value);
        // Both handler attributes enable the queue. Author overrides of
        // the public start() method cannot intercept this internal step.
        start(this);
      },
    });
  }

  function MessageChannel() {
    if (!new.target) throw typeError("Constructor MessageChannel requires 'new'");
    const native=new NativeMessageChannel();
    const left = new PortEndpoint(native.port1);
    const right = new PortEndpoint(native.port2);
    left.peer = right;
    right.peer = left;
    const prototype=new.target.prototype;
    const channel = uncloneableFacade(Object.create(prototype!==null&&(typeof prototype==='object'||typeof prototype==='function')?prototype:MessageChannel.prototype));
    messageObjects.add(channel);
    channelPorts.set(channel,[adopt(left),adopt(right)]);
    return channel;
  }
  MessageChannel.prototype = Object.create(Object.prototype,{
    constructor:{value:MessageChannel,writable:true,configurable:true},
    [Symbol.toStringTag]:{value:'MessageChannel',configurable:true},
  });
  Object.defineProperty(MessageChannel,'prototype',{writable:false});
  for(const [index,name] of ['port1','port2'].entries())Object.defineProperty(MessageChannel.prototype,name,{
    configurable:true,enumerable:true,get(){
      const ports=channelPorts.get(this);if(!ports)throw typeError('Illegal invocation');return ports[index];
    },
  });

  const api = {
    MessageChannel,
    MessagePort,
    pack,
    packMessage,
    encode,
    receive,
    setFileHydrator(hydrate){hydrateFile=hydrate},
    take,
    adopt,
    cloneForStorage(value) {
      return decode(clone(snapshot(value,true),DOMException));
    },
    // A session history entry can outlive the DOM realm which wrote it.
    // Keep a private storage snapshot and hydrate it in the reading realm.
    serializeForStorage(value) {
      return clone(snapshot(value,true),DOMException);
    },
    deserializeStorage(packet) {
      return decode(clone(packet,DOMException));
    },
    structuredClone(value,options=undefined) {
      const packet = packList(value, transferList(options, false));
      let data;
      try{data=decode(packet)}catch(error){discardPortTransfers(packet.ports);throw error}
      for(const endpoint of packet.ports)adopt(endpoint);
      return data;
    },
    initialize(global) {
      Object.setPrototypeOf(MessageChannel,global.Function.prototype);
      Object.setPrototypeOf(MessageChannel.prototype,global.Object.prototype);
      for(const prototype of [MessageChannel.prototype,MessagePort.prototype])
        for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(prototype)))
          for(const fn of [descriptor.get,descriptor.set,descriptor.value])
            if(typeof fn==='function'&&fn!==MessagePort)Object.setPrototypeOf(fn,global.Function.prototype);
    },
    release(endpoint) {
      owned.delete(endpoint);
    },
    /** A message for a port of this realm (see PortEndpoint). */
    deliverToPort(endpoint, packet, generation) {
      queueTask(() => {
        // Old tasks cannot consume a message moved to another port object,
        // even when it later returns to this same realm.
        if (endpoint.owner !== api || !endpoint.facade || endpoint.generation !== generation) return;
        endpoint.queue.shift();endpoint.scheduled--;
        const {data,ports,failed}=receive(packet);
        eventTargets.dispatchTaskEvent(endpoint.facade, makeEvent(data, ports.map(adopt),failed?'messageerror':'message'));
      });
    },
    dispose(discard = false) {
      for (const endpoint of owned) {
        endpoint.generation++;endpoint.scheduled=0;
        Object.assign(endpoint, { owner: null, facade: null });
      }
      if(discard)discardPortTransfers(owned);
      owned.clear();
    },
  };
  return api;
}

/** Preserve author getter exceptions, including null and undefined. */
export function clone(value, DOMException, transfer = []) {
  // Immutable primitives already have their deserialized value. Symbols
  // still fail serialization, and even unreferenced transfers must detach.
  if (!transfer.length) {
    if (value === null) return null;
    switch (typeof value) {
      case 'undefined': case 'boolean': case 'number': case 'string': case 'bigint':
        return value;
    }
  }
  try{return hostStructuredClone(value, transfer.length ? { transfer } : undefined)}
  catch(error){throw cloneException(error,DOMException)}
}

/**
 * @param {{
 *   realm: object, eventTargets: object, window: object, pageGlobal(): object, runTask(task: () => void): void,
 *   DOMException: Function,
 *   frames: { self: object, parent: object | null, top: object, childOf(node: object): object | null } | null,
 * }} options
 */
export function createMessaging({ realm, eventTargets, window, pageGlobal, runTask, DOMException, frames, isolated=false, navigate, parseURL, installPopup, pageHideEvent }) {
  let disposed = false;
  const proxies = new WeakMap();
  const typeError=message=>new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  const self = frames?.self ?? null;
  // Location and window.open use the outer script's settings, even when
  // their receiver belongs to a different (possibly about:blank) frame.
  function entryURL(value) {
    const parse=windowRecords.get(entryWindow()?.global())?.parseURL??parseURL;
    return parse?parse(value):new URL(value,self.url());
  }

  const queueTask = (task) => hostQueueTask(() => {
    if (!disposed) runTask(task);
  });
  const ports = createPorts({
    eventTargets, isolated,
    makeEvent: (data, adopted, type) => realm.messageEvent(type, { data: realm.exposeClonedData?.(data) ?? data, ports: adopted }),
    queueTask,
    DOMException,
    typeError,
  });

  // ---- windows
  /** Whether a frame shows a document of this document's origin. */
  const sameOrigin = (handle) => {
    const origin = self?.origin();
    return Boolean(origin && origin !== "null" && handle.origin() === origin);
  };

  /**
   * window.frames: the window itself, where frames[i] and frames[name] are
   * its child frames (by position, or by browsing context name).
   */
  function framesView(handle, target) {
    const child = (key) => {
      if (typeof key !== "string") return null;
      const children = handle.children();
      return /^(0|[1-9]\d*)$/.test(key) ? children[Number(key)] ?? null : children.find((frame) => frame.name() === key) ?? null;
    };
    // A child may not stand for a fixed property of the window (Proxy invariants).
    const fixed = (key) => Object.getOwnPropertyDescriptor(target, key)?.configurable === false;
    return registerWindow(new Proxy(target, {
      get(object, key) {
        const frame = fixed(key) ? null : child(key);
        return frame ? proxyFor(frame) : Reflect.get(object, key);
      },
      has(object, key) {
        return Boolean(child(key)) || Reflect.has(object, key);
      },
    }),target);
  }

  /** The page's view of a frame: its own window, its global when same-origin, or a proxy that posts to it. */
  function proxyFor(handle) {
    if (!handle) return null;
    if (handle === self) return pageGlobal();
    const child=handle.frameWindow??handle;
    if(child.parent?.()===self&&child.container?.()&&incumbentWindow()!==child)
      return childWindow(child,sameOrigin,restrictedWindow);
    if (sameOrigin(handle)) {
      const global = handle.global();
      if (global) {
        if(!handle.container?.()||incumbentWindow()===handle)return global;
        return childWindow(handle,sameOrigin,restrictedWindow);
      }
    }
    return restrictedWindow(handle);
  }

  function restrictedWindow(handle) {
    let proxy = proxies.get(handle);
    if (proxy) return proxy;
    const deny=()=>{throw new DOMException('Blocked access to a cross-origin Location','SecurityError')};
    const navigate=(value,replace)=>{
      let url;
      try{url=entryURL(String(value));}
      catch{throw new DOMException('Invalid navigation URL','SyntaxError')}
      if(!handle.navigate?.(url.href,replace))deny();
    };
    const popup=handle.observePopupLoad?.(type=>{
      if(!disposed&&!handle.closed()&&sameOrigin(handle))
        runTask(()=>eventTargets.dispatchTaskEvent(proxy,
          type==='pagehide' ? pageHideEvent() : realm.wrapEvent(new window.Event('load'))));
    });
    const check=()=>{if(!sameOrigin(handle))deny()};
    const location=restrictedLocation(deny,navigate,popup?()=>{check();return handle.url()}:null);
    proxy = {
      get location(){return location;},
      set location(value){navigate(value,false)},
      get document() {
        throw new DOMException("Blocked access to a cross-origin document", "SecurityError");
      },
      get frameElement() {
        check();
        return null;
      },
      get crossOriginIsolated() {
        throw new DOMException("Blocked access to a cross-origin Window", "SecurityError");
      },
      postMessage(message, targetOrigin = undefined, transfer = undefined) {
        post(handle, message, targetOrigin, transfer,arguments.length);
      },
      get opener() {
        return proxyFor(handle.opener?.());
      },
      close(){handle.close?.();},
      get origin(){
        if(!sameOrigin(handle))throw new DOMException("Blocked access to a cross-origin Window","SecurityError");
        return handle.origin();
      },
      get closed() {
        return handle.closed();
      },
      get parent() {
        return proxyFor(handle.parent()) ?? proxy;
      },
      get top() {
        return proxyFor(handle.top());
      },
      get length() {
        return handle.children().length;
      },
      focus() {},
      blur() {},
    };
    Object.defineProperty(proxy, "window", { get: () => proxy });
    Object.defineProperty(proxy, "self", { get: () => proxy });
    const frames = framesView(handle, proxy);
    Object.defineProperty(proxy, "frames", { get: () => frames });
    registerWindow(proxy);
    windowRecords.set(proxy,{handle});
    if(popup){
      eventTargets.registerIndexedTarget(new eventTargets.EventTarget(),proxy);
      eventTargets.defineHandler(proxy,'load',check);
      eventTargets.defineHandler(proxy,'pagehide',check);
      installPopup?.(proxy,handle,check);
      for(const key of ['addEventListener','removeEventListener','dispatchEvent']){
        const method=eventTargets.EventTarget.prototype[key];
        Object.defineProperty(proxy,key,{configurable:true,writable:true,value(...args){
          check();
          return Reflect.apply(method,this,args);
        }});
      }
    }
    proxies.set(handle, proxy);
    return proxy;
  }

  /** window.postMessage(message, targetOrigin | options, transfer) to the frame behind `handle`. */
  function post(handle, message, targetOrigin, transfer,arity) {
    if(!arity)throw typeError('postMessage requires a message');
    // With a third argument the USVString + sequence overload is selected,
    // even when the target origin is itself an object. The dictionary
    // overload converts targetOrigin before reading the transfer member.
    const dictionary=arity<3&&(targetOrigin==null||typeof targetOrigin==='object'||typeof targetOrigin==='function');
    const raw=dictionary?targetOrigin?.targetOrigin:targetOrigin;
    const target=dictionary&&raw===undefined?'/':encodingString(raw,(_,text)=>typeError(text)).toWellFormed();
    if(dictionary)transfer=targetOrigin?.transfer;
    const sender = incumbentWindow() ?? self;
    const origin = sender?.origin() ?? originOf(window.location?.href ?? "");
    // Capture at post time. A WindowProxy can point at a new document
    // when the message task eventually runs.
    const opaqueKey=origin==='null'&&!handle?.remote?opaqueOriginKey(sender?.global()):undefined;
    let wanted = null;
    if (target === "/") wanted = origin;
    else if (target !== "*") {
      wanted = originOf(target);
      if (wanted === "null") throw new DOMException(`Invalid target origin '${target}'`, "SyntaxError");
    }
    const external=handle?.remote || handle&&handle!==sender && (handle.origin()==='null'||origin==='null');
    const packet = ports.pack(message, transfer, external);
    // Delivered later, and only if the frame still shows a document of the
    // origin asked for (it may have navigated meanwhile).
    hostQueueTask(() => {
      // Only the controller knows which document currently owns a remote
      // window, including a response that redirected after this task began.
      if(!handle){
        if(wanted!==null&&wanted!==origin)return discardPortTransfers(packet.ports);
        return api.receive({...packet,origin,source:null});
      }
      if (handle.closed() || (!handle.remote&&wanted !== null && handle.origin() !== wanted))
        return discardPortTransfers(packet.ports);
      handle.post({ ...packet, origin, opaqueKey, source: sender, wanted });
    });
  }

  const api = {
    MessageChannel: ports.MessageChannel,
    MessagePort: ports.MessagePort,
    ports,
    postMessage(message, targetOrigin = undefined, transfer = undefined) {
      const target=windowRecords.get(windowTarget(this))?.handle??self;
      post(target,message,targetOrigin,transfer,arguments.length);
    },
    proxyFor,
    /** window.frames for this document's window. */
    framesOf(global){
      windowRecords.set(global,{handle:self,parseURL,navigate,frames});
      return self?framesView(self,global):global;
    },
    entryURL,
    open(receiver,request){
      const target=windowTarget(receiver)??pageGlobal();
      const record=windowRecords.get(target);
      if(!record||target!==pageGlobal()&&!sameOrigin(record.handle))throw new DOMException('Blocked access to window.open','SecurityError');
      if(request.name.toLowerCase()==='_self'){
        if(!request.empty)record.navigate?.(request.url);
        return request.noopener?null:target;
      }
      return proxyFor(record.frames?.open?.(request));
    },
    windowOrigin(value) {
      const target=windowTarget(value);
      const handle=windowRecords.get(target)?.handle;
      if(!handle||handle.closed())return;
      if(handle===self&&self.origin()==='null')return opaqueOriginKey(pageGlobal());
      if(sameOrigin(handle))return handle.origin();
    },
    contentWindow: (node) => proxyFor(frames?.childOf(node) ?? null),
    contentDocument(node) {
      const handle = frames?.childOf(node) ?? null;
      if(!handle||!sameOrigin(handle))return null;
      proxyFor(handle);
      return handle.document();
    },
    defaultView(){
      if(self&&incumbentWindow()!==self&&self.global()===pageGlobal())
        return childWindows.get(self)??pageGlobal();
      return pageGlobal();
    },
    get parent() {
      return proxyFor(frames?.parent ?? null);
    },
    get top() {
      return frames && frames.top !== self ? proxyFor(frames.top) : null;
    },

    /** Already in the posted-message task. Dispatch in the destination realm
     * before a later port task or navigation can overtake this message. */
    receive(packet) {
      if (disposed) return discardPortTransfers(packet.ports);
      const {origin,source}=packet;
      const {data,ports:endpoints,failed}=ports.receive(packet);
      runTask(() => {
        const event = realm.messageEvent(failed?"messageerror":"message", {
          data: realm.exposeClonedData?.(data) ?? data, origin, source: source ? proxyFor(source) : null, ports: endpoints.map(ports.adopt),
        });
        rememberMessageOrigin(event,origin,packet.opaqueKey);
        eventTargets.dispatchTaskEvent(pageGlobal(),event);
      });
    },

    dispose() {
      disposed = true;
      ports.dispose(true);
    },
  };
  return api;
}

import {types as nativeTypes} from 'node:util';
import {Buffer} from 'node:buffer';
import {createNativeBlob,isNativeBlob,nativeBlobSize,readBlobResource} from './blob.js';
import {createSocketStreams} from './web-socket-stream.js';
import {engineGlobal} from './engine-globals.js';
import {encodingString} from './encoding-string.js';

const hostSetTimeout=globalThis.setTimeout;

// Windows and workers use the controller's network, but the constructor,
// events, binary data and socket lifetime belong to the invoking realm.
export function createWebSockets({realm,eventTargets,Event,DOMException,runTask,baseUrl,blobs,transport,opaque=false,allowConnect=null}) {
  let disposed=false;
  const openSockets=new Set();
  // WebIDL: the event handler attributes, the readonly state and the methods live on
  // WebSocket.prototype, and each socket's own state in an internal slot. A page that patches the
  // prototype (wrapping onmessage or addEventListener, as terminal front ends do) then sees one
  // handler called once per message, as in a browser; event dispatch reads the stored handler,
  // never the page-visible property.
  const socketSlots = new WeakMap();
  // Errors a page can test with its own TypeError (instanceof), as WebIDL throws them.
  const pageTypeError = (message) => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  const slotOf = (socket) => {
    const slot = socketSlots.get(socket);
    if (!slot) throw pageTypeError("Illegal invocation");
    return slot;
  };
  const string=value=>encodingString(value,(_name,message)=>pageTypeError(message));
  // WebIDL resolves the string/sequence/dictionary union before parsing
  // the endpoint. Read an iterable's @@iterator only once.
  function socketOptions(value){
    const object=v=>v!==null&&(typeof v==='function'||typeof v==='object');
    if(!object(value)&&value!=null)return [string(value)];
    let method=value?.[Symbol.iterator];
    if(method==null){
      value=value?.protocols;
      if(value===undefined)return [];
      if(!object(value))throw pageTypeError('Expected a protocol sequence');
      method=value[Symbol.iterator];
    }
    if(typeof method!=='function')throw pageTypeError('Expected an iterable protocol sequence');
    const items=[];
    for(const item of {[Symbol.iterator]:()=>Reflect.apply(method,value,[])})items.push(string(item));
    return items;
  }
  function endpoint(url,list){
    let target;
    try {
      target = new URL(String(url), baseUrl());
    } catch {
      throw new DOMException(`Failed to construct 'WebSocket': The URL '${url}' is invalid.`, "SyntaxError");
    }
    if (target.protocol === "http:") target.protocol = "ws:";
    else if (target.protocol === "https:") target.protocol = "wss:";
    if (!["ws:", "wss:"].includes(target.protocol) || target.href.includes('#')) {
      throw new DOMException(`Failed to construct 'WebSocket': The URL '${target.href}' is invalid.`, "SyntaxError");
    }
    if (new Set(list).size !== list.length || list.some((name) => !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name))) {
      throw new DOMException("Failed to construct 'WebSocket': The subprotocol is invalid.", "SyntaxError");
    }
    return {target,list};
  }
  function connect(target,list,onEvent,active,stream=false){
    if (!transport || allowConnect && !allowConnect(target)) {
      // No network: fail like an unreachable server.
      hostSetTimeout(()=>{
        if(!disposed){onEvent({event:"error"});onEvent({event:"close",code:1006});}
      },0);
      return {id:null};
    }
    const id=transport.open(target.href,list,message=>{
      if(!disposed)onEvent(message);
    },opaque,false,stream);
    const close=()=>{if(active())transport.close(id,1001,"");};
    openSockets.add(close);
    return {id,release:()=>openSockets.delete(close)};
  }
  function WebSocket(url, protocols = []) {
    if (!new.target) throw pageTypeError("Failed to construct 'WebSocket': Please use the 'new' operator, this DOM object constructor cannot be called as a function.");
    if (!arguments.length) throw pageTypeError("Failed to construct 'WebSocket': 1 argument required, but only 0 present.");
    const {target,list}=endpoint(string(url),socketOptions(protocols));
    // An EventTarget like XMLHttpRequest: listeners, on* handlers and dispatch are the page's own.
    const socket = Reflect.construct(eventTargets.EventTarget, [], new.target);
    const slot = {
      url: target.href, readyState: 0, protocol: "", extensions: "", bufferedAmount: 0, binaryType: "blob",
      id: null, sending: Promise.resolve(),
      // open and error are Events, message a MessageEvent, close a CloseEvent, each trusted.
      fire(type, fields = {}) {
        runTask(() => {
          const event = type === "message" ? realm.messageEvent("message", { data: fields.data, origin: fields.origin })
            : type === "close" ? realm.closeEvent("close", fields)
              : new Event(type);
          eventTargets.dispatchTrusted(socket, event);
        });
      },
    };
    socketSlots.set(socket, slot);
    function onEvent(message) {
      if (disposed) return;
      if (message.event === "open" && slot.readyState === 0) {
        slot.readyState = 1;
        slot.protocol = String(message.protocol ?? "");
        slot.extensions = String(message.extensions ?? "");
        slot.fire("open");
      } else if (message.event === "message" && slot.readyState === 1) {
        const { data } = message;
        const value = typeof data === "string" ? data
          : slot.binaryType === "arraybuffer" ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
            : blobs.expose(createNativeBlob([data]));
        slot.fire("message", { data: value, origin: target.origin });
      } else if (message.event === "drain") {
        slot.bufferedAmount = Math.max(0, slot.bufferedAmount - message.bytes);
      } else if (message.event === "error") {
        slot.readyState = 3;
        slot.fire("error");
      } else if (message.event === "close") {
        slot.readyState = 3;
        slot.release?.();
        slot.fire("close", { code: Number(message.code) || 1006, reason: String(message.reason ?? ""), wasClean: Boolean(message.wasClean) });
      }
    }
    Object.assign(slot,connect(target,list,onEvent,()=>slot.readyState<2));
    return socket;
  }
  WebSocket.prototype = Object.create(eventTargets.EventTarget.prototype,
    { constructor: { value: WebSocket, writable: true, configurable: true } });
  for (const type of ["open", "message", "error", "close"]) eventTargets.defineHandler(WebSocket.prototype, type);
  for (const name of ["url", "readyState", "protocol", "extensions", "bufferedAmount"])
    Object.defineProperty(WebSocket.prototype, name, { configurable: true, enumerable: true, get() { return slotOf(this)[name]; } });
  Object.defineProperty(WebSocket.prototype, "binaryType", { configurable: true, enumerable: true,
    get() { return slotOf(this).binaryType; },
    set(value) { if (value === "blob" || value === "arraybuffer") slotOf(this).binaryType = value; } });
  for (const [name, value] of Object.entries({
    send(data) {
      const slot = slotOf(this);
      if (!arguments.length) throw pageTypeError("Failed to execute 'send' on 'WebSocket': 1 argument required, but only 0 present.");
      if (slot.readyState === 0) throw new DOMException("Still in CONNECTING state.", "InvalidStateError");
      // Count application bytes synchronously, including sends after close.
      // Only bytes handed to the transport can subsequently drain.
      const binary = nativeTypes.isArrayBuffer(data) || ArrayBuffer.isView(data);
      const blob = !binary && isNativeBlob(data);
      const payload = blob || binary ? data : String(data).toWellFormed();
      const size = blob ? nativeBlobSize(data) : binary ? data.byteLength : Buffer.byteLength(payload);
      if (slot.readyState !== 1) {
        slot.bufferedAmount += size;
        return;
      }
      const id = slot.id;
      if (blob) {
        slot.sending = slot.sending.then(async () => transport.send(id, (await readBlobResource(data)).body));
      } else {
        const copy = !binary ? payload : nativeTypes.isArrayBuffer(data) ? new Uint8Array(data).slice()
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
        slot.sending = slot.sending.then(() => transport.send(id, copy));
      }
      slot.bufferedAmount += size;
    },
    close(code = undefined, reason = "") {
      const slot = slotOf(this);
      if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999)) {
        throw new DOMException(`The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`, "InvalidAccessError");
      }
      if (new (engineGlobal("TextEncoder"))().encode(String(reason)).byteLength > 123) {
        throw new DOMException("The close reason must not be greater than 123 UTF-8 bytes.", "SyntaxError");
      }
      if (slot.readyState >= 2) return;
      slot.readyState = 2;
      if (transport) slot.sending.then(() => transport.close(slot.id, code, String(reason)));
    },
  })) Object.defineProperty(WebSocket.prototype, name, { configurable: true, enumerable: true, writable: true, value });
  // WebIDL interface objects: constants on both, the interface inherits EventTarget, and its
  // prototype property is fixed.
  for (const [name, value] of Object.entries({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }))
    Object.defineProperty(WebSocket, name, { value, enumerable: true });
  Object.setPrototypeOf(WebSocket, eventTargets.EventTarget);
  Object.defineProperty(WebSocket, "prototype", { writable: false, enumerable: false, configurable: false });
  for (const [name, value] of Object.entries({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }))
    Object.defineProperty(WebSocket.prototype, name, { value, enumerable: true });

  return {
    WebSocket,
    ...createSocketStreams({realm,DOMException,endpoint,connect,transport,typeError:pageTypeError,runTask}),
    dispose(){
      disposed=true;
      for(const close of openSockets)close();
      openSockets.clear();
    },
  };
}

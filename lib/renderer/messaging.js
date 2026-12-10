/**
 * Cross-document messaging for one document's realm (HTML §9.3, §9.4):
 * window.postMessage between the frames of a page, the WindowProxy-like
 * objects that stand for other frames, and MessageChannel / MessagePort.
 *
 * Frames are reached through window handles (see page-renderer.js): host
 * objects with the frame's origin, its parent and a way to deliver a message
 * into its current realm. Every frame of a page lives in this renderer
 * process, so message ports are host objects too, and a transferred port
 * keeps its queue while it moves to another realm.
 *
 * A same-origin frame's window is its document's own global object (and its
 * document is reachable), as in browsers; any other frame is seen through
 * a proxy that only posts messages.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { registerWindow } from './window-brand.js';
import { uncloneableFacade } from './uncloneable.js';

// Captured before lockdown: messages are cloned by the host.
const hostStructuredClone = globalThis.structuredClone;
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
  peer = null;
  owner = null;
  facade = null;
  queue = [];
  scheduled = 0;
  generation = 0;
  started = false;
  closed = false;

  enqueue(message) {
    if (this.closed) {discardPortTransfers(message.ports);return;}
    this.queue.push(message);
    this.flush();
  }

  flush() {
    // Pending messages belong to the endpoint, including after transfer.
    // Scheduling a task must not remove its message from this queue.
    while (this.owner && this.started && !this.closed && this.scheduled < this.queue.length) {
      this.owner.deliverToPort(this, this.queue[this.scheduled++], this.generation);
    }
  }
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
    seen.add(endpoint);endpoint.closed=true;endpoint.placeholder=null;
    endpoint.generation++;endpoint.scheduled=0;
    const peer=endpoint.peer;endpoint.peer=null;
    if(peer?.peer===endpoint)peer.peer=null;
    for(const packet of endpoint.queue)for(const child of packet.ports)pending.push(child);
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
export function isMessageObject(value) { return messageObjects.has(value); }

// The window handle of the realm running page code. A
// same-origin frame calls another frame's postMessage directly; the message
// is still from the caller (HTML's incumbent settings object). Keep it across
// promise continuations too: a synchronous stack loses the sender after await.
// This host-only context is never exposed to page scripts.
const incumbent = new AsyncLocalStorage();

/** Runs `task` as code of the realm whose window is `handle`. */
export function asIncumbent(handle, task) {
  if (!handle) return task();
  return incumbent.run(handle, task);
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
export function createPorts({ eventTargets, makeEvent, queueTask, DOMException, typeError = message => new TypeError(message) }) {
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

  /**
   * A message and its transfer list as they leave this realm: the data
   * cloned (other transferables, such as ArrayBuffers, move with it) and the
   * ports taken out. Nothing is taken when cloning fails.
   */
  function pack(message, transfer) {
    const list = transfer == null ? [] : Array.from(transfer);
    // Convert even an empty-looking author iterable before taking this path.
    if (!list.length) return { data: clone(message, DOMException, list), ports: list };
    const ports = list.filter((item) => endpoints.has(item));
    const others = list.filter((item) => !endpoints.has(item));
    if (new Set(list).size !== list.length) throw new DOMException("An object is transferred twice", "DataCloneError");
    if (ports.length) {
      // Native transfer finalization must wait until every author getter has
      // finished. A getter can transfer a listed port reentrantly; the private
      // envelope's last getter validates ownership before buffers detach.
      const envelope = clone({
        data: message, ports,
        get validateTransfers() {
          for (const port of ports) if (!endpoints.has(port))
            throw new DOMException("MessagePort was transferred while cloning", "DataCloneError");
          return null;
        },
      }, DOMException, others);
      // No author callback runs between the final validation and this private
      // move. Successful buffers still use native transfer, including bytes
      // modified by a later message getter, view aliases and resizable buffers.
      const taken = take(ports);
      // The clone preserves aliases between data and the transfer list,
      // including references inside cyclic objects, Map keys and Set entries.
      // Adopt each cloned placeholder in place when it reaches its receiver.
      for (let i = 0; i < taken.length; i++) taken[i].placeholder = envelope.ports[i];
      return { data: envelope.data, ports: taken };
    }
    const data = clone(message, DOMException, others);
    return { data, ports: take(ports) };
  }

  /** Takes the ports of a transfer list out of this realm. */
  function take(transfer) {
    const list = transfer == null ? [] : Array.from(transfer);
    const taken = [];
    for (const item of list) {
      const endpoint = endpoints.get(item);
      if (!endpoint) throw new DOMException("Only MessagePort objects can be transferred", "DataCloneError");
      if (taken.includes(endpoint)) throw new DOMException("A port is transferred twice", "DataCloneError");
      taken.push(endpoint);
    }
    for (const endpoint of taken) {
      endpoints.delete(endpoint.facade);
      // The realm holding it may be another frame's.
      endpoint.owner?.release(endpoint);
      endpoint.generation++;endpoint.scheduled=0;
      Object.assign(endpoint, { owner: null, facade: null, started: false });
    }
    return taken;
  }

  /** This realm's port object for an endpoint (it now holds that end). */
  function adopt(endpoint) {
    if (endpoint.facade && endpoint.owner === api) return endpoint.facade;
    const backing=Reflect.construct(eventTargets.EventTarget,[],MessagePort);
    // Ports have transfer steps, unlike their EventTarget backing. Keep the
    // transferable facade separate from that uncloneable backing identity.
    const port = endpoint.placeholder ?? Object.create(MessagePort.prototype);
    if (endpoint.placeholder) {
      endpoint.placeholder = null;
      for (const key of Object.keys(port)) delete port[key];
      Object.setPrototypeOf(port, MessagePort.prototype);
    }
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
      const transfer = Array.isArray(options) ? options : options?.transfer;
      const packed = pack(message, transfer);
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
    const left = new PortEndpoint();
    const right = new PortEndpoint();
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
    take,
    adopt,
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
        const {data,ports}=packet;
        eventTargets.dispatchTaskEvent(endpoint.facade, makeEvent(data, ports.map(adopt)));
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

/** A host structured clone of a page value (moving `transfer`); failures are the page's DataCloneError. */
export function clone(value, DOMException, transfer = []) {
  try {
    return hostStructuredClone(value, transfer.length ? { transfer } : undefined);
  } catch (error) {
    throw new DOMException(String(error?.message ?? error), "DataCloneError");
  }
}

/**
 * @param {{
 *   realm: object, eventTargets: object, window: object, pageGlobal(): object, runTask(task: () => void): void,
 *   DOMException: Function,
 *   frames: { self: object, parent: object | null, top: object, childOf(node: object): object | null } | null,
 * }} options
 */
export function createMessaging({ realm, eventTargets, window, pageGlobal, runTask, DOMException, frames }) {
  let disposed = false;
  const proxies = new WeakMap();
  const self = frames?.self ?? null;

  const queueTask = (task) => hostQueueTask(() => {
    if (!disposed) runTask(task);
  });
  const ports = createPorts({
    eventTargets,
    makeEvent: (data, adopted) => realm.messageEvent("message", { data: realm.exposeClonedData?.(data) ?? data, ports: adopted }),
    queueTask,
    DOMException,
    typeError:message=>new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message),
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
    if (sameOrigin(handle)) {
      const global = handle.global();
      if (global) return global;
    }
    let proxy = proxies.get(handle);
    if (proxy) return proxy;
    proxy = {
      get document() {
        throw new DOMException("Blocked access to a cross-origin document", "SecurityError");
      },
      get crossOriginIsolated() {
        throw new DOMException("Blocked access to a cross-origin Window", "SecurityError");
      },
      postMessage(message, targetOrigin = undefined, transfer = undefined) {
        post(handle, message, targetOrigin, transfer);
      },
      get opener() {
        return null;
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
    proxies.set(handle, proxy);
    return proxy;
  }

  /** window.postMessage(message, targetOrigin | options, transfer) to the frame behind `handle`. */
  function post(handle, message, targetOrigin, transfer) {
    let target = targetOrigin;
    if (targetOrigin !== null && typeof targetOrigin === "object") {
      target = targetOrigin.targetOrigin;
      transfer = targetOrigin.transfer;
    }
    target = target === undefined ? "/" : String(target);
    const sender = incumbent.getStore() ?? self;
    const origin = sender?.origin() ?? originOf(window.location?.href ?? "");
    let wanted = null;
    if (target === "/") wanted = origin;
    else if (target !== "*") {
      wanted = originOf(target);
      if (wanted === "null") throw new DOMException(`Invalid target origin '${target}'`, "SyntaxError");
    }
    const { data, ports: taken } = ports.pack(message, transfer);
    // Delivered later, and only if the frame still shows a document of the
    // origin asked for (it may have navigated meanwhile).
    hostQueueTask(() => {
      if (handle.closed() || (wanted !== null && handle.origin() !== wanted)) return;
      handle.post({ data, origin, source: sender, ports: taken });
    });
  }

  const api = {
    MessageChannel: ports.MessageChannel,
    MessagePort: ports.MessagePort,
    ports,
    postMessage(message, targetOrigin = undefined, transfer = undefined) {
      if (self) post(self, message, targetOrigin, transfer);
      else {
        // A document without frames (no renderer handle): its own window only.
        const { data, ports: taken } = ports.pack(message, transfer);
        api.receive({ data, origin: originOf(window.location?.href ?? ""), source: null, ports: taken });
      }
    },
    proxyFor,
    /** window.frames for this document's window. */
    framesOf: (global) => self ? framesView(self, global) : global,
    contentWindow: (node) => proxyFor(frames?.childOf(node) ?? null),
    contentDocument(node) {
      const handle = frames?.childOf(node) ?? null;
      return handle && sameOrigin(handle) ? handle.document() : null;
    },
    get parent() {
      return proxyFor(frames?.parent ?? null);
    },
    get top() {
      return frames && frames.top !== self ? proxyFor(frames.top) : null;
    },

    /** A message posted to this document's window. */
    receive({ data, origin, source, ports: endpoints }) {
      queueTask(() => {
        const event = realm.messageEvent("message", {
          data: realm.exposeClonedData?.(data) ?? data, origin, source: source ? proxyFor(source) : null, ports: endpoints.map(ports.adopt),
        });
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

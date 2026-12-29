import {AsyncLocalStorage} from 'node:async_hooks';
import {isEventTrusted} from '../happy-dom/event-state.js';
import {uncloneableFacade} from './uncloneable.js';

const softType = 'soft-navigation', interactionType = 'interaction-contentful-paint';

// Soft Navigations §3–5. A trusted interaction supplies the context for
// same-document URL changes and rendered DOM mutations. A URL change by
// itself cannot start a navigation, and an attributed paint can precede it.
export function createSoftNavigationTiming({PerformanceEntry, entryData, global, document, paint,
  queueEntry, record, notify, countDrop, observe, advance, topLevel}) {
  function state(self, type) {
    const item = entryData.get(self);
    if (item?.entryType !== type) throw new (global().TypeError)('Illegal invocation');
    return item;
  }
  const baseJSON = PerformanceEntry.prototype.toJSON;
  function expose(C, type, attributes) {
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    for (const key of attributes) {
      const getter = {get [key]() { return state(this,type)[key]; }};
      Object.defineProperty(C.prototype,key,Object.getOwnPropertyDescriptor(getter,key));
    }
    const method = {toJSON() {
      const data = state(this,type), result = Reflect.apply(baseJSON,this,[]);
      for (const key of attributes)
        Object.defineProperty(result,key,{value:data[key],enumerable:true,configurable:true,writable:true});
      return result;
    }};
    Object.defineProperty(C.prototype,'toJSON',Object.getOwnPropertyDescriptor(method,'toJSON'));
  }
  class InteractionContentfulPaint extends PerformanceEntry {}
  class PerformanceSoftNavigation extends PerformanceEntry {
    getLargestInteractionContentfulPaint() { return state(this,softType).context.largest; }
  }
  const shared = ['interactionId','paintTime','presentationTime'];
  expose(InteractionContentfulPaint, interactionType, [...shared, 'largestContentfulPaint']);
  expose(PerformanceSoftNavigation, softType, [...shared, 'navigationType']);
  Object.defineProperty(PerformanceSoftNavigation.prototype,'getLargestInteractionContentfulPaint',{enumerable:true});

  const active = new AsyncLocalStorage(), events = new WeakMap(), modified = new WeakMap();
  const painting = new Set(), pendingPresses = new Map();
  let current = null, observer = null, candidate = null, buffered = 0, generation = 0;
  let lastModification;

  function setModified(node, context) {
    if (lastModification?.context !== context)
      lastModification = {context,generation:++generation};
    modified.set(node, lastModification);
  }
  function mark(records) {
    const context = active.getStore();
    if (!context || context.stopped) return;
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) setModified(node, context);
      } else setModified(record.target, context);
    }
  }
  function mutations() {
    if (observer) mark(observer.takeRecords());
  }
  function input(event, entry) {
    if (!topLevel) return;
    const {pointerId,type} = event;
    if (type === 'pointercancel' || type === 'pointerup' || type === 'contextmenu') {
      const previous = pendingPresses.get(pointerId);
      if (previous) {
        pendingPresses.delete(pointerId);
        if (!entry.interactionId) {
          previous.stopped = true;
          previous.pending = null;
          return;
        }
        previous.id = entry.interactionId;
        for (const record of previous.pending) painted(previous,...record);
        previous.pending = null;
        current = previous;
      }
    }
    const provisional = type === 'pointerdown' && entry.interactionId === null;
    if (!provisional && !entry.interactionId) return;
    if (provisional || current?.id !== entry.interactionId) {
      current = {id:entry.interactionId,start:entry.startTime,largest:null,best:0,seenText:new WeakSet()};
      if (provisional) {
        current.pending = [];
        pendingPresses.set(pointerId, current);
      }
    }
    // Only contexts that have actually painted are cut off by a new
    // interaction. Earlier asynchronous updates can still arrive first.
    stop(current);
    events.set(event,current);
    if (!observer) {
      observer = observe(mark);
      observer.observe(document,{childList:true,characterData:true,subtree:true,attributes:true,
        attributeFilter:['class','style','hidden','src','srcset','poster','href','value']});
    }
  }
  function edited(entry, target) {
    // Editing a text control updates its internal editor without emitting
    // a DOM mutation on the author-visible host.
    if (entry.name === 'input' && current && entry.interactionId === current.id && !current.stopped &&
        (target?.localName === 'textarea' || target?.localName === 'input')) setModified(target,current);
  }
  function listener(event, call) {
    const context = events.get(event);
    if (!context || !isEventTrusted(event) || context === active.getStore()) return call();
    return active.run(context,call);
  }
  // The renderer multiplexes timers and frame callbacks onto shared host
  // wakes. Restore each registration's context independently at delivery.
  function capture(call) {
    const context = active.getStore();
    return (...args) => active.run(context, call, ...args);
  }
  function owner(node, textContainer) {
    if (!lastModification) return null;
    // Inherit the latest modification, even when it comes from a more
    // distant ancestor, without traversing non-painting DOM subtrees.
    let latest;
    for (let n = node ?? textContainer; n && n !== document; n = n.parentNode) {
      const state = modified.get(n);
      if (state && state.generation > (latest?.generation ?? 0)) latest = state;
    }
    const context = latest?.context;
    return context && !context.stopped && !context.seenText.has(textContainer) ? latest : null;
  }
  function make(C, fields) {
    const entry = uncloneableFacade(Object.create(C.prototype));
    entryData.set(entry,fields);
    return entry;
  }
  function fields(context, times) {
    return {startTime:context.start, duration:Math.max(0,times.startTime-context.start),
      interactionId:context.id, paintTime:times.paintTime, presentationTime:times.presentationTime};
  }
  function publish(entry) {
    if (buffered < 50) {
      buffered++;
      record(entry);
    } else {
      countDrop(softType);
      notify(entry);
    }
  }
  function commit(context) {
    if (context.committed || context !== candidate || !context.firstPaint) return;
    context.committed = true;
    advance();
    const entry = make(PerformanceSoftNavigation,{...fields(context,context.firstPaint),entryType:softType,
      name:context.url,navigationType:context.type,context});
    paint.publish(entry, publish, context.firstPaint.startTime);
  }
  function navigate(previous, url, type) {
    if (previous === url) return;
    const context = active.getStore();
    if (!context || context.committed) return;
    if (!context.url) {
      context.url = url;
      context.type = type;
    }
    candidate = context;
    commit(context);
  }
  function painted(context, size, data, LargestContentfulPaint) {
    if (context.stopped || size <= context.best) return;
    // Event Timing does not assign a pointer press an interaction ID
    // until release, as a pan may cancel the provisional interaction.
    if (context.id === null) {
      context.pending.push([size,data,LargestContentfulPaint]);
      return;
    }
    context.best = size;
    painting.add(context);
    const {paintTime,presentationTime,startTime} = data;
    context.firstPaint ??= {paintTime,presentationTime,startTime};
    commit(context);
    const largestContentfulPaint = make(LargestContentfulPaint, {...data,entryType:'largest-contentful-paint',
      name:'',duration:0,size});
    const entry = make(InteractionContentfulPaint, {...fields(context,data),entryType:interactionType,
      name:'',largestContentfulPaint});
    context.largest = entry;
    paint.publish(entry,item=>queueEntry(item,150),startTime);
  }
  function stop(except) {
    for (const context of painting) {
      if (context === except) continue;
      context.stopped = true;
      painting.delete(context);
    }
  }
  function dispose() {
    stop();
    observer?.disconnect();
    pendingPresses.clear();
    observer = current = candidate = lastModification = null;
  }
  return {interfaces:{PerformanceSoftNavigation,InteractionContentfulPaint}, input, edited, listener, capture,
    mutations, owner, navigate, painted, stop, dispose};
}

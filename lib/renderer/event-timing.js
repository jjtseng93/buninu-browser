import {cssEscape} from '../style/css-escape.js';
import {uncloneableFacade} from './uncloneable.js';

// Event Timing §2.2. Continuously dispatched events such as pointermove
// are deliberately excluded. The map's order is observable.
const eventTypes = [
  'auxclick', 'click', 'contextmenu', 'dblclick', 'mousedown', 'mouseenter', 'mouseleave',
  'mouseout', 'mouseover', 'mouseup', 'pointerover', 'pointerenter', 'pointerdown', 'pointerup',
  'pointercancel', 'pointerout', 'pointerleave', 'gotpointercapture', 'lostpointercapture',
  'touchstart', 'touchend', 'touchcancel', 'keydown', 'keypress', 'keyup', 'beforeinput', 'input',
  'compositionstart', 'compositionupdate', 'compositionend', 'dragstart', 'dragend', 'dragenter',
  'dragleave', 'dragover', 'drop',
];
const maps = new WeakMap(), iterators = new WeakMap();
export const eventThreshold = 104;

function createEventCounts(global) {
  function invalid(message) { throw new (global().TypeError)(message); }
  function data(self) {
    const map = maps.get(self);
    if (!map) invalid('Illegal invocation');
    return map;
  }
  function key(value, count) {
    if (!count) invalid('Expected an event name');
    if (typeof value === 'symbol') invalid('Cannot convert a Symbol to a string');
    return String(value);
  }
  const prototype = {
    next() {
      const iterator = iterators.get(this);
      if (!iterator) invalid('Illegal invocation');
      const {map, kind} = iterator;
      // Look up the value at next() time. An iterator can survive several
      // input dispatches before it reaches a specific key.
      const name = eventTypes[iterator.index++];
      const done = name === undefined;
      const value = done ? undefined : kind === 'keys' ? name : kind === 'values' ? map.get(name)
        : Object.setPrototypeOf([name, map.get(name)], global().ArrayPrototype);
      return Object.setPrototypeOf({value, done}, global().ObjectPrototype);
    },
  };
  Object.defineProperty(prototype, Symbol.toStringTag, {value:'EventCounts Iterator', configurable:true});
  function iterator(self, kind) {
    const map = data(self);
    const result = uncloneableFacade(Object.create(prototype));
    iterators.set(result, {map, index:0, kind});
    return result;
  }
  class EventCounts {
    constructor() { invalid('Illegal constructor'); }
    get size() { return data(this).size; }
    get(type) { return data(this).get(key(type, arguments.length)); }
    has(type) { return data(this).has(key(type, arguments.length)); }
    entries() { return iterator(this, 'entries'); }
    keys() { return iterator(this, 'keys'); }
    values() { return iterator(this, 'values'); }
    forEach(callback, thisArg = undefined) {
      const map = data(this);
      if (typeof callback !== 'function') invalid('The callback must be a function');
      for (const [name, value] of map) Reflect.apply(callback, thisArg, [value, name, this]);
    }
  }
  Object.defineProperty(EventCounts.prototype, Symbol.iterator,
    {value:EventCounts.prototype.entries, writable:true, configurable:true});
  const counts = uncloneableFacade(Object.create(EventCounts.prototype));
  const values = new Map(eventTypes.map(name => [name, 0]));
  maps.set(counts, values);
  function initialize(page) {
    const pageIterator = new page.Map().entries();
    Object.setPrototypeOf(prototype, Object.getPrototypeOf(Object.getPrototypeOf(pageIterator)));
    Object.setPrototypeOf(prototype.next, page.Function.prototype);
  }
  return {EventCounts, values, counts, initialize};
}

// Assign one ID to the events caused by a single input action. A pointer
// press is provisional until the user releases it or initiates a pan.
function interactions() {
  const presses = new Map(), pointers = new Map(), keys = new Map();
  let sequence = Math.floor(Math.random() * 9901) + 100, count = 0;
  const increment = 1 + Math.floor(Math.random() * 8);
  let inputKey = 0, activationKey = 0;
  function next() {
    count++;
    return sequence += increment;
  }
  function identify(event, entry, active) {
    const {type, pointerId, keyCode} = event;
    if (type === 'click' && active.some(other => other.name === 'click' && other.interactionId)) return 0;
    if (type === 'pointerdown' || type === 'pointerup' || type === 'pointercancel' ||
        type === 'contextmenu' || type === 'click') {
      if (!(pointerId >= 0)) {
        if (type !== 'click' && type !== 'contextmenu') return 0;
        return activationKey || next();
      }
      inputKey = activationKey = 0;
      const down = presses.get(pointerId);
      if (type === 'pointerdown') {
        if (down) down.interactionId = next();
        pointers.delete(pointerId);
        presses.set(pointerId, entry);
        return null;
      }
      if (down) {
        presses.delete(pointerId);
        down.interactionId = type === 'pointercancel' ? 0 : next();
        pointers.set(pointerId, down.interactionId);
      }
      const id = pointers.get(pointerId);
      if (type === 'pointercancel' || type === 'click') pointers.delete(pointerId);
      if (type === 'pointercancel') return 0;
      return id ?? (type === 'click' ? next() : 0);
    }
    if (type === 'keydown') {
      inputKey = next();
      keys.set(keyCode, inputKey);
      activationKey = ['Enter', ' ', 'ContextMenu'].includes(event.key) ? inputKey : 0;
      return inputKey;
    }
    if (type === 'keyup') {
      const id = keys.get(keyCode) ?? 0;
      keys.delete(keyCode);
      if (inputKey === id) inputKey = 0;
      if (event.key === ' ') activationKey = id;
      return id;
    }
    if (type === 'keypress') return keys.get(keyCode) ?? inputKey;
    if (type === 'input' && 'inputType' in event) {
      const id = active.findLast(other => other.interactionId)?.interactionId || inputKey || next();
      if (inputKey === id) inputKey = 0;
      return id;
    }
    return 0;
  }
  return {
    identify, count:() => count,
    rendered() { activationKey = 0; },
    reset() {
      inputKey = activationKey = 0;
      for (const entry of presses.values()) entry.interactionId = next();
      presses.clear();
      pointers.clear();
      keys.clear();
    },
  };
}

function selector(target) {
  if (target?.nodeType !== 1) return '';
  const id = target.getAttributeNS(null, 'id');
  return cssEscape(target.tagName) + (id ? '#' + cssEscape(id) : '');
}

export function createEventTiming({PerformanceEntry, entryData, document, clock, queueEntry,
  notify, record, global, wrap, active, requestFrame, softNavigation}) {
  const baseJSON = PerformanceEntry.prototype.toJSON;
  const {EventCounts, values, counts, initialize} = createEventCounts(global);
  const actions = interactions();
  const fields = ['processingStart', 'processingEnd', 'cancelable', 'targetSelector', 'interactionId'];
  function state(receiver) {
    const data = entryData.get(receiver);
    if (data?.entryType !== 'event' && data?.entryType !== 'first-input')
      throw new (global().TypeError)('Illegal invocation');
    return data;
  }
  class PerformanceEventTiming extends PerformanceEntry {
    get processingStart() { return state(this).processingStart; }
    get processingEnd() { return state(this).processingEnd; }
    get cancelable() { return state(this).cancelable; }
    get target() { return state(this).target(); }
    get targetSelector() { return state(this).targetSelector; }
    get interactionId() { return state(this).interactionId; }
    toJSON() {
      const data = state(this), result = Reflect.apply(baseJSON, this, []);
      for (const field of fields)
        Object.defineProperty(result, field, {value:data[field], enumerable:true, configurable:true, writable:true});
      return result;
    }
  }
  for (const C of [PerformanceEventTiming, EventCounts]) {
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    for (const name of Object.getOwnPropertyNames(C.prototype))
      if (name !== 'constructor') Object.defineProperty(C.prototype, name, {enumerable:true});
  }

  const pending = [], dispatching = [];
  let first = true, scheduled = false;
  function makeEntry(data, entryType) {
    const result = uncloneableFacade(Object.create(PerformanceEventTiming.prototype));
    entryData.set(result, {...data, entryType});
    return result;
  }
  function drain() {
    let ready = 0;
    for (const data of pending) {
      if (data.duration == null || data.interactionId == null) break;
      if (first && data.interactionId) {
        first = false;
        record(makeEntry(data, 'first-input'));
      }
      if (data.duration >= eventThreshold) queueEntry(makeEntry(data, 'event'), 150);
      else if (data.duration >= 16) notify(makeEntry(data, 'event'));
      ready++;
    }
    pending.splice(0, ready);
  }
  function frame(end = clock.now()) {
    if (!scheduled) return;
    scheduled = false;
    actions.rendered();
    for (const data of pending) {
      if (data.processingEnd == null) break;
      if (data.duration == null)
        data.duration = Math.round((Math.max(end, data.processingEnd) - data.startTime) / 8) * 8;
    }
    drain();
  }
  function begin(event) {
    if (!values.has(event.type) || !active()) return;
    const processingStart = clock.now();
    const startTime = Math.max(0, Math.min(processingStart, clock.relative(event.timeStamp)));
    const data = {name:event.type, startTime, processingStart, cancelable:event.cancelable};
    values.set(event.type, values.get(event.type) + 1);
    data.interactionId = actions.identify(event, data, dispatching);
    softNavigation?.input(event, data);
    dispatching.push(data);
    pending.push(data);
    return data;
  }
  function targetReference(target) {
    const ref = target && new WeakRef(target);
    return () => {
      const node = ref?.deref();
      return active() && node?.getRootNode() === document ? wrap(node) : null;
    };
  }
  function end(data, target) {
    data.processingEnd = clock.now();
    softNavigation?.edited(data,target);
    data.targetSelector = selector(target);
    data.target = targetReference(target);
    dispatching.pop();
    // A pointerup may resolve an earlier press whose rendering timestamp
    // is known already. Preserve dispatch order independently of batching.
    if (pending[0]?.duration != null) drain();
    if (!scheduled) {
      scheduled = true;
      requestFrame(frame);
    }
  }
  function hidden() {
    actions.reset();
    frame();
    drain();
  }
  return {
    interfaces:{EventCounts, PerformanceEventTiming}, counts, interactionCount:actions.count,
    begin, end, frame, hidden, initialize,
  };
}

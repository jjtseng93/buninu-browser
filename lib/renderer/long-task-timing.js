import {uncloneableFacade} from './uncloneable.js';

const timelines = new WeakMap();
const windowContainer = {containerType:'window', containerSrc:'', containerId:'', containerName:''};

function containerOf(handle) {
  const node = handle?.container();
  if (!node) return windowContainer;
  const containerType = node.localName;
  const attr = key => node.getAttributeNS(null, key) ?? '';
  return {
    containerType, containerId:attr('id'), containerName:attr('name'),
    containerSrc:attr(containerType === 'object' ? 'data' : 'src'),
  };
}

function ancestor(parent, child) {
  for (let node = child.parent(); node; node = node.parent()) if (node === parent) return true;
  return false;
}

// Only documents sharing this event loop can block one another. A remote
// renderer or an auxiliary browsing context has its own task queue.
function report(source, start, end) {
  let root = source;
  while (root.parent() && !root.parent().remote) root = root.parent();
  function visit(destination) {
    if (destination.remote || destination.closed() || destination.container()?.isConnected === false) return;
    const observer = timelines.get(destination);
    if (observer) {
      let handle = source, name = 'self';
      if (destination !== source) {
        const origin = destination.origin();
        const same = origin !== 'null' && origin === source.origin();
        if (ancestor(source, destination)) {
          name = same ? 'same-origin-ancestor' : 'cross-origin-ancestor';
          if (!same) handle = null;
        } else if (ancestor(destination, source)) {
          name = same ? 'same-origin-descendant' : 'cross-origin-descendant';
          // Only the owner of the outermost inaccessible document is
          // visible to the ancestor, even if further descendants are local.
          if (!same) for (let node = source; node !== destination; node = node.parent()) {
            if (origin === 'null' || node.origin() !== origin) handle = node;
          }
        } else {
          name = same ? 'same-origin' : 'cross-origin-unreachable';
          if (!same) handle = null;
        }
      }
      observer(start, end, name, containerOf(handle));
    }
    for (const child of destination.children()) visit(child);
  }
  visit(root);
}

// Long tasks are observer-only and have a history separate from the
// performance timeline. Each observing document uses its own time origin.
export function createLongTaskTiming(PerformanceEntry, data, clock, notify, global, countDrop, owner) {
  const buffer = [];
  const baseJSON = PerformanceEntry.prototype.toJSON;
  function state(value, type) {
    const entry = data.get(value);
    if (entry?.entryType !== type) throw new (global().TypeError)('Illegal invocation');
    return entry;
  }
  function json(value, fields) {
    const result = Reflect.apply(baseJSON, value, []);
    for (const [key, field] of Object.entries(fields))
      Object.defineProperty(result, key, {value:field, enumerable:true, writable:true, configurable:true});
    return result;
  }
  class TaskAttributionTiming extends PerformanceEntry {
    get [Symbol.toStringTag]() { return 'TaskAttributionTiming'; }
    get containerType() { return state(this, "taskattribution").container.containerType; }
    get containerSrc() { return state(this, "taskattribution").container.containerSrc; }
    get containerId() { return state(this, "taskattribution").container.containerId; }
    get containerName() { return state(this, "taskattribution").container.containerName; }
    toJSON() { return json(this, state(this, 'taskattribution').container); }
  }
  for (const key of Object.keys(windowContainer))
    Object.defineProperty(TaskAttributionTiming.prototype, key, {enumerable:true});
  class PerformanceLongTaskTiming extends PerformanceEntry {
    get [Symbol.toStringTag]() { return 'PerformanceLongTaskTiming'; }
    get attribution() { return state(this, 'longtask').attribution; }
    toJSON() { return json(this, {attribution:state(this, 'longtask').attribution}); }
  }
  for (const C of [TaskAttributionTiming, PerformanceLongTaskTiming])
    Object.defineProperty(C.prototype, 'toJSON', {enumerable:true});
  Object.defineProperty(PerformanceLongTaskTiming.prototype, 'attribution', {enumerable:true});

  function record(start, end) {
    if (end - start <= 50) return;
    if (owner) report(owner, start, end);
    else append(start, end, 'self', windowContainer);
  }
  function append(start, end, name, container) {
    const startTime = clock.relative(start);
    if (startTime < 0) return;
    const duration = Math.trunc(clock.relative(end) - startTime);
    const item = uncloneableFacade(Object.create(TaskAttributionTiming.prototype));
    data.set(item, {name:'unknown', entryType:'taskattribution', startTime:0, duration:0, container});
    const attribution = Object.freeze(Object.setPrototypeOf([item], global().ArrayPrototype));
    const entry = uncloneableFacade(Object.create(PerformanceLongTaskTiming.prototype));
    data.set(entry, {name, entryType:'longtask', startTime, duration, attribution});
    if (buffer.length < 200) buffer.push(entry);
    else countDrop?.('longtask');
    notify(entry);
  }
  if (owner) timelines.set(owner, append);
  function dispose() {
    if (owner && timelines.get(owner) === append) timelines.delete(owner);
  }
  return {PerformanceLongTaskTiming, TaskAttributionTiming, buffer, record, dispose};
}

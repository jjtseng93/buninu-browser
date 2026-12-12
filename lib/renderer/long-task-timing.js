import {uncloneableFacade} from './uncloneable.js';

// A document's own tasks have no embedding container. Long tasks are
// observer-only and have a separate history from the performance timeline.
export function createLongTaskTiming(PerformanceEntry, data, clock, notify, global, countDrop) {
  const buffer = [];
  const baseJSON = PerformanceEntry.prototype.toJSON;
  const container = {containerType:'window', containerSrc:'', containerId:'', containerName:''};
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
    get containerType() { state(this, "taskattribution"); return container.containerType; }
    get containerSrc() { state(this, "taskattribution"); return container.containerSrc; }
    get containerId() { state(this, "taskattribution"); return container.containerId; }
    get containerName() { state(this, "taskattribution"); return container.containerName; }
    toJSON() {
      state(this, 'taskattribution');
      return json(this, container);
    }
  }
  for (const key of Object.keys(container))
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
    const startTime = clock.relative(start);
    const duration = Math.trunc(clock.relative(end) - startTime);
    const item = uncloneableFacade(Object.create(TaskAttributionTiming.prototype));
    data.set(item, {name:'unknown', entryType:'taskattribution', startTime:0, duration:0});
    const attribution = Object.freeze(Object.setPrototypeOf([item], global().ArrayPrototype));
    const entry = uncloneableFacade(Object.create(PerformanceLongTaskTiming.prototype));
    data.set(entry, {name:'self', entryType:'longtask', startTime, duration, attribution});
    if (buffer.length < 200) buffer.push(entry);
    else countDrop?.('longtask');
    notify(entry);
  }
  return {PerformanceLongTaskTiming, TaskAttributionTiming, buffer, record};
}

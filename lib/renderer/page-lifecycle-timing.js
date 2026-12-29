import {uncloneableFacade} from './uncloneable.js';

// Visibility and real back/forward cache restorations belong to the public
// timeline. Keep their histories independent from the mark/measure limit.
export function createPageLifecycleTiming({PerformanceEntry, entryData, record, notify, countDrop, global, clock}) {
  const baseJSON = PerformanceEntry.prototype.toJSON;
  const restorationType = 'back-forward-cache-restoration';
  function restoration(entry) {
    const state = entryData.get(entry);
    if (state?.entryType !== restorationType) throw new (global().TypeError)('Illegal invocation');
    return state;
  }
  class VisibilityStateEntry extends PerformanceEntry {}
  class BackForwardCacheRestoration extends PerformanceEntry {
    get pageshowEventStart() { return restoration(this).pageshowEventStart; }
    get pageshowEventEnd() { return restoration(this).pageshowEventEnd; }
    toJSON() {
      const state = restoration(this);
      const result = Reflect.apply(baseJSON, this, []);
      for (const key of ['pageshowEventStart', 'pageshowEventEnd'])
        Object.defineProperty(result, key, {value:state[key], enumerable:true, configurable:true, writable:true});
      return result;
    }
  }
  for (const C of [VisibilityStateEntry, BackForwardCacheRestoration])
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
  for (const name of ['pageshowEventStart', 'pageshowEventEnd', 'toJSON'])
    Object.defineProperty(BackForwardCacheRestoration.prototype, name, {enumerable:true});
  function publish(C, state, buffer) {
    const entry = uncloneableFacade(Object.create(C.prototype));
    entryData.set(entry, state);
    if (buffer) record(entry);
    else {
      countDrop(state.entryType);
      notify(entry);
    }
  }
  let visibility, changes = 0, restores = 0;
  function visibilityChange(visible) {
    const name = visible ? 'visible' : 'hidden';
    if (visibility === name) return false;
    visibility = name;
    publish(VisibilityStateEntry, {
      name, entryType:'visibility-state', startTime:changes === 0 ? 0 : clock.now(), duration:0,
    }, changes++ < 50);
    return true;
  }
  function restored(startTime, pageshowEventStart) {
    publish(BackForwardCacheRestoration, {
      name:'', entryType:restorationType, startTime, duration:pageshowEventStart - startTime,
      pageshowEventStart, pageshowEventEnd:clock.now(),
    }, restores++ < 200);
  }
  return {interfaces:{VisibilityStateEntry, BackForwardCacheRestoration}, visibilityChange, restored};
}

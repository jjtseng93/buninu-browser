import * as workerThreads from 'node:worker_threads';

const nativeClone = globalThis.structuredClone;
const proxyFacade = value => new Proxy(value, {});

// Older Bun versions expose the marker before implementing it. Test a private
// value once; neither path reads author properties while rejecting a clone.
export function uncloneableFacadeMarker(mark = workerThreads.markAsUncloneable) {
  if (typeof mark === 'function') {
    const probe = {};
    let supported = false;
    try {
      mark(probe);
      try { nativeClone({nested:probe}); }
      catch (error) { supported = error?.name === 'DataCloneError'; }
    } catch {}
    if (supported) return value => {mark(value);return value;};
  }
  return proxyFacade;
}

const markFacade=uncloneableFacadeMarker(),marked=new WeakSet();
export function uncloneableFacade(value){
  const facade=markFacade(value);
  marked.add(facade);
  return facade;
}
// Native web objects must retain their internal slots, so they cannot
// use the Proxy fallback. Also brand them for the graph serializer.
export function markNativeUncloneable(value) {
  marked.add(value);
  if (markFacade !== proxyFacade) markFacade(value);
}
export const isUncloneableFacade=value=>marked.has(value);

// Returning the facade from a base constructor lets derived bindings stamp
// their private fields onto that facade, including the old-Bun Proxy fallback.
// A Proxy added after private-field initialization would break those methods.
export function uncloneableBase(facade = uncloneableFacade) {
  return class UncloneableObject {
    constructor() { return facade(this); }
  };
}
export const UncloneableObject = uncloneableBase();

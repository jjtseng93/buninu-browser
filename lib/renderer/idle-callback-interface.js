import {activeWindow} from './window-brand.js';
import {bindingNumber} from './bindings.js';
import {uncloneableFacade} from './uncloneable.js';

// Shared brands allow borrowing a method from a same-origin frame without
// changing the deadline's originating clock. Weak keys do not retain pages.
const deadlines = new WeakMap();
const windows = new WeakMap();
const popupWindows = new WeakMap();
const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');

export function createIdleCallbackInterface(operations) {
  let pageGlobal, TypeErrorConstructor;
  const error = message => new TypeErrorConstructor(message);
  const conversionRealm = {hooks:{pageGlobal:() => ({TypeError:TypeErrorConstructor})}};
  const unsigned = value => bindingNumber(value, conversionRealm, 'idle callback argument') >>> 0;
  const receiver = (value, idle = false) => {
    const target = value == null ? pageGlobal : activeWindow(value);
    const record = windows.get(target) ?? (idle && popupWindows.get(target));
    if (!record) throw error('Illegal invocation');
    return record;
  };
  const deadline = value => {
    const record = deadlines.get(value);
    if (!record) throw error('Illegal invocation');
    return record;
  };
  function IdleDeadline() { throw error('Illegal constructor'); }
  Object.defineProperty(IdleDeadline, 'prototype', {writable:false});
  delete IdleDeadline.prototype.constructor;
  Object.defineProperties(IdleDeadline.prototype, {
    didTimeout:{get:Object.getOwnPropertyDescriptor({
      get didTimeout() { return deadline(this).didTimeout; },
    }, 'didTimeout').get, enumerable:true, configurable:true},
    timeRemaining:{value:({timeRemaining() {return deadline(this).timeRemaining();}}).timeRemaining, writable:true, enumerable:true, configurable:true},
    constructor:{value:IdleDeadline, writable:true, configurable:true},
    [Symbol.toStringTag]:{value:'IdleDeadline', configurable:true},
  });
  // Concise methods are not constructors, as required for Web IDL operations.
  const api = {
    IdleDeadline,
    requestIdleCallback(callback, options = undefined) {
      const target = receiver(this, true);
      if (typeof callback !== 'function') throw error('requestIdleCallback requires a callback');
      if (options != null && !object(options)) throw error('IdleRequestOptions must be a dictionary');
      const timeout = options?.timeout;
      return target.request(callback, timeout === undefined ? 0 : unsigned(timeout));
    },
    cancelIdleCallback(handle) {
      const target = receiver(this, true);
      if (!arguments.length) throw error('cancelIdleCallback requires a handle');
      target.cancel(unsigned(handle));
    },
    requestAnimationFrame(callback) {
      const target = receiver(this);
      if (typeof callback !== 'function') throw error('requestAnimationFrame requires a callback');
      return target.requestFrame(callback);
    },
    cancelAnimationFrame(handle) {
      const target = receiver(this);
      if (!arguments.length) throw error('cancelAnimationFrame requires a handle');
      target.cancelFrame(bindingNumber(handle, conversionRealm, 'animation frame handle') >>> 0);
    },
    webkitRequestAnimationFrame(callback) {
      const target = receiver(this);
      if (typeof callback !== 'function') throw error('webkitRequestAnimationFrame requires a callback');
      // Legacy callbacks share the frame and its handle space, but receive
      // epoch milliseconds based on the receiving document's time origin.
      return target.requestFrame(timestamp => callback(target.timeOrigin + timestamp));
    },
    webkitCancelAnimationFrame(handle) {
      const target = receiver(this);
      if (!arguments.length) throw error('webkitCancelAnimationFrame requires a handle');
      target.cancelFrame(bindingNumber(handle, conversionRealm, 'animation frame handle') >>> 0);
    },
    queueMicrotask(callback) {
      const target = receiver(this);
      if (typeof callback !== 'function') throw error('queueMicrotask requires a callback');
      target.enqueueMicrotask(callback);
    },
  };
  return {
    api,
    initialize(global) {
      pageGlobal = global;
      TypeErrorConstructor = global.TypeError;
      // These objects are per page. Use that page's intrinsic prototypes,
      // including SES's mutable Function facade, without changing host ones.
      Object.setPrototypeOf(IdleDeadline.prototype, global.Object.prototype);
      for (const fn of [IdleDeadline.prototype.timeRemaining,
        Object.getOwnPropertyDescriptor(IdleDeadline.prototype, 'didTimeout').get,
        ...Object.values(api)]) Object.setPrototypeOf(fn, global.Function.prototype);
      windows.set(global, operations);
    },
    popup(proxy, check, operations) {
      popupWindows.set(proxy, operations);
      for (const name of ['requestIdleCallback', 'cancelIdleCallback'])
        Object.defineProperty(proxy, name, {get() {check(); return api[name]}});
    },
    unwrap:deadline,
    wrap(record) {
      const instance = uncloneableFacade(Object.create(IdleDeadline.prototype));
      deadlines.set(instance, record);
      return instance;
    },
  };
}

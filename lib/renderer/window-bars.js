import {activeWindow} from './window-brand.js';
import {uncloneableFacade} from './uncloneable.js';

// Brands are shared across documents; prototypes and errors belong to the
// document that created the interface/getter. An author Proxy is not a Window
// or BarProp, even when its target is one.
const windows = new WeakMap();
const bars = new WeakMap();
const names = ['locationbar', 'menubar', 'personalbar', 'scrollbars', 'statusbar', 'toolbar'];

export function installWindowBars(page, active) {
  const PageTypeError = page.TypeError;
  const local = fn => Object.setPrototypeOf(fn, page.Function.prototype);
  function BarProp() {
    throw new PageTypeError(new.target
      ? "Failed to construct 'BarProp': Illegal constructor" : 'Illegal constructor');
  }
  local(BarProp);
  const prototype = Object.create(page.Object.prototype);
  const visible = Object.getOwnPropertyDescriptor({get visible() {
    const read = bars.get(this);
    if (!read) throw new PageTypeError('Illegal invocation');
    return read();
  }}, 'visible');
  Object.defineProperties(prototype, {
    visible: {...visible, get:local(visible.get), enumerable:true, configurable:true},
    constructor: {value:BarProp, writable:true, configurable:true},
    [Symbol.toStringTag]: {value:'BarProp', configurable:true},
  });
  Object.defineProperty(BarProp, 'prototype', {value:prototype, writable:false});
  Object.defineProperty(page, 'BarProp', {value:BarProp, writable:true, configurable:true});
  const values = Object.create(null);
  windows.set(page, values);
  const receiver = value => {
    const target = value == null ? page : activeWindow(value);
    if (!windows.has(target)) throw new PageTypeError('Illegal invocation');
    return target;
  };
  for (const name of names) {
    const value = uncloneableFacade(Object.create(prototype));
    // HTML uses the top-level context's popup flag, not actual GUI controls.
    // All current contexts are ordinary tabs/frames: window.open cannot create
    // a popup. Detached contexts return false, matching Chromium's lifecycle.
    bars.set(value, active);
    values[name] = value;
    const descriptor = Object.getOwnPropertyDescriptor({
      get [name]() { return windows.get(receiver(this))[name]; },
      set [name](value) {
        Object.defineProperty(receiver(this), name, {
          value, writable:true, enumerable:true, configurable:true,
        });
      },
    }, name);
    Object.defineProperty(page, name, {...descriptor,
      get:local(descriptor.get), set:local(descriptor.set), enumerable:true, configurable:true});
  }
}

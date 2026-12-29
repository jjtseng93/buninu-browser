import {isWindow, windowTarget} from './window-brand.js';
import {markNative} from './native-functions.js';

const timelines = new WeakMap();

// WindowOrWorkerGlobalScope.performance is [Replaceable]. In a Worker,
// deleting an override reveals the original inherited accessor. Borrowing a
// Window getter reads the receiver's timeline, even through a frames alias.
export function installGlobalPerformance(global, value, workerPrototype) {
  const {TypeError, DOMException} = global;
  timelines.set(global, value);
  function receiver(self) {
    const target = self ?? global;
    if (workerPrototype) {
      if (target !== global) throw new TypeError('Illegal invocation');
      return target;
    }
    if (!isWindow(target)) throw new TypeError('Illegal invocation');
    const window = windowTarget(target);
    if (!timelines.has(window)) throw new DOMException('Blocked access to a cross-origin Window', 'SecurityError');
    return window;
  }
  const descriptor = Object.getOwnPropertyDescriptor({
    get performance() { return timelines.get(receiver(this)); },
    set performance(replacement) {
      Object.defineProperty(receiver(this), 'performance', {
        value:replacement, writable:true, configurable:true, enumerable:true,
      });
    },
  }, 'performance');
  for (const fn of [descriptor.get, descriptor.set]) {
    Object.setPrototypeOf(fn, global.Function.prototype);
    markNative(fn, fn.name);
  }
  Object.defineProperty(workerPrototype ?? global, 'performance', descriptor);
}

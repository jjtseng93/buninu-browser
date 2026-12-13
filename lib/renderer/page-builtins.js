// Mutable boxed-primitive prototypes belong to one page, never SES's shared
// frozen intrinsics. Primitive reads use these document-owned prototypes.
import {types} from 'node:util';
import {installPrimitiveIntrinsics} from './primitive-intrinsics.js';
import {installNumberMethods} from './number-methods.js';
const {isProxy}=types;
const invokeMethod = Function.prototype.call.bind(Function.prototype.call);
export function installPagePrimitiveBuiltins(compartment, pageGlobal) {
  const prototypes = Object.create(null), boundMethods = new WeakMap();
  // These failures belong to the page realm, including after author code
  // replaces its global TypeError binding. Defer a non-callable lookup's
  // error until invocation so argument/spread evaluation keeps native order.
  const PageTypeError = pageGlobal.TypeError;
  const notCallable = () => { throw new PageTypeError('Property value is not a function'); };
  for (const name of ['Number', 'String', 'Boolean']) {
    const Base = pageGlobal[name];
    const Local = compartment.evaluate(`((Base, construct) => function ${name}(...args) {
      return new.target ? construct(Base, args, new.target) : Base(...args);
    })(${name}, Reflect.construct)`);
    const prototype = Reflect.construct(Base, [name === 'String' ? '' : name === 'Boolean' ? false : 0]);
    for (const key of Reflect.ownKeys(Base.prototype)) {
      if (key === 'constructor' || Object.hasOwn(prototype, key)) continue;
      const descriptor = {...Object.getOwnPropertyDescriptor(Base.prototype, key), configurable: true};
      if ('value' in descriptor) descriptor.writable = true;
      Object.defineProperty(prototype, key, descriptor);
    }
    Object.setPrototypeOf(prototype, Object.getPrototypeOf(Base.prototype));
    Object.defineProperty(prototype, 'constructor', {value: Local, writable: true, configurable: true});
    Object.defineProperty(Local, 'prototype', {value: prototype});
    Object.defineProperty(Local, 'length', {value: 1, configurable: true});
    for (const key of Reflect.ownKeys(Base)) if (!['name', 'length', 'prototype'].includes(key)) {
      const descriptor = Object.getOwnPropertyDescriptor(Base, key);
      // Numeric language constants remain non-writable and non-configurable.
      Object.defineProperty(Local, key, {...descriptor, configurable: typeof descriptor.value !== 'number'});
    }
    const ordinaryHasInstance=Function.prototype[Symbol.hasInstance];
    Object.defineProperty(Local,Symbol.hasInstance,{value(value){
      return Reflect.apply(ordinaryHasInstance,this,[value]) || this===Local && Reflect.apply(ordinaryHasInstance,Base,[value]);
    },configurable:true});
    if (name === 'Number') installNumberMethods(prototype, pageGlobal);
    pageGlobal[name] = Local;
    prototypes[name.toLowerCase()] = prototype;
  }
  Object.assign(prototypes,installPrimitiveIntrinsics(pageGlobal));
  function methodInvoker(value, receiver) {
    // Forward common arities without a rest array. Keep the wrapper
    // non-constructible and avoid reading an author's .call property.
    return {
      invoke(a, b, c) {
        switch (arguments.length) {
          case 0: return invokeMethod(value, receiver);
          case 1: return invokeMethod(value, receiver, a);
          case 2: return invokeMethod(value, receiver, a, b);
          case 3: return invokeMethod(value, receiver, a, b, c);
          default: return Reflect.apply(value, receiver, arguments);
        }
      },
    }.invoke;
  }
  function boundMethod(value, receiver) {
    // A prototype method serves many instances. Keep one weak receiver
    // table per method so short-lived instances do not each need a table.
    let receivers = boundMethods.get(value);
    if (!receivers) {
      receivers = new WeakMap();
      boundMethods.set(value, receivers);
    }
    let bound = receivers.get(receiver);
    if (!bound) {
      bound = methodInvoker(value, receiver);
      receivers.set(receiver, bound);
    }
    return bound;
  }
  // Return actual values for ordinary reads and retain the original receiver
  // for method calls, including strict functions invoked on primitive values.
  const slow = (receiver, key, call = false) => {
    // The key expression has already run, but nullish receivers fail before
    // ToPropertyKey. Do not stringify an object key in the diagnostic: doing
    // so could run author coercion hooks or replace this TypeError.
    if (receiver === null || receiver === undefined) {
      // Primitive keys need no author conversion. Include the member that
      // failed without touching object/function keys or invoking proxy traps.
      const member = key === null || typeof key !== 'object' && typeof key !== 'function'
        ? ` (reading '${String(key)}')` : '';
      throw new PageTypeError(`Cannot read properties of ${receiver}${member}`);
    }
    // Function objects with property keys need no primitive boxing or key
    // conversion. Keep this inside the slow branch so ordinary object reads
    // retain their existing path, and preserve page-local function extensions.
    if (typeof receiver === 'function' && (typeof key === 'string' || typeof key === 'symbol')) {
      let value = receiver[key];
      if (value === undefined && !isProxy(receiver) && !Object.hasOwn(receiver, key)
        && Object.hasOwn(pageGlobal.Function.prototype, key)) value = Reflect.get(pageGlobal.Function.prototype, key, receiver);
      return call ? typeof value === 'function' ? boundMethod(value, receiver) : notCallable : value;
    }
    if (!call) {
      // Primitive strings own their UTF-16 length and in-range characters.
      // Native reads need neither boxing nor the mutable-prototype bridge.
      if (typeof receiver === 'string') {
        if (key === 'length') return receiver.length;
        if (typeof key === 'number' && Number.isInteger(key) && key >= 0 && key < receiver.length) return receiver[key];
        // A single ASCII digit is always canonical. Avoid the Number/String
        // round trip, but leave out-of-range indices to the page prototype.
        if (typeof key === 'string' && key.length === 1) {
          const index = key.charCodeAt(0) - 48;
          if (index >= 0 && index <= 9 && index < receiver.length) return receiver[index];
        }
      }
    }
    // Primitive keys need only ToString (symbols are already property keys).
    // Array/typed-array loops must not allocate a temporary object and key
    // array for every numeric index. Keep native ToPropertyKey for objects:
    // it preserves the string hint, symbol results and throwing conversions.
    if (typeof key !== 'string' && typeof key !== 'symbol') {
      key = key === null || typeof key !== 'object' && typeof key !== 'function'
        ? String(key) : Reflect.ownKeys({[key]:0})[0];
    }
    const type = typeof receiver, primitive = prototypes[type];
    let value;
    if (primitive) {
      // Only canonical, in-range UTF-16 indices are own string properties.
      // Ordinary method names need no regexp (whose SES wrapper is costly),
      // and noncanonical/out-of-range keys still use the page's prototype.
      let indexedString = type === 'string' && key === 'length';
      if (type === 'string' && !indexedString && typeof key === 'string') {
        const first = key.charCodeAt(0);
        if (first >= 48 && first <= 57) {
          const index = Number(key);
          indexedString = Number.isInteger(index) && index >= 0 && index < receiver.length && String(index) === key;
        }
      }
      value = indexedString ? receiver[key] : Reflect.get(primitive, key, receiver);
    } else {
      // Never replace or mutate a host prototype.
      value = receiver[key];
      if (value === undefined && !isProxy(receiver)) {
        const local = Array.isArray(receiver) ? pageGlobal.Array.prototype
          : type === 'function' ? pageGlobal.Function.prototype : null;
        if (local && !Object.hasOwn(receiver, key) && Object.hasOwn(local, key)) value = Reflect.get(local, key, receiver);
      }
    }
    if (!call) return value;
    if (typeof value !== 'function') return notCallable;
    if (type === 'object' || type === 'function') return boundMethod(value, receiver);
    return methodInvoker(value, receiver);
  };
  function needsArrayFallback(receiver) {
    // Array.isArray rejects ordinary objects cheaply, but can throw if
    // a Proxy revoked itself during the successful property read.
    try { return Array.isArray(receiver) && !isProxy(receiver); }
    catch { return false; }
  }
  // Most rewritten member reads are ordinary objects with literal keys.
  // Keep reads and method lookups on the object fast path. Primitive bridges
  // and observable object-key conversion still use the full path.
  return (receiver, key, call = false) => {
    if (receiver !== null && typeof receiver === 'object'
      && (key === null || typeof key !== 'object' && typeof key !== 'function')) {
      // Keep separate JSC inline caches for indexed and named reads. Mixing
      // them at one access site slows loops that read items[i].property.
      let value = typeof key === 'number' ? receiver[key] : receiver[key];
      // Only arrays need the local-prototype fallback. An ordinary Proxy read
      // must not invoke getOwnPropertyDescriptor after its get trap returns
      // undefined; that extra inspection is both observable and unnecessary.
      if (value === undefined && needsArrayFallback(receiver) && !Object.hasOwn(receiver, key)
        && Object.hasOwn(pageGlobal.Array.prototype, key)) value = Reflect.get(pageGlobal.Array.prototype, key, receiver);
      return call ? typeof value === 'function' ? boundMethod(value, receiver) : notCallable : value;
    }
    return slow(receiver, key, call);
  };
}

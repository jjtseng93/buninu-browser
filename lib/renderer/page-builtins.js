// Mutable boxed-primitive prototypes belong to one page, never SES's shared
// frozen intrinsics. Primitive reads use these document-owned prototypes.
import {types} from 'node:util';
import {installPrimitiveIntrinsics} from './primitive-intrinsics.js';
import {installNumberMethods} from './number-methods.js';
const {isProxy}=types;
export function installPagePrimitiveBuiltins(compartment, pageGlobal, functionPrototype) {
  // Prototype extensions belong to the original intrinsics even when a page
  // replaces its global bindings. Function is initialized after this bridge.
  const arrayPrototype = pageGlobal.Array.prototype;
  const prototypes = Object.create(null);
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
  // Each rewritten call consumes its invoker immediately. Capture the pair
  // across argument evaluation without maintaining a WeakMap entry for
  // every method used on a temporary receiver.
  function methodInvoker(value, receiver) {
    // An arrow stays non-constructible and forwards all arities without
    // an intermediate method object or a lookup of the author’s .call.
    return (...args) => Reflect.apply(value, receiver, args);
  }
  const stringPrototype = prototypes.string;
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
      if (value === undefined && !isProxy(receiver) && Object.getPrototypeOf(receiver) === Function.prototype
        && !Object.hasOwn(receiver, key) && Object.hasOwn(functionPrototype(), key)) value = Reflect.get(functionPrototype(), key, receiver);
      return call ? typeof value === 'function' ? methodInvoker(value, receiver) : notCallable : value;
    }
    // Keep numeric string indexing allocation-free before ToPropertyKey.
    if (typeof receiver === 'string' && typeof key === 'number'
      && Number.isInteger(key) && key >= 0 && key < receiver.length)
      return call ? notCallable : receiver[key];
    // Primitive keys need only ToString (symbols are already property keys).
    // Array/typed-array loops must not allocate a temporary object and key
    // array for every numeric index. Keep native ToPropertyKey for objects:
    // it preserves the string hint, symbol results and throwing conversions.
    if (typeof key !== 'string' && typeof key !== 'symbol') {
      key = key === null || typeof key !== 'object' && typeof key !== 'function'
        ? String(key) : Reflect.ownKeys({[key]:0})[0];
    }
    if (typeof receiver === 'string') {
      // Only length and canonical in-range UTF-16 indices are own properties.
      // Resolve named methods directly on the document's string prototype.
      if (key === 'length') return call ? notCallable : receiver.length;
      if (typeof key === 'string') {
        const first = key.charCodeAt(0) - 48;
        if (first >= 0 && first <= 9) {
          const index = key.length === 1 ? first : Number(key);
          if (Number.isInteger(index) && index < receiver.length && (key.length === 1 || String(index) === key))
            return call ? notCallable : receiver[index];
        }
      }
      const value = Reflect.get(stringPrototype, key, receiver);
      return call ? typeof value === 'function' ? methodInvoker(value, receiver) : notCallable : value;
    }
    const type = typeof receiver, primitive = prototypes[type];
    let value;
    if (primitive) {
      value = Reflect.get(primitive, key, receiver);
    } else {
      // Only bridge unadapted host results. A page prototype lookup has
      // already run its getter, even when the result was undefined.
      value = receiver[key];
      if (value === undefined && !isProxy(receiver)) {
        const local = Array.isArray(receiver) && Object.getPrototypeOf(receiver) === Array.prototype ? arrayPrototype
          : type === 'function' && Object.getPrototypeOf(receiver) === Function.prototype ? functionPrototype() : null;
        if (local && !Object.hasOwn(receiver, key) && Object.hasOwn(local, key)) value = Reflect.get(local, key, receiver);
      }
    }
    if (!call) return value;
    if (typeof value !== 'function') return notCallable;
    return methodInvoker(value, receiver);
  };
  function needsArrayFallback(receiver) {
    // Array.isArray rejects ordinary objects cheaply, but can throw if
    // a Proxy revoked itself during the successful property read.
    try { return Array.isArray(receiver) && !isProxy(receiver) && Object.getPrototypeOf(receiver) === Array.prototype; }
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
        && Object.hasOwn(arrayPrototype, key)) value = Reflect.get(arrayPrototype, key, receiver);
      return call ? typeof value === 'function' ? methodInvoker(value, receiver) : notCallable : value;
    }
    return slow(receiver, key, call);
  };
}

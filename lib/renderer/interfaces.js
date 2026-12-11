import {types} from 'node:util';

// WebIDL brands are interface identities, not realm identities. The weak
// records let borrowed operations use the receiver's state and implementation
// without retaining discarded documents or accepting forged/proxied objects.
const platformBrands = new Map();
const storageObjects = new WeakSet();

// Interface conversion accepts genuine objects from any page realm, but not
// forged prototypes or author-created proxies around a platform object.
export const isStorage = value => storageObjects.has(value);

/**
 * Web IDL interface objects for the engine's singleton platform objects
 * (navigator, screen, performance...).
 *
 * In a browser these objects have no own properties: attributes are
 * accessors and operations are methods on the interface prototype
 * (Navigator.prototype.userAgent is a getter), each throwing
 * "Illegal invocation" for a receiver that is not a platform object of that
 * interface, and Object.prototype.toString reads the interface name from
 * Symbol.toStringTag. The interface object itself throws when called or
 * constructed. Pages and integrity checks inspect exactly this shape.
 */

/**
 * @param {string} name interface name
 * @param {object} template members as an object literal: accessors stay
 *   accessors, functions become operations, other values read-only attributes
 * @param {{ parent?: object | null, base?: (prototype: object) => object, promiseOperations?: PropertyKey[], operationArguments?: object, promiseAdapter?: Function, typeError?: Function }} [options]
 *   `parent` is the prototype's prototype; `base` makes an instance with the
 *   given prototype (an event target's constructor, for one)
 * Promise argument conversion uses the invoked operation's realm. Successful
 * operation promises use the receiver's adapter; conversion and receiver
 * failures use the invoked operation's adapter.
 * Accessors and operations run with `this` set to the instance's slots
 * object (the template itself unless `create` was given one), so a template
 * may read its other members, or per-instance data, through `this`.
 *
 * @returns {{ Interface: Function, prototype: object, instance: object, create: (slots?: object) => object }}
 */
export function platformObject(name, template, { parent = Object.prototype, base = (prototype) => Object.create(prototype), promiseOperations = null,
  operationArguments = null, promiseAdapter = value => value,
  typeError = message => new TypeError(message) } = {}) {
  let instances = platformBrands.get(name);
  if (!instances) platformBrands.set(name, instances = new WeakMap());
  const descriptors = Object.getOwnPropertyDescriptors(template);
  const check = (self) => {
    const record = instances.get(self);
    if (!record) throw typeError("Illegal invocation");
    return record;
  };
  const getter = (self, key, fallback) => {
    const record = check(self);
    const operation = record.descriptors[key]?.get ?? fallback;
    return Reflect.apply(operation, record.slots, []);
  };
  const setter = (self, key, fallback, value) => {
    const record = check(self);
    const operation = record.descriptors[key]?.set ?? fallback;
    return Reflect.apply(operation, record.slots, [value]);
  };
  const invoke = (self, key, fallback, args) => {
    const record = check(self);
    const operation = record.descriptors[key]?.value;
    return Reflect.apply(typeof operation === 'function' ? operation : fallback, record.slots, args);
  };
  // An object literal method has no prototype and is not a constructor,
  // as built-in operations and accessors are.
  // Interface objects are constructors that refuse to construct.
  const Interface = { [name]: function () { throw typeError("Illegal constructor"); } }[name];
  const prototype = Object.create(parent);
  for (const key of Reflect.ownKeys(template)) {
    const descriptor = Object.getOwnPropertyDescriptor(template, key);
    if (!descriptor) continue;
    if (descriptor.get || descriptor.set) {
      const { get, set } = descriptor;
      const member = {};
      Object.defineProperty(member, key, {
        get: get ? accessor({ get [key]() { return getter(this, key, get); } }, key).get : undefined,
        set: set ? accessor({ set [key](value) { setter(this, key, set, value); } }, key).set : undefined,
      });
      Object.defineProperty(prototype, key, { ...Object.getOwnPropertyDescriptor(member, key), enumerable: true, configurable: true });
    } else if (typeof descriptor.value === "function") {
      const operation = descriptor.value;
      const returnsPromise = promiseOperations?.includes(key) ?? false;
      const method = { [key](...args) {
        if (!returnsPromise) return invoke(this, key, operation, args);
        // Web IDL converts receiver/argument/operation failures into rejected
        // promises for promise-returning operations, including a wrong `this`.
        try {
          const record = check(this);
          const converted = operationArguments?.[key]?.(args) ?? args;
          const implementation = record.descriptors[key]?.value;
          const value = Reflect.apply(typeof implementation === 'function' ? implementation : operation, record.slots, converted);
          // Platform operations create private native promises. Adopt that
          // same promise before exposure: Promise.resolve on a foreign realm
          // promise would add a thenable-assimilation job and change ordering.
          return record.promiseAdapter(types.isPromise(value) ? value : Promise.resolve(value));
        } catch (error) { return promiseAdapter(Promise.reject(error)); }
      } }[key];
      Object.defineProperty(method, "length", { value: operation.length });
      Object.defineProperty(prototype, key, { value: method, writable: true, enumerable: true, configurable: true });
    } else {
      const { value } = descriptor;
      Object.defineProperty(prototype, key, {
        get: accessor({ get [key]() { const record = check(this); return Object.hasOwn(record.descriptors, key) ? record.descriptors[key].value : value; } }, key).get,
        enumerable: true,
        configurable: true,
      });
    }
  }
  Object.defineProperty(prototype, "constructor", { value: Interface, writable: true, configurable: true });
  Object.defineProperty(prototype, Symbol.toStringTag, { value: name, configurable: true });
  Object.defineProperty(Interface, "prototype", { value: prototype, writable: false, enumerable: false, configurable: false });
  const create = (slots = template) => {
    const object = base(prototype);
    instances.set(object, {slots, descriptors, promiseAdapter});
    return object;
  };
  return { Interface, prototype, instance: create(), create };
}

const accessor = (object, key) => Object.getOwnPropertyDescriptor(object, key);

/** A page-local Error constructor around SES's tamed intrinsic, retaining native error branding. */
export function errorInterface(BaseError, isError, ParentError, expose = value => value) {
  const Error = function Error(message, options) {
    return expose(Reflect.construct(BaseError, arguments, new.target ?? Error));
  };
  const prototype = Object.create(ParentError?.prototype ?? Object.getPrototypeOf(BaseError.prototype));
  for (const key of Reflect.ownKeys(BaseError.prototype)) {
    if (key === "constructor") continue;
    let descriptor = Object.getOwnPropertyDescriptor(BaseError.prototype, key);
    // SES turns shared data properties into override-taming accessors. Read
    // these pristine intrinsic defaults during realm construction, then expose
    // ordinary mutable properties. In particular, copying the toString setter
    // onto a different prototype can recursively call itself during assignment.
    if (['name','message','toString'].includes(key) && descriptor.get) {
      descriptor = {value:Reflect.apply(descriptor.get, BaseError.prototype, []),
        writable:true, enumerable:descriptor.enumerable, configurable:true};
    }
    Object.defineProperty(prototype, key, { ...descriptor, configurable: true, ...("value" in descriptor ? { writable: true } : {}) });
  }
  Object.defineProperty(prototype, "constructor", { value: Error, writable: true, configurable: true });
  Object.defineProperty(Error,'prototype',{value:prototype,writable:false});
  Object.setPrototypeOf(Error, ParentError ?? Object.getPrototypeOf(BaseError));
  for (const key of Reflect.ownKeys(BaseError)) {
    if (["length", "name", "prototype"].includes(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(BaseError, key);
    Object.defineProperty(Error, key, { ...descriptor, configurable: true, ...("value" in descriptor ? { writable: true } : {}) });
  }
  Object.defineProperty(Error, "length", { value: BaseError.length, configurable: true });
  Object.defineProperty(Error, "name", { value: BaseError.name, configurable: true });
  Object.defineProperty(Error, Symbol.hasInstance, {
    value(value) {
      const ordinary=Function.prototype[Symbol.hasInstance];
      return ordinary.call(this,value) || this===Error && ordinary.call(BaseError,value);
    },
    configurable: true,
  });
  if (isError) Object.defineProperty(Error, "isError", { value: isError, writable: true, configurable: true });
  return Error;
}

/**
 * window.localStorage and sessionStorage (HTML §12.2.1): the methods on
 * Storage.prototype, and the stored items as each storage's own properties
 * (`localStorage.theme` reads an item; assigning one stores a string).
 *
 * @param {object} parent Object.prototype of the page
 * @returns {{ Storage: Function, prototype: object, create: (map: Map<string, string>) => object }}
 */
export function storageInterface(parent = Object.prototype, typeError = message => new TypeError(message)) {
  const maps = new WeakMap();
  const mapOf = (self) => {
    const map = maps.get(self);
    if (!map) throw typeError("Illegal invocation");
    return map;
  };
  const Storage = { Storage: function () { throw typeError("Illegal constructor"); } }.Storage;
  const members = {
    get length() { return mapOf(this).size; },
    key(index) { return [...mapOf(this).keys()][Number(index)] ?? null; },
    getItem(key) { const map = mapOf(this); return map.has(String(key)) ? map.get(String(key)) : null; },
    setItem(key, value) { mapOf(this).set(String(key), String(value)); },
    removeItem(key) { mapOf(this).delete(String(key)); },
    clear() { mapOf(this).clear(); },
  };
  const prototype = Object.create(parent);
  for (const key of Reflect.ownKeys(members)) {
    const descriptor = Object.getOwnPropertyDescriptor(members, key);
    if (!descriptor) continue;
    Object.defineProperty(prototype, key, { ...descriptor, enumerable: true, configurable: true });
  }
  Object.defineProperty(prototype, "constructor", { value: Storage, writable: true, configurable: true });
  Object.defineProperty(prototype, Symbol.toStringTag, { value: "Storage", configurable: true });
  Object.defineProperty(Storage, "prototype", { value: prototype });
  const create = (map) => {
    const target = Object.create(prototype);
    const named = (key) => typeof key === "string" && !(key in prototype);
    const proxy = new Proxy(target, {
      get(object, key) {
        if (named(key) && map.has(key)) return map.get(key);
        return Reflect.get(object, key, proxy);
      },
      set(object, key, value) {
        if (!named(key)) return Reflect.set(object, key, value, proxy);
        map.set(key, String(value));
        return true;
      },
      has(object, key) {
        return (named(key) && map.has(key)) || Reflect.has(object, key);
      },
      deleteProperty(object, key) {
        if (named(key)) map.delete(key);
        return Reflect.deleteProperty(object, key);
      },
      ownKeys(object) {
        return [...map.keys(), ...Reflect.ownKeys(object)];
      },
      getOwnPropertyDescriptor(object, key) {
        if (named(key) && map.has(key)) return { value: map.get(key), writable: true, enumerable: true, configurable: true };
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      defineProperty(object, key, descriptor) {
        if (!named(key) || !("value" in descriptor)) return Reflect.defineProperty(object, key, descriptor);
        map.set(key, String(descriptor.value));
        return true;
      },
    });
    maps.set(proxy, map);
    storageObjects.add(proxy);
    return proxy;
  };
  return { Storage, prototype, create };
}

/** ECMAScript's own global properties: not enumerable on a browser's window. */
const LANGUAGE_GLOBALS = new Set(["globalThis", "Infinity", "NaN", "undefined", "eval", "isFinite", "isNaN",
  "parseFloat", "parseInt", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape"]);

/** Namespace objects (Web IDL §3.13) that are lowercase, so not caught by the capitalized rule. */
const NAMESPACE_GLOBALS = new Set(["console"]);

// ECMAScript constructors have their own built-in tags and property rules.
// A document-local replacement must not acquire Web IDL prototype tags or
// enumerable constants merely because its prototype is mutable.
const LANGUAGE_CONSTRUCTORS = new Set([
  'Object','Function','Array','Number','String','Boolean','BigInt','Symbol',
  'Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError',
  'AggregateError','SuppressedError','Date','RegExp','Promise','Proxy',
  'Map','Set','WeakMap','WeakSet','WeakRef','FinalizationRegistry',
  'ArrayBuffer','SharedArrayBuffer','DataView','Int8Array','Uint8Array','Uint8ClampedArray',
  'Int16Array','Uint16Array','Int32Array','Uint32Array','Float16Array','Float32Array','Float64Array',
  'BigInt64Array','BigUint64Array','DisposableStack','AsyncDisposableStack','Iterator',
]);

/** An interface constant such as Node.ELEMENT_NODE. */
const CONSTANT_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * The Web IDL shape of a page's global object, applied before page script:
 *
 * - every interface prototype names its interface for Object.prototype.toString
 *   (`[object Window]`, `[object HTMLDivElement]`),
 * - language globals and interface objects (constructors and namespaces,
 *   which are capitalized) are not enumerable, while the window's own
 *   attributes and operations (document, setTimeout, onload...) are,
 * - an interface prototype's constructor is not enumerable (§3.7.3), and
 * - constants are read-only and non-configurable on both the interface
 *   object and its prototype (§3.7.6).
 *
 * @param {object} global the page global
 * @param {object[]} intrinsicPrototypes prototypes that belong to the
 *   language (Object.prototype...), left without a tag
 */
function applyInterfaceShape(Interface, prototype) {
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor");
  if (constructor?.enumerable && constructor.configurable) {
    Object.defineProperty(prototype, "constructor", { ...constructor, enumerable: false });
  }
  for (const object of [Interface, prototype]) {
    for (const key of Object.getOwnPropertyNames(object)) {
      if (!CONSTANT_NAME.test(key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(object, key);
      if (!descriptor.configurable || typeof descriptor.value !== "number") continue;
      Object.defineProperty(object, key, { value: descriptor.value, enumerable: true, writable: false, configurable: false });
    }
  }
}

export function applyGlobalShape(global, intrinsicPrototypes = []) {
  const skip = new Set(intrinsicPrototypes);
  // Legacy factories (Image, Option) share the interface's prototype but
  // are distinct functions. Its tag names the owning interface regardless
  // of which factory happens to appear first among the global properties.
  const interfaceNames = new Map();
  for (const key of Reflect.ownKeys(global)) {
    if (typeof key !== 'string' || !/^[A-Z]/.test(key)) continue;
    const value = Object.getOwnPropertyDescriptor(global,key)?.value;
    const prototype = typeof value === 'function' && Object.getOwnPropertyDescriptor(value,'prototype')?.value;
    if (!prototype || Object.getOwnPropertyDescriptor(prototype,'constructor')?.value !== value) continue;
    if (!interfaceNames.has(prototype) || value.name === key) interfaceNames.set(prototype,key);
  }
  for (const name of LANGUAGE_CONSTRUCTORS) {
    const constructor = Object.getOwnPropertyDescriptor(global, name)?.value;
    if (typeof constructor === 'function') skip.add(constructor.prototype);
  }
  for (const key of Reflect.ownKeys(global)) {
    if (typeof key !== "string") continue;
    const descriptor = Object.getOwnPropertyDescriptor(global, key);
    if (!descriptor) continue;
    const value = descriptor.value;
    const isInterface = /^[A-Z]/.test(key) && (typeof value === "function" || (value && typeof value === "object"));
    if (typeof value === "function" && /^[A-Z]/.test(key) && value.prototype && typeof value.prototype === "object"
      && !skip.has(value.prototype) && !Object.hasOwn(value.prototype, Symbol.toStringTag)
      && Object.isExtensible(value.prototype)) {
      Object.defineProperty(value.prototype, Symbol.toStringTag, { value: interfaceNames.get(value.prototype) ?? key, configurable: true });
    }
    if ((isInterface || LANGUAGE_GLOBALS.has(key) || NAMESPACE_GLOBALS.has(key)) && descriptor.enumerable && descriptor.configurable) {
      Object.defineProperty(global, key, { ...descriptor, enumerable: false });
    }
    if (typeof value === "function" && /^[A-Z]/.test(key) && value.prototype && typeof value.prototype === "object"
      && !skip.has(value.prototype)) {
      applyInterfaceShape(value, value.prototype);
    }
  }
  const windowPrototype = Object.getPrototypeOf(global);
  if (windowPrototype && !Object.hasOwn(windowPrototype, Symbol.toStringTag) && Object.isExtensible(windowPrototype)) {
    Object.defineProperty(windowPrototype, Symbol.toStringTag, { value: "Window", configurable: true });
  }
}

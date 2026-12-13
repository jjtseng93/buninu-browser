import {types} from 'node:util';
import {installRegExpLegacy} from './regexp-legacy.js';
import {installRegExpStringMethods} from './regexp-string-methods.js';

// Capture native slot operations and descriptors before SES removes compile
// and hardens the shared prototype. No author objects use that shared root.
const NativeRegExp = RegExp;
const descriptors = Object.getOwnPropertyDescriptors(RegExp.prototype);
const nativeExec = descriptors.exec.value;
const nativeEscape = RegExp.escape;
const flagNames = [['hasIndices','d'],['global','g'],['ignoreCase','i'],['multiline','m'],
  ['dotAll','s'],['unicode','u'],['unicodeSets','v'],['sticky','y']];
const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');

export function installPageRegExp(page, member) {
  const prototype = Object.create(page.Object.prototype);
  const arrayPrototype = page.Array.prototype;
  const array = value => Object.setPrototypeOf(value, arrayPrototype);
  const adopt = value => Object.setPrototypeOf(value, prototype);
  function create(args, newTarget) {
    const [pattern, flags] = args;
    const native = types.isRegExp(pattern);
    const match = object(pattern) ? pattern[Symbol.match] : undefined;
    const regexp = match === undefined ? native : Boolean(match);
    if (!newTarget && regexp && flags === undefined && pattern.constructor === Local) return pattern;
    let source = pattern, options = flags;
    if (native) {
      source = Reflect.apply(descriptors.source.get, pattern, []);
      if (flags === undefined) {
        options = '';
        for (const [name, flag] of flagNames)
          if (descriptors[name] && Reflect.apply(descriptors[name].get, pattern, [])) options += flag;
      }
    } else if (regexp) {
      source = pattern.source;
      if (flags === undefined) options = pattern.flags;
    }
    // Allocation reads the requested prototype before source/flag conversion.
    // Reparent the native result afterwards: a synthetic native newTarget
    // would disable JSC's legacy compile operation on ordinary page instances.
    const parent = (newTarget || Local).prototype;
    // Native construction must not repeat IsRegExp on an arbitrary source.
    // Defer its ToString until the native constructor's conversion step.
    const input = object(source) ? {[Symbol.match]:false, [Symbol.toPrimitive](){return `${source}`;}} : source;
    return Object.setPrototypeOf(new NativeRegExp(input, options), object(parent) ? parent : prototype);
  }
  const Local = new Proxy(function RegExp(pattern, flags) {return create([pattern, flags], null);}, {
    construct(_target, args, newTarget) {return create(args, newTarget);},
  });
  const remember = installRegExpLegacy(Local);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (key === 'constructor') continue;
    const descriptor = descriptors[key];
    if (descriptor.get && key !== 'flags') {
      const get = {[key](){return Reflect.apply(descriptor.get, this === prototype ? NativeRegExp.prototype : this, []);}}[key];
      Object.defineProperty(get,'name',{value:descriptor.get.name,configurable:true});
      Object.defineProperty(prototype,key,{...descriptor,get});
    } else Object.defineProperty(prototype,key,descriptor);
  }
  Object.defineProperty(prototype,'constructor',{value:Local,writable:true,configurable:true});
  Object.defineProperty(Local,'prototype',{value:prototype,writable:false});
  Object.defineProperty(Local,Symbol.species,{get(){return this;},configurable:true});
  if (nativeEscape) Object.defineProperty(Local,'escape',{value:nativeEscape,writable:true,configurable:true});
  Object.defineProperty(prototype,'exec',{value:{exec(input){
    const result = Reflect.apply(nativeExec,this,[input]);
    remember(result);
    if (result) {
      // Inspect the fresh native result before exposing document prototypes.
      // Neither an inherited indices getter nor a custom iterator participates.
      const indices = result.indices;
      if (indices) {
        for (let i = 0; i < indices.length; i++) if (indices[i]) array(indices[i]);
        array(indices);
      }
      array(result);
    }
    return result;
  }}.exec,writable:true,configurable:true});
  page.RegExp = Local;
  installRegExpStringMethods(page,Local,member);
  return adopt;
}

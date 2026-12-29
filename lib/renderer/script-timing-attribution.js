import {types} from 'node:util';
import {boundFunctionTarget, creationRealmOf} from './callback-realm.js';
import {restoreSourceText} from './script-rewrite.js';

const functionLocations = new WeakMap();
const toString = Function.prototype.toString;
const unknown = {sourceURL:'', sourceFunctionName:'', sourceCharPosition:-1, sourceLine:-1, sourceColumn:-1};
const maxSourceLength = 2048 * 1024;

function exposedURL(url) {
  return /^data:/i.test(url) ? 'data:' : /^(?:https?|blob):/i.test(url) ? url : '';
}

function lineColumn(text, position) {
  let line = 1, at = 0;
  for (let i = 0; i < position; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
    else if (c !== 10 && c !== 13 && c !== 0x2028 && c !== 0x2029) continue;
    line++;
    at = i + 1;
  }
  return {sourceCharPosition:position, sourceLine:line, sourceColumn:position - at + 1};
}

// Function#toString reports rewritten code. Recover the original range
// only for an unambiguous match, without parsing stacks or consulting
// mutable name getters. Bound functions keep the target script's origin.
export function createScriptAttribution(owner, windowFor) {
  const sources = new Map();
  let retained = 0;
  function remember(location, source) {
    if (location.muted || typeof source !== 'string' || source.length > maxSourceLength || sources.has(location)) return;
    while (sources.size >= 64 || retained + source.length > maxSourceLength) {
      const first = sources.keys().next().value;
      retained -= sources.get(first).length;
      sources.delete(first);
    }
    sources.set(location, source);
    retained += source.length;
  }
  function capture(fn, location) {
    if (location && typeof fn === 'function' && !functionLocations.has(fn)) functionLocations.set(fn, location);
    return fn;
  }
  function source(type, location, callback) {
    if (!location) return unknown;
    // An external classic script is always identified by its original
    // request URL. Neither callbacks nor wrappers reveal a redirect target.
    if (type === 'classic-script' || type === 'module-script') {
      const start = location.muted ? -1 : 1;
      return {...unknown, sourceURL:exposedURL(location.filename), sourceCharPosition:0, sourceLine:start, sourceColumn:start};
    }
    const fn = boundFunctionTarget(callback);
    if (typeof fn !== 'function' || types.isProxy(fn)) return unknown;
    const original = functionLocations.get(fn) ?? location;
    if (original.muted) return {...unknown,sourceURL:exposedURL(original.filename)};
    const name = Object.getOwnPropertyDescriptor(fn, 'name')?.value;
    const result = {...unknown, sourceURL:exposedURL(original.filename), sourceFunctionName:typeof name === 'string' ? name : ''};
    let text;
    try { text = restoreSourceText(Reflect.apply(toString,fn,[])); }
    catch { return result; }
    if (!text || text.includes('[native code]')) return result;
    let match = null;
    for (const [script, code] of sources) {
      const start = code.indexOf(text);
      if (start < 0) continue;
      if (match || code.indexOf(text, start + 1) >= 0) return result;
      match = {script, code, start};
    }
    return match ? {...result, sourceURL:exposedURL(match.script.filename), ...lineColumn(match.code,match.start)} : result;
  }
  function origin(callback) {
    return creationRealmOf(boundFunctionTarget(callback))?.window ?? owner;
  }
  function attribution(handle) {
    if (!handle || handle === owner) return {windowAttribution:'self', window:() => windowFor(owner)};
    if (!owner || handle.remote || handle.closed() || !handle.global() || handle.container()?.isConnected === false)
      return {windowAttribution:'other', window:() => null};
    if (owner.origin() === 'null' || owner.origin() !== handle.origin()) return null;
    const windowAttribution = ancestor(owner, handle) ? 'descendant' : ancestor(handle, owner) ? 'ancestor'
      : owner.top() === handle.top() ? 'same-page' : 'other';
    const handleRef = new WeakRef(handle), globalRef = new WeakRef(handle.global());
    return {windowAttribution, window() {
      const current = handleRef.deref();
      if (!current || current.closed() || current.container()?.isConnected === false ||
          current.origin() !== owner.origin() || current.global() !== globalRef.deref()) return null;
      return windowFor(current);
    }};
  }
  return {capture, remember, source, origin, attribution};
}

function ancestor(parent, child) {
  for (let node = child.parent(); node; node = node.parent()) if (node === parent) return true;
  return false;
}

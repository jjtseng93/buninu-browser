import {uncloneableFacade} from './uncloneable.js';

const records = new WeakMap();
const token = /[A-Za-z0-9!#$%&'*+.^_`|~-]+/y;

// Server-Timing uses comma-separated metrics with semicolon-separated
// parameters. Delimiters inside quoted strings are data. An unknown
// parameter still consumes its whole value, including escaped quotes.
export function parseServerTiming(header) {
  const result = [];
  let at = 0;
  function spaces() {
    while (header[at] === ' ' || header[at] === '\t') at++;
  }
  function nextToken() {
    spaces();
    token.lastIndex = at;
    const match = token.exec(header);
    if (!match) return '';
    at = token.lastIndex;
    return match[0];
  }
  function skipExtra() {
    while (at < header.length && header[at] !== ';' && header[at] !== ',') at++;
  }
  function paramValue() {
    spaces();
    if (header[at] !== '=') return '';
    at++;
    spaces();
    if (header[at] !== '"') return nextToken();
    at++;
    let start = at, value = '';
    while (at < header.length) {
      const c = header[at++];
      if (c === '"') return value + header.slice(start, at - 1);
      if (c === '\\' && at < header.length) {
        value += header.slice(start, at - 1) + header[at++];
        start = at;
      }
    }
    return '';
  }
  while (at < header.length) {
    const name = nextToken();
    let dur, desc;
    skipExtra();
    while (header[at] === ';') {
      at++;
      const key = nextToken().toLowerCase();
      const value = paramValue();
      if (key === 'dur') dur ??= value;
      if (key === 'desc') desc ??= value;
      skipExtra();
    }
    if (name) {
      const duration = Number.parseFloat(dur);
      result.push({name, duration:Number.isFinite(duration) ? duration : 0, description:desc ?? ''});
    }
    at++;
  }
  return result;
}

export function createServerTiming(global) {
  function state(self) {
    const record = records.get(self);
    if (!record) throw new (global().TypeError)('Illegal invocation');
    return record;
  }
  class PerformanceServerTiming {
    constructor() { throw new (global().TypeError)('Illegal constructor'); }
    get name() { return state(this).name; }
    get duration() { return state(this).duration; }
    get description() { return state(this).description; }
    toJSON() { return Object.setPrototypeOf({...state(this)}, global().ObjectPrototype); }
  }
  Object.defineProperty(PerformanceServerTiming.prototype, Symbol.toStringTag,
    {value:'PerformanceServerTiming', configurable:true});
  for (const key of ['name', 'duration', 'description', 'toJSON'])
    Object.defineProperty(PerformanceServerTiming.prototype, key, {enumerable:true});

  // A normal resource has no metrics. Defer both parsing and creation of
  // the realm-owned FrozenArray until the page reads the attribute.
  const empty = () => Object.freeze(Object.setPrototypeOf([], global().ArrayPrototype));
  function bind(header) {
    if (!header) return empty;
    let entries;
    return () => {
      entries ??= parseServerTiming(header).map(metric => {
        const entry = uncloneableFacade(Object.create(PerformanceServerTiming.prototype));
        records.set(entry, metric);
        return entry;
      });
      header = null;
      return Object.freeze(Object.setPrototypeOf(entries.slice(), global().ArrayPrototype));
    };
  }
  return {PerformanceServerTiming, bind};
}

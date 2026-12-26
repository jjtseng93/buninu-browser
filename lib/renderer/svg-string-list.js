import {indexedElement} from './indexed-element.js';
import {encodingString} from './encoding-string.js';

export function installSvgStringLists(interfaces, realm, nodeOf, window, setAttribute, toNumber) {
  const states = new WeakMap();
  const error = message => new realm.inputValueIntrinsics.TypeError(message);
  const string = value => encodingString(value, (_name, message) => error(message));
  function state(view) {
    const s = states.get(view);
    if (!s) throw error('Illegal invocation');
    const text = s.node.getAttribute(s.key);
    if (text !== s.text) {
      s.text = text;
      s.items = !text ? [] : s.separator === ',' ? text.split(',').filter(Boolean).map(
        item => item.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '')) : text.split(/[\t\n\r ]+/).filter(Boolean);
    }
    return s;
  }
  function commit(s) {
    s.text = s.items.join(s.separator);
    setAttribute.call(s.owner, s.key, s.text);
  }
  function check(s, index) {
    if (index >= s.items.length) throw new realm.inputValueIntrinsics.DOMException('Index outside the list', 'IndexSizeError');
  }
  function required(count, actual) {
    if (actual < count) throw error('Missing SVGStringList argument');
  }
  class SVGStringList {
    constructor() { throw error('Illegal constructor'); }
    get length() { return state(this).items.length; }
    get numberOfItems() { return state(this).items.length; }
    clear() { const s = state(this); s.items = []; commit(s); }
    initialize(value) {
      required(1, arguments.length);
      const item = string(value), s = state(this);
      s.items = [item]; commit(s); return item;
    }
    getItem(index) {
      required(1, arguments.length);
      index = toNumber(index) >>> 0;
      const s = state(this); check(s, index); return s.items[index];
    }
    insertItemBefore(value, index) {
      required(2, arguments.length);
      const item = string(value);
      index = toNumber(index) >>> 0;
      const s = state(this); s.items.splice(index, 0, item); commit(s); return item;
    }
    replaceItem(value, index) {
      required(2, arguments.length);
      const item = string(value);
      index = toNumber(index) >>> 0;
      const s = state(this); check(s, index); s.items[index] = item; commit(s); return item;
    }
    removeItem(index) {
      required(1, arguments.length);
      index = toNumber(index) >>> 0;
      const s = state(this); check(s, index);
      const [item] = s.items.splice(index, 1); commit(s); return item;
    }
    appendItem(value) {
      required(1, arguments.length);
      const item = string(value), s = state(this); s.items.push(item); commit(s); return item;
    }
    *[Symbol.iterator]() { for (let i = 0; i < this.length; i++) yield this[i]; }
  }
  const replaceItem = SVGStringList.prototype.replaceItem;
  for (const name of ['SVGGraphicsElement','SVGAnimationElement','SVGPatternElement','SVGMaskElement']) {
    for (const [key, separator] of [['requiredExtensions',' '],['systemLanguage',',']]) {
      const cache = new WeakMap();
      Object.defineProperty(interfaces[name].prototype, key, {enumerable:true, configurable:true, get() {
        const node = nodeOf(this);
        if (!(node instanceof window[name])) throw error('Illegal invocation');
        let view = cache.get(node);
        if (!view) {
          view = indexedElement(Object.create(SVGStringList.prototype), {
            length:() => state(view).items.length, get:index => state(view).items[index],
            set:(index, value) => replaceItem.call(view, value, index),
          });
          states.set(view, {node, owner:this, key, separator});
          cache.set(node, view);
        }
        return view;
      }});
    }
  }
  interfaces.SVGStringList = SVGStringList;
}

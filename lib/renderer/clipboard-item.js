import {isNativeBlob} from './blob.js';
import {encodingString} from './encoding-string.js';

const slots = new WeakMap();
const blobText = Blob.prototype.text;

export function clipboardItemInterface(realm, Blob, DOMException) {
  const error = (_name, message) => new realm.inputValueIntrinsics.TypeError(message);
  const string = value => encodingString(value, error);
  const state = receiver => {
    const record = slots.get(receiver);
    if (!record) throw error('TypeError', 'Illegal invocation');
    return record;
  };
  class ClipboardItem {
    constructor(items, options = undefined) {
      if (!items || (typeof items !== 'object' && typeof items !== 'function'))
        throw error('TypeError', 'Expected a record of clipboard representations');
      const data = new Map();
      for (const key of Reflect.ownKeys(items)) {
        if (!Object.prototype.propertyIsEnumerable.call(items, key)) continue;
        data.set(string(key), Promise.resolve(items[key]));
      }
      if (!data.size) throw error('TypeError', 'Expected at least one clipboard representation');
      if (options != null && typeof options !== 'object' && typeof options !== 'function')
        throw error('TypeError', 'Expected clipboard item options');
      const style = options?.presentationStyle;
      const presentationStyle = style === undefined ? 'unspecified' : string(style);
      if (!['unspecified','inline','attachment'].includes(presentationStyle))
        throw error('TypeError', 'Invalid clipboard presentation style');
      const types = [...data.keys()];
      Object.setPrototypeOf(types, realm.inputValueIntrinsics.ArrayPrototype);
      slots.set(this, {data, types:Object.freeze(types), presentationStyle});
    }
    get types() { return state(this).types; }
    get presentationStyle() { return state(this).presentationStyle; }
    async getType(type) {
      const {data} = state(this);
      if (!arguments.length) throw error('TypeError', 'Expected a clipboard type');
      const key = string(type);
      if (!data.has(key)) throw new DOMException('Clipboard representation not found', 'NotFoundError');
      const value = await data.get(key);
      return isNativeBlob(value) ? value : new Blob([string(value)], {type:key});
    }
    static supports(type) {
      if (!arguments.length) throw error('TypeError', 'Expected a clipboard type');
      return string(type) === 'text/plain';
    }
  }
  return {
    ClipboardItem,
    async read(readText) {
      const text = await readText();
      const items = [new ClipboardItem({'text/plain':text})];
      return Object.setPrototypeOf(items,realm.inputValueIntrinsics.ArrayPrototype);
    },
    async write(items, writeText) {
      if (items == null || typeof items[Symbol.iterator] !== 'function')
        throw error('TypeError','Expected a sequence of ClipboardItem objects');
      let item, count = 0;
      for (const value of items) {
        item = state(value);
        count++;
      }
      if (!count) return;
      if (count > 1 || item.data.size !== 1 || !item.data.has('text/plain'))
        throw new DOMException('Clipboard supports a single text/plain representation','NotAllowedError');
      const value = await item.data.get('text/plain');
      await writeText(isNativeBlob(value) ? await blobText.call(value) : string(value));
    },
  };
}

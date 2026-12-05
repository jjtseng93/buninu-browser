import {isNativeBlob} from './blob.js';
import {encodingString} from './encoding-string.js';

export function clipboardItemInterface(realm, Blob, DOMException) {
  const slots = new WeakMap();
  const error = (_name, message) => new realm.inputValueIntrinsics.TypeError(message);
  const string = value => encodingString(value, error);
  const state = receiver => {
    const record = slots.get(receiver);
    if (!record) throw error('TypeError', 'Illegal invocation');
    return record;
  };
  return class ClipboardItem {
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
  };
}

import {bindingNumber, nodeOf} from './bindings.js';
import {rangeBounds} from './range-geometry.js';
import {supportsTextSelection} from '../happy-dom/text-control-selection.js';
import {disconnectValueRange, trackValueRange, updateValueRanges} from '../happy-dom/text-value-ranges.js';

const staticRanges = new WeakMap(), valueRanges = new WeakMap();

// AbstractRange has offsets but no DOM endpoints. Only NodeRange exposes
// containers, so ranges inside text controls keep the private editor hidden.
export function rangeInterfaces(realm, prototypes, Range) {
  const invalid = message => new realm.inputValueIntrinsics.TypeError(message);
  const exception = name => new realm.inputValueIntrinsics.DOMException('Invalid range boundary.', name);
  const offset = value => bindingNumber(value, realm, 'range offset') >>> 0;
  function AbstractRange() { throw invalid('Illegal constructor'); }
  function NodeRange() { throw invalid('Illegal constructor'); }
  function OpaqueRange() { throw invalid('Illegal constructor'); }
  function StaticRange(init) {
    if (!new.target || init == null) throw invalid('StaticRange requires a range dictionary');
    const endContainer = init.endContainer;
    if (!nodeOf(endContainer)) throw invalid('Invalid endContainer');
    const end = init.endOffset;
    if (end === undefined) throw invalid('Missing endOffset');
    const endOffset = offset(end);
    const startContainer = init.startContainer;
    if (!nodeOf(startContainer)) throw invalid('Invalid startContainer');
    const start = init.startOffset;
    if (start === undefined) throw invalid('Missing startOffset');
    const startOffset = offset(start);
    for (const node of [nodeOf(endContainer), nodeOf(startContainer)]) {
      if (node.nodeType === 2 || node.nodeType === 10) throw exception('InvalidNodeTypeError');
    }
    staticRanges.set(this, {startContainer, startOffset, endContainer, endOffset,
      collapsed:startContainer === endContainer && startOffset === endOffset});
  }
  for (const [type, parent] of [[AbstractRange], [NodeRange, AbstractRange], [OpaqueRange, AbstractRange],
    [StaticRange, NodeRange], [Range, NodeRange]]) {
    if (parent) {
      Object.setPrototypeOf(type, parent);
      Object.setPrototypeOf(type.prototype, parent.prototype);
    }
    Object.defineProperty(type.prototype, Symbol.toStringTag, {value:type.name, configurable:true});
  }
  // Keep the existing own Range descriptors callable, including getters
  // obtained through getOwnPropertyDescriptor before using a live range.
  for (const key of ['startContainer','endContainer','startOffset','endOffset','collapsed']) {
    const container = key.endsWith('Container');
    const original = Object.getOwnPropertyDescriptor(Range.prototype, key).get;
    Object.defineProperty(container ? NodeRange.prototype : AbstractRange.prototype, key, {
      enumerable:true, configurable:true,
      get() {
        const fixed = staticRanges.get(this);
        if (fixed) return fixed[key];
        const range = !container && valueRanges.get(this);
        if (!range) return original.call(this);
        if (range.element) updateValueRanges(range.element);
        return key === 'collapsed' ? range.startOffset === range.endOffset : range[key];
      },
    });
  }
  function record(object) {
    const range = valueRanges.get(object);
    if (!range) throw invalid('Illegal invocation');
    return range;
  }
  function rects(object, caret) {
    const range = record(object);
    if (range.element) updateValueRanges(range.element);
    const {element, startOffset, endOffset} = range;
    if (!element?.isConnected || (!caret && startOffset === endOffset)) return [];
    return realm.hooks.inputRangeRects?.(element, startOffset, endOffset) ?? [];
  }
  const methods = {
    disconnect() { disconnectValueRange(record(this)); },
    getClientRects() { return realm.rectLists.create(rects(this, false)); },
    getBoundingClientRect() { return realm.clientRect(rangeBounds(rects(this, true))); },
  };
  Object.defineProperties(OpaqueRange.prototype, Object.getOwnPropertyDescriptors(methods));
  for (const [name, tag] of [['HTMLInputElement','input'], ['HTMLTextAreaElement','textarea']]) {
    const factory = {
      createValueRange(start, end) {
        const element = nodeOf(this);
        if (element?.namespaceURI !== 'http://www.w3.org/1999/xhtml' || element.localName !== tag)
          throw invalid('Illegal invocation');
        if (arguments.length < 2) throw invalid('createValueRange requires two offsets');
        start = offset(start);
        end = offset(end);
        if (!supportsTextSelection(element)) throw exception('NotSupportedError');
        const length = element.value.length;
        if (start > length || end > length) throw exception('IndexSizeError');
        const object = Object.create(OpaqueRange.prototype);
        valueRanges.set(object, trackValueRange(element, start, Math.max(start, end)));
        return object;
      },
    };
    Object.defineProperties(prototypes.get(name), Object.getOwnPropertyDescriptors(factory));
  }
  return {AbstractRange, NodeRange, StaticRange, OpaqueRange, Range};
}

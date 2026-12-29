import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// A range keeps its control alive, but a long-lived input must not keep
// discarded ranges or wrappers alive. Track only controls that have ranges.
const controls = new WeakMap();
const cleanup = new FinalizationRegistry(({ranges, ref}) => ranges.delete(ref));
const key = node => node[S.proxy] ?? node;

export function trackValueRange(element, startOffset, endOffset) {
  const node = key(element);
  let entry = controls.get(node);
  if (!entry) {
    entry = {ranges:new Set(), value:node.value, type:node.type, document:node.ownerDocument};
    controls.set(node, entry);
  }
  const range = {element:node, startOffset, endOffset};
  const ref = range.ref = new WeakRef(range);
  entry.ranges.add(ref);
  cleanup.register(range, {ranges:entry.ranges, ref}, ref);
  return range;
}

export function disconnectValueRange(range) {
  if (!range.element) return;
  const ranges = controls.get(range.element)?.ranges;
  ranges?.delete(range.ref);
  if (!ranges?.size) controls.delete(range.element);
  cleanup.unregister(range.ref);
  range.element = null;
  range.startOffset = range.endOffset = 0;
}

export function detachValueRanges(element) {
  const node = key(element), entry = controls.get(node);
  if (!entry) return;
  for (const ref of entry.ranges) {
    const range = ref.deref();
    if (range) disconnectValueRange(range);
  }
  controls.delete(node);
}

// Keyboard edits and setRangeText know the exact replaced interval. Deriving
// it from common prefixes gives the wrong result for repeated characters.
export function editControlValue(element, value, start, end) {
  const entry = controls.get(key(element));
  if (!entry) { element.value = value; return; }
  entry.change = {start, end};
  try { element.value = value; }
  finally { entry.change = null; }
}

export function updateValueRanges(element) {
  const node = key(element), entry = controls.get(node);
  if (!entry) return;
  if (entry.type !== node.type || entry.document !== node.ownerDocument) return detachValueRanges(node);
  const value = node.value;
  if (entry.value === value) return;
  const {start, end} = entry.change ?? {start:0, end:entry.value.length};
  const delta = value.length - entry.value.length;
  entry.value = value;
  // Insertions at an endpoint keep that endpoint before the inserted text.
  // Replacement collapses interior endpoints and shifts the trailing ones.
  const offset = at => Math.min(value.length, at <= start ? at : at < end ? start : at + delta);
  for (const ref of entry.ranges) {
    const range = ref.deref();
    if (!range) { entry.ranges.delete(ref); continue; }
    if (start === 0 && end && range.endOffset <= end) {
      range.startOffset = range.endOffset = 0;
    } else {
      range.startOffset = offset(range.startOffset);
      range.endOffset = Math.max(range.startOffset, offset(range.endOffset));
    }
  }
}

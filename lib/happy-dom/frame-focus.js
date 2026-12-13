import HTMLElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElementUtility.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// A focused child document makes its container active in the parent.
// That container is distinct from an iframe focused directly by script.
export const containers = new WeakMap(), frameDocuments = new WeakMap();
export const implicitFrames = new WeakSet();
export function bindFrameFocus(document, frame) {
  if (!frame) return;
  containers.set(document, frame);
  frameDocuments.set(frame, document);
  return () => {
    containers.delete(document);
    if (frameDocuments.get(frame) === document) frameDocuments.delete(frame);
  };
}

export function focusFrameContainer(frame) {
  const parent = frame[S.ownerDocument];
  const outer = containers.get(parent);
  if (outer && !focusFrameContainer(outer)) return false;
  if (!frame[S.isConnected] || HTMLElementUtility.isInert(frame)) return false;
  if (parent[S.activeElement] === frame) { restoreFrameFocus(parent); return true; }
  const previous = parent[S.activeElement];
  if (previous) HTMLElementUtility.blur(previous);
  if (parent[S.activeElement] || !frame[S.isConnected] || frame[S.ownerDocument] !== parent) return false;
  restoreFrameFocus(parent);
  parent[S.activeElement] = frame;
  implicitFrames.add(frame);
  parent[S.clearCache]();
  return true;
}

// A removed active subframe leaves no focused browsing context until
// another focus operation selects one, even if activeElement falls back to body.
const reset = new WeakSet();
export function detachFrameFocus(frame) {
  implicitFrames.delete(frame);
  const parent = frame[S.ownerDocument];
  if (parent[S.activeElement] !== frame) return;
  reset.add(parent);
  for (let outer = containers.get(parent); outer && outer[S.ownerDocument][S.activeElement] === outer; outer = containers.get(outer[S.ownerDocument])) {
    reset.add(outer[S.ownerDocument]);
  }
}
export function restoreFrameFocus(document) {
  for (let node = document; node; node = containers.get(node)?.[S.ownerDocument]) reset.delete(node);
}
export function hasFrameFocus(document) {
  return !reset.has(document);
}

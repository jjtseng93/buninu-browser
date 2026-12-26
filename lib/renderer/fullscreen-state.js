import {retargetShadowNode} from '../happy-dom/shadow-tree.js';

// Keep the fullscreen flags on engine nodes, outside the page realm.
// The most recently promoted element is exposed by the IDL getter.
export const fullscreenDocuments = new WeakMap();
export const fullscreenFlags = new WeakSet();
// A discarded iframe may still have a reachable inactive Document. It
// contributes no top-layer boxes or further events to the parent.
const discarded = new WeakMap();
export function discardPresentation(document, stack) {
  if (stack.length) discarded.set(document, stack.slice());
}
const empty = Object.freeze([]);
export function fullscreenStack(document) {
  return fullscreenDocuments.get(document)?.stack ?? discarded.get(document) ?? empty;
}
export function isFullscreenElement(node) {
  return fullscreenFlags.has(node);
}
export function fullscreenElement(root) {
  const document = root.nodeType === 9 ? root : root.ownerDocument;
  const top = fullscreenStack(document).at(-1);
  if (!top) return null;
  const target = retargetShadowNode(top, root);
  return target?.getRootNode() === root ? target : null;
}
export function matchesFullscreen(node) {
  const stack = fullscreenStack(node.ownerDocument);
  return stack.length > 0 && (stack.includes(node) || retargetShadowNode(stack.at(-1), node) === node);
}


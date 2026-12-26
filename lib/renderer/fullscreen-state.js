import {retargetShadowNode} from '../happy-dom/shadow-tree.js';

// Keep the fullscreen flags on engine nodes, outside the page realm.
// The most recently promoted element is exposed by the IDL getter.
export const fullscreenDocuments = new WeakMap();
export const fullscreenFlags = new WeakSet();
const empty = Object.freeze([]);
export function fullscreenStack(document) {
  return fullscreenDocuments.get(document)?.stack ?? empty;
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


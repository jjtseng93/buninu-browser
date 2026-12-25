import {composedParentElement} from './shadow-tree.js';
import {activeModal} from '../renderer/modal-dialogs.js';

// Inertness follows the flat tree, including slots and closed shadow roots.
// A modal dialog escapes its ancestors' inertness but can itself be inert.
// A memo, if supplied, is scoped to one synchronous traversal, never a frame.
export function isInert(element, memo) {
  if (!element) return false;
  if (memo?.has(element)) return memo.get(element);
  const modal = activeModal(element.ownerDocument);
  let inert = !!modal;
  const path = memo && [];
  for (let node = element; node; node = composedParentElement(node)) {
    if (memo?.has(node)) { inert = memo.get(node); break; }
    path?.push(node);
    if (node.namespaceURI === 'http://www.w3.org/1999/xhtml' && node.hasAttributeNS(null, 'inert')) {
      inert = true;
      break;
    }
    if (node === modal) { inert = false; break; }
  }
  if (path) for (const node of path) memo.set(node, inert);
  return inert;
}

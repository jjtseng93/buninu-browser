import {isFocusableTarget,tabIndexOf} from './focus-target.js';
import {shadowRootFor} from '../happy-dom/shadow-tree.js';
import {activeElement} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

function shadowIncludingContains(ancestor,node) {
  for(let current=node;current;current=current.parentNode??(current.nodeType===11?current.host:null))
    if(current===ancestor)return true;
  return false;
}

// Programmatic focusing steps choose the real focusable area before applying
// disabledness. A disabled form-associated host does not disable controls in
// its shadow tree. Keep ordinary elements on their existing focus path.
export function delegatedFocusTarget(element,styleOf) {
  if (element.localName === 'label' && element.namespaceURI === 'http://www.w3.org/1999/xhtml'
      && !isFocusableTarget(element,styleOf)) {
    const control = element.control;
    if (!control) return null;
    return shadowRootFor(control)?.delegatesFocus ? delegatedFocusTarget(control,styleOf)
      : isFocusableTarget(control,styleOf) ? control : null;
  }
  const root=shadowRootFor(element);
  if(!root?.delegatesFocus)return element;
  if(!element.isConnected)return null;
  const active=element.ownerDocument[activeElement];
  if(active&&shadowIncludingContains(element,active))return active;
  const area=node=>shadowRootFor(node)?.delegatesFocus
    ? delegatedFocusTarget(node,styleOf) : isFocusableTarget(node,styleOf)?node:null;
  // HTML's autofocus delegate wins over the first focusable DOM descendant.
  // Closed roots are internal; nested nondelegating roots are not traversed.
  for(const node of root.querySelectorAll('[autofocus]')) {
    const target=area(node);if(target)return target;
  }
  for(const node of root.querySelectorAll('*')) {
    const target=area(node);if(target)return target;
  }
  return null;
}

export function activeFocusTarget(element) {
  const root=shadowRootFor(element),active=element.ownerDocument[activeElement];
  // A light-DOM/slotted child remains the adjusted focused element itself.
  // Only focus inside this host's shadow tree is retargeted to the host.
  return root&&active&&shadowIncludingContains(root,active)?active:element;
}

// Dialogs fall back to their first sequentially focusable descendant. Other
// popovers only move focus for autofocus. Delegate across shadow boundaries
// through the host, never by walking a non-delegating root.
export function topLayerFocusTarget(element,styleOf) {
  const dialog=element.localName==='dialog';
  function area(node) {
    if (shadowRootFor(node)?.delegatesFocus) return delegatedFocusTarget(node,styleOf);
    return isFocusableTarget(node,styleOf) ? node : null;
  }
  if (element.hasAttribute('autofocus')) return area(element);
  for (const node of element.querySelectorAll('[autofocus]')) {
    const target=area(node);
    if (target) return target;
  }
  if (dialog) {
    for (const node of element.querySelectorAll('*')) {
      if (node.hasAttribute('tabindex') && tabIndexOf(node)<0) continue;
      const target=area(node);
      if (target) return target;
    }
    return area(element);
  }
  return null;
}

// Retarget the document's internal focused node to exactly this tree scope.
// A different shadow tree or a slotted light-DOM target has no active element
// in this root. Never walk from Document to a nonexistent host.
export function shadowActiveElement(root) {
  let active=root.ownerDocument[activeElement];
  if(!root.ownerDocument.defaultView||!root.isConnected||!active?.isConnected)return null;
  while(active) {
    const scope=active.getRootNode();
    if(scope===root)return active;
    active=scope.nodeType===11?scope.host:null;
  }
  return null;
}

import {activeElement} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {composedParentElement} from './shadow-tree.js';
import {activeModal} from '../renderer/modal-dialogs.js';
import {isPopoverOpen} from '../renderer/popovers.js';
import {isContentEditable} from '../renderer/editable-state.js';

// Trusted input changes these states. Dispatching a synthetic MouseEvent
// doesn't move the pointer or change the input modality.
const states = new WeakMap();
export let interactionGeneration = 0;
function state(document) {
  let item = states.get(document);
  if (!item) {
    item = {hover:new Set(), active:new Set(), keyboard:true};
    states.set(document,item);
  }
  return item;
}

export function updatePointerState(document, name, target, invalidate) {
  const item = state(document), previous = item[name];
  const next = new Set(), modal = activeModal(document);
  for (let node=target; node && !next.has(node); node=composedParentElement(node)) {
    next.add(node);
    // Top layer elements form a boundary for these states even though
    // DOM ancestry (and event propagation) stays unchanged.
    if (node===modal || isPopoverOpen(node)) break;
  }
  for (const node of next) {
    if (node.localName !== 'label') continue;
    const control = node.control;
    if (control) next.add(control);
  }
  let changed = false;
  for (const node of previous) if (!next.has(node)) { changed=true; invalidate(node,name); }
  for (const node of next) if (!previous.has(node)) { changed=true; invalidate(node,name); }
  if (changed) {
    item[name] = next;
    interactionGeneration++;
  }
}

export function keyboardModality(document, keyboard, invalidate) {
  const item = state(document);
  if (item.keyboard === keyboard) return;
  item.keyboard = keyboard;
  interactionGeneration++;
  const focused = document[activeElement];
  if (focused) invalidate(focused,'focus-visible');
}

export function matchesInteraction(element,name) {
  const doc = element.ownerDocument;
  const item = states.get(doc);
  if (name === 'hover' || name === 'active')
    return Boolean(element.isConnected && item?.[name].has(element));
  if (!doc?.[activeElement] || doc.activeElement !== element) return false;
  if (name === 'focus' || item?.keyboard !== false) return true;
  // Controls accepting text need a focus indicator even after a click.
  if (isContentEditable(element)) return true;
  if (element.readOnly) return false;
  return element.localName === 'textarea' || element.localName === 'input' &&
    ['text','search','tel','url','email','password','number','date','month','week','time','datetime-local'].includes(element.type);
}

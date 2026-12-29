import {activeElement} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {composedParentElement,shadowRootFor} from './shadow-tree.js';
import {activeModal} from '../renderer/modal-dialogs.js';
import {isPopoverOpen} from '../renderer/popovers.js';
import {isContentEditable} from '../renderer/editable-state.js';
import {interestHoverObservers} from './interest-state.js';

// Trusted input changes these states. Dispatching a synthetic MouseEvent
// doesn't move the pointer or change the input modality.
const states = new WeakMap();
export let interactionGeneration = 0;

// The indicated part changes when a fragment is processed. Merely changing
// the history URL (or committing an intercepted navigation) need not scroll.
const indicated=new WeakMap();
export function fragmentElement(document,hash) {
  if (!hash || hash.length===1) return null;
  let id=hash.slice(1);
  const byId=document.getElementById(id);
  if (byId) return byId;
  try { id=decodeURIComponent(id); } catch {}
  return document.getElementById(id) ??
    [...document.getElementsByTagName('a')].find(a=>a.getAttribute('name')===id) ?? null;
}
export function fragmentTarget(document) {
  if (!indicated.has(document)) return fragmentElement(document,document.location?.hash);
  return indicated.get(document);
}
export function rememberFragmentTarget(document,href) {
  if (!indicated.has(document))
    indicated.set(document,href.includes('#')?fragmentElement(document,new URL(href).hash):null);
}
export function changeFragmentTarget(document,target) {
  const previous=fragmentTarget(document);
  indicated.set(document,target);
  if (target!==previous) interactionGeneration++;
  return previous;
}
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
    if(name==='hover')interestHoverObservers.get(document)?.(next);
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
  const focused=doc?.[activeElement];
  if (!focused?.isConnected) return false;
  if(name==='focus-within'){
    const modal=activeModal(doc);
    for(let node=focused;node;node=composedParentElement(node)){
      if(node===element)return true;
      if(node===modal||isPopoverOpen(node))break;
    }
    return false;
  }
  // :focus follows the adjusted active element in each containing tree.
  // Assigned nodes remain in their own scope even when rendered in a slot.
  if (focused!==element && (name==='focus-visible'||!shadowRootFor(element))) return false;
  let adjusted=focused;
  while(adjusted!==element){
    adjusted=adjusted.getRootNode().host;
    if(!adjusted)return false;
  }
  if (name === 'focus' || item?.keyboard !== false) return true;
  // Controls accepting text need a focus indicator even after a click.
  if (isContentEditable(element)) return true;
  if (element.readOnly) return false;
  return element.localName === 'textarea' || element.localName === 'input' &&
    ['text','search','tel','url','email','password','number','date','month','week','time','datetime-local'].includes(element.type);
}

import './node-document-transfer.js';
import './dom-attributes.js';
import Node from '../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts';
import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import HTMLElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {isFormAssociatedCustomElement, syncCustomElementFormState} from './custom-element-form.js';

const html = 'http://www.w3.org/1999/xhtml';
const identity = element => element?.[S.proxy] ?? element;
const isHTML = (element, name) => element?.namespaceURI === html && element.localName === name;
// Only FACE hosts allocate metadata. Weak references in the two indexes do not
// retain removed controls; moving a host removes its old memberships at once.
const hosts = new WeakMap(), fieldsets = new WeakMap(), formIds = new WeakMap();
let hooksInstalled = false;

function removeMembership(state) {
  for (const fieldset of state.fieldsets) fieldsets.get(fieldset)?.delete(state.ref);
  if (state.formId) {
    const ids = formIds.get(state.root), refs = ids?.get(state.formId);
    refs?.delete(state.ref);
    if (refs && !refs.size) ids.delete(state.formId);
  }
}
export function initializeCustomElementForm(element) {
  element = identity(element);
  if (!isFormAssociatedCustomElement(element)) return;
  installHooks();
  let state = hosts.get(element);
  if (state) removeMembership(state);
  else { state = {ref:new WeakRef(element), fieldsets:[]}; hosts.set(element, state); }
  state.root = element.getRootNode();
  state.formId = element.isConnected ? element.getAttributeNS(null, 'form') : null;
  state.fieldsets = [];
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (!isHTML(parent, 'fieldset')) continue;
    parent = identity(parent);
    let refs = fieldsets.get(parent);
    if (!refs) fieldsets.set(parent, refs = new Set());
    refs.add(state.ref); state.fieldsets.push(parent);
  }
  if (state.formId) {
    let ids = formIds.get(state.root);
    if (!ids) formIds.set(state.root, ids = new Map());
    let refs = ids.get(state.formId);
    if (!refs) ids.set(state.formId, refs = new Set());
    refs.add(state.ref);
  }
  syncCustomElementFormState(element);
}

function syncRefs(refs) {
  if (!refs?.size) return;
  // Reactions may mutate the same memberships. Snapshot before entering page
  // code, and always recompute current ownership instead of trusting old roots.
  for (const ref of [...refs]) {
    const host = ref.deref();
    if (host) syncCustomElementFormState(host);
    else refs.delete(ref);
  }
}
function changedAttribute(element, attribute, previous) {
  if (attribute[S.namespaceURI] !== null) return;
  const name = attribute[S.localName] ?? attribute[S.name];
  if (name === 'form' && isFormAssociatedCustomElement(element)) initializeCustomElementForm(element);
  else if (name === 'disabled') {
    if (isFormAssociatedCustomElement(element)) syncCustomElementFormState(element);
    if (isHTML(element, 'fieldset')) syncRefs(fieldsets.get(identity(element)));
  } else if (name === 'id') {
    const ids = formIds.get(element.getRootNode());
    if (!ids?.size) return;
    const oldId = previous?.[S.value], newId = element.getAttributeNS(null, 'id');
    if (oldId) syncRefs(ids.get(oldId));
    if (newId && newId !== oldId) syncRefs(ids.get(newId));
  }
}

function changedSubtreeIds(node, ids, changed) {
  if (node[S.nodeType] === 1) {
    const id = node.getAttributeNS(null, 'id');
    if (id && ids.has(id)) changed.add(id);
  }
  for (const child of node[S.elementArray] ?? []) changedSubtreeIds(child, ids, changed);
}
function changedChildren(parent, record) {
  if (record.type !== 'childList') return;
  const ids = formIds.get(parent.getRootNode());
  if (ids?.size) {
    // Only roots with existing external form-ID subscribers need this work.
    // Examine the changed subtree, never scan an otherwise unrelated document.
    const changed = new Set();
    for (const node of record.addedNodes) changedSubtreeIds(node, ids, changed);
    for (const node of record.removedNodes) changedSubtreeIds(node, ids, changed);
    for (const id of changed) syncRefs(ids.get(id));
  }
  if (isHTML(parent, 'fieldset') && fieldsets.has(identity(parent))) {
    const isLegend = node => isHTML(node, 'legend');
    if (Array.from(record.addedNodes).some(isLegend) || Array.from(record.removedNodes).some(isLegend))
      syncRefs(fieldsets.get(identity(parent)));
  }
}
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  // Ordinary pages retain the original hot methods, without even a wrapper
  // call. Capture current methods here so later-loaded subsystem hooks survive.
  // The existing connection walk already visits every moved descendant.
  for (const symbol of [S.connectedToNode, S.disconnectedFromNode]) {
    const original = Node.prototype[symbol];
    Node.prototype[symbol] = function() {
      const result = original.call(this);
      if (isFormAssociatedCustomElement(this)) initializeCustomElementForm(this);
      return result;
    };
  }

  for (const Type of [Element, HTMLElement]) {
    for (const symbol of [S.onSetAttribute, S.onRemoveAttribute]) {
      const original = Type.prototype[symbol];
      Type.prototype[symbol] = function(attribute, previous) {
        const result = original.call(this, attribute, previous);
        // HTML's attributeChangedCallback is enqueued by HTMLElement, after its
        // Element super method. Run FACE callbacks after that existing reaction.
        if (Type === HTMLElement || this.namespaceURI !== html)
          changedAttribute(this, attribute, symbol === S.onRemoveAttribute ? attribute : previous);
        return result;
      };
    }
  }

  // dom-attributes has its own Element report method capturing the native Node
  // implementation. Cover that path as well as document/fragment mutations.
  for (const Type of [Node, Element]) {
    const reportMutation = Type.prototype[S.reportMutation];
    Type.prototype[S.reportMutation] = function(record) {
      const result = reportMutation.call(this, record);
      changedChildren(this, record);
      return result;
    };
  }
}

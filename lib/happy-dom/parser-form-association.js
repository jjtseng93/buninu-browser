import './node-document-transfer.js';
import Node from '../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts';
import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import HTMLParser from '../../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const html = 'http://www.w3.org/1999/xhtml';
const controls = new Set(['button', 'fieldset', 'input', 'object', 'output', 'select', 'textarea']);
const identity = node => node?.[S.proxy] ?? node;
const isHTML = (node, name) => node?.[S.namespaceURI] === html && node[S.localName] === name;
const owners = new WeakMap(), associated = new WeakMap();
let hooksInstalled = false;

function rootOf(node) {
  while (node[S.parentNode]) node = node[S.parentNode];
  return identity(node);
}
function ancestorForm(node) {
  for (; node; node = node[S.parentNode]) if (isHTML(node, 'form')) return identity(node);
  return null;
}
function forget(control, record = owners.get(control)) {
  if (!record) return;
  owners.delete(control);
  associated.get(record.form)?.delete(record.ref);
}
function validate(control, inserted = false) {
  const record = owners.get(control);
  if (!record) return null;
  // Some native subclasses cache their inherited connection method before
  // these lazy hooks are installed. A parent is also proof that initial
  // insertion has completed, including when validating through the form index.
  if (inserted || control[S.parentNode]) record.pending = false;
  if (!record.pending && rootOf(control) !== rootOf(record.form)) {
    forget(control, record);
    return null;
  }
  return record;
}

// An explicit form attribute, subsequent independent removal, or a move to a
// different tree resets the parser association permanently. Moving a subtree
// containing BOTH the control and form preserves their association.
export function parserFormOwner(control) {
  if (!hooksInstalled) return null;
  control = identity(control);
  return validate(control)?.form ?? null;
}
function changedNode(node, inserted) {
  node = identity(node);
  validate(node, inserted);
  const refs = associated.get(node);
  if (!refs) return;
  for (const ref of refs) {
    const control = ref.deref();
    if (control) validate(control);
    else refs.delete(ref);
  }
}
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  // Ordinary forms need no metadata or extra mutation wrappers. Install only
  // once a parser actually creates a nonancestor association, retaining hooks
  // installed by other DOM subsystems before this first use.
  for (const symbol of [S.connectedToNode, S.disconnectedFromNode]) {
    const original = Node.prototype[symbol];
    Node.prototype[symbol] = function() {
      // parentNode already reflects the new tree. Reset before native radio
      // grouping and custom-element callbacks can inspect form ownership.
      changedNode(this, symbol === S.connectedToNode);
      return original.call(this);
    };
  }
  for (const symbol of [S.onSetAttribute, S.onRemoveAttribute]) {
    const original = Element.prototype[symbol];
    Element.prototype[symbol] = function(attribute, previous) {
      if (attribute[S.namespaceURI] === null && (attribute[S.localName] ?? attribute[S.name]) === 'form')
        forget(identity(this));
      return original.call(this, attribute, previous);
    };
  }
}
function associate(control, form, parent) {
  // Native controls alone use the parser's form-element pointer. Autonomous
  // form-associated custom elements follow their normal tree/attribute owner.
  if (!form || !parent || ancestorForm(parent) === form || rootOf(parent) !== rootOf(form)) return;
  control = identity(control);
  installHooks();
  const ref = new WeakRef(control);
  owners.set(control, {form, ref, pending:true});
  let refs = associated.get(form);
  if (!refs) associated.set(form, refs = new Set());
  refs.add(ref);
}
export function associateParserControl(element, form, parent) {
  if (form && element?.[S.namespaceURI] === html && controls.has(element[S.localName]))
    associate(element, identity(form), parent);
}
const createElement = HTMLParser.prototype.getStartTagElement;
HTMLParser.prototype.getStartTagElement = function(name) {
  const element = createElement.call(this, name);
  if (this.formElement && element?.[S.namespaceURI] === html && controls.has(element[S.localName]) && !this.hasTemplateContext())
    associate(element, identity(this.formElement), this.currentNode);
  // Association precedes attributes and insertion: a form attribute resets it,
  // and checked radios already see the correct group during native insertion.
  return element;
};

import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const nonces = new WeakMap();
const protectedDocuments = new WeakSet();
const namespaces = new Set(['http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg',
  'http://www.w3.org/1998/Math/MathML']);

export function elementNonce(element) {
  return nonces.get(element) ?? element.getAttribute('nonce') ?? '';
}
export function setElementNonce(element, value) {
  nonces.set(element, value);
}

// Emptying the attribute when the element connects must retain its private
// value. Removing the attribute, in contrast, clears that value.
const prototype = Element.prototype;
const set = prototype[S.onSetAttribute], remove = prototype[S.onRemoveAttribute];
prototype[S.onSetAttribute] = function(attribute, previous) {
  if (attribute[S.name] === 'nonce' && !attribute[S.namespaceURI] && attribute[S.value])
    nonces.set(this, attribute[S.value]);
  return set.call(this, attribute, previous);
};
prototype[S.onRemoveAttribute] = function(attribute) {
  if (attribute[S.name] === 'nonce' && !attribute[S.namespaceURI]) nonces.delete(this);
  return remove.call(this, attribute);
};
const clone = prototype[S.cloneNode];
prototype[S.cloneNode] = function(deep) {
  const copy = clone.call(this, deep);
  if (nonces.has(this) && this.hasAttributes()) nonces.set(copy, nonces.get(this));
  return copy;
};

function hideNonce(element) {
  if (!namespaces.has(element[S.namespaceURI]) || !element.getAttribute('nonce')) return;
  nonces.set(element, elementNonce(element));
  element.setAttribute('nonce', '');
}
const connect = prototype[S.connectedToDocument];
prototype[S.connectedToDocument] = function() {
  if (protectedDocuments.has(this[S.ownerDocument])) hideNonce(this);
  return connect.call(this);
};

// The parser builds the first tree before the active document is installed.
export function hideDocumentNonces(document) {
  protectedDocuments.add(document);
  for (const element of document.querySelectorAll('[nonce]')) hideNonce(element);
}

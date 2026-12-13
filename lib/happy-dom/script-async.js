import HTMLScriptElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-script-element/HTMLScriptElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// HTML's force async flag belongs to the element, including after adoption.
// A parser-created script starts without it. A clone is newly created and
// does not inherit an explicit async=false assignment from the original.
export const forceAsyncScripts = new WeakSet();
// All src mutation routes (including Attr and NamedNodeMap) meet here.
export const scriptSourceChanged = new WeakMap();
const prototype = HTMLScriptElement.prototype;
const clone = prototype[S.cloneNode];
prototype[S.cloneNode] = function(deep) {
  const copy = clone.call(this, deep);
  if (!copy.hasAttribute('async')) forceAsyncScripts.add(copy);
  return copy;
};

const setAttribute = prototype[S.onSetAttribute];
prototype[S.onSetAttribute] = function(attribute, previous) {
  if (attribute.localName === 'async' && attribute.namespaceURI === null) forceAsyncScripts.delete(this);
  const result = setAttribute.call(this, attribute, previous);
  if (attribute.localName === 'src' && attribute.namespaceURI === null && this.isConnected)
    scriptSourceChanged.get(this.ownerDocument)?.(this);
  return result;
};

import HTMLScriptElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-script-element/HTMLScriptElement.ts';
import SVGScriptElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/svg-script-element/SVGScriptElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// HTML's force async flag belongs to the element, including after adoption.
// A parser-created script starts without it. A clone is newly created and
// does not inherit an explicit async=false assignment from the original.
export const forceAsyncScripts = new WeakSet();
// Copies inserted by automatic selectedcontent population are inert during
// the renderer's initial parser-script discovery.
export const generatedScriptCopies = new WeakSet();
// All src mutation routes (including Attr and NamedNodeMap) meet here.
export const scriptSourceChanged = new WeakMap();
// Clones of unstarted script elements are eligible for preparation. The
// original's trusted script text is deliberately not copied to the clone.
export const scriptCloned = new WeakMap();
const prototype = HTMLScriptElement.prototype;
for (const proto of [prototype, SVGScriptElement.prototype]) {
  const clone = proto[S.cloneNode];
  proto[S.cloneNode] = function(deep) {
    const copy = clone.call(this, deep);
    if (proto===prototype && !copy.hasAttribute('async')) forceAsyncScripts.add(copy);
    scriptCloned.get(this.ownerDocument)?.(this,copy);
    return copy;
  };
}

const setAttribute = prototype[S.onSetAttribute];
prototype[S.onSetAttribute] = function(attribute, previous) {
  if (attribute.localName === 'async' && attribute.namespaceURI === null) forceAsyncScripts.delete(this);
  const result = setAttribute.call(this, attribute, previous);
  if (attribute.localName === 'src' && attribute.namespaceURI === null && this.isConnected)
    scriptSourceChanged.get(this.ownerDocument)?.(this);
  return result;
};

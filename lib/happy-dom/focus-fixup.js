import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import HTMLElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElementUtility.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {actuallyDisabled} from './form-disabled.js';
import {isInert} from './inert.js';
import {imageForArea} from './image-maps.js';

// The parser uses a generic Element for MathML. Use the same focus
// steps as HTML and SVG, including blur when a different element takes
// focus. Only expose these operations on matching native nodes.
for(const operation of ['focus','blur']){
  const invoke=function(){HTMLElementUtility[operation](this);};
  Object.defineProperty(Element.prototype,operation,{
    configurable:true,get(){return this[S.namespaceURI]==='http://www.w3.org/1998/Math/MathML'?invoke:undefined;},
  });
}

// HTML focus fixup at a rendering opportunity. Atomic moves must preserve
// focus synchronously, then blur only if the new rendered context cannot host
// focus. Walk the composed ancestor chain, never the whole document.
export function fixRenderedFocus(document, styleOf, parentOf) {
  const active = document?.[S.activeElement];
  if (!active || !active.isConnected) return false;
  let unfocusable = actuallyDisabled(active) || isInert(active);
  const anchor = active.localName === 'area' ? imageForArea(active) : active;
  unfocusable ||= !anchor || anchor !== active && isInert(anchor);
  const style = anchor && styleOf(anchor);
  unfocusable ||= style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.display === 'contents';
  for (let node = anchor; node && !unfocusable; node = parentOf(node))
    unfocusable = styleOf(node)?.display === 'none';
  if (!unfocusable) return false;
  HTMLElementUtility.blur(active);
  return document[S.activeElement] !== active;
}

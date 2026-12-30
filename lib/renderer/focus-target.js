import {isPopoverOpen} from './popovers.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {isContentEditable} from './editable-state.js';
import {isInert} from '../happy-dom/inert.js';
import {imageForArea} from '../happy-dom/image-maps.js';
import {nonRenderingSVG} from './rendered-text.js';
import {composedParentElement} from '../happy-dom/shadow-tree.js';
import {selectNode} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {selectDisplaySize} from '../happy-dom/select-options.js';
import {isSelectOpen} from '../happy-dom/select-picker-state.js';

const nativeFocusable = new Set(['button', 'select', 'textarea', 'iframe', 'object', 'embed',
  'menuitem', 'menuitemcheckbox', 'menuitemradio']);

const zeroByDefault=new Set(['a','area','button','frame','iframe','input','object','select','textarea']);
function firstSummary(element){
  return element.localName==='summary'&&element.parentElement?.localName==='details'&&
    Array.from(element.parentElement.children).find(child=>child.localName==='summary')===element;
}
function explicitIndex(element){
  const text=element.getAttributeNS(null,'tabindex');
  if(text===null)return null;
  const match=/^[\t\n\f\r ]*([+-]?\d+)/.exec(text);
  if(!match)return null;
  const value=Number(match[1]);
  return value>=-2147483648&&value<=2147483647?value||0:null;
}
// The reflected index has historical element-dependent defaults. It is
// not sufficient to decide whether a box is actually keyboard-focusable.
export function tabIndexOf(element){
  const explicit=explicitIndex(element);
  if(explicit!==null)return explicit;
  if(element.namespaceURI==='http://www.w3.org/1999/xhtml')
    return zeroByDefault.has(element.localName)||firstSummary(element)?0:-1;
  return element.localName==='a'&&(element.namespaceURI==='http://www.w3.org/2000/svg'||
    element.namespaceURI==='http://www.w3.org/1998/Math/MathML')?0:-1;
}

// Programmatic focus includes negative tabindex. Inspect only the candidate
// and its ancestors; reading style here never requests layout geometry.
export function isFocusableTarget(element, styleOf, directional = false) {
  if (!element?.isConnected || actuallyDisabled(element)) return false;
  const name = element.localName;
  if (name === 'input' && element.type === 'hidden') return false;
  const select = element[selectNode];
  if (select && name !== 'select') {
    if (selectDisplaySize(select) === 1 && !isSelectOpen(select)) return false;
    if (select.firstElementChild?.tagName === 'BUTTON' && select.firstElementChild.contains(element)) return false;
  }
  if (name === 'select' && selectDisplaySize(element) > 1 && styleOf?.(element)?.baseSelect) return false;
  const explicit = explicitIndex(element)!==null;
  const editable = isContentEditable(element) && !isContentEditable(element.parentElement);
  const summary = firstSummary(element);
  // CSS UI allows a rendered, enabled target to receive directional
  // focus without changing its tabindex or its normal focusability.
  if (!(directional || explicit || editable || summary || nativeFocusable.has(name) || name === 'input' ||
    name === 'option' && select && styleOf?.(select)?.baseSelect || name==='dialog' && (element.open||isPopoverOpen(element))
    || ['a', 'area'].includes(name) && element.hasAttributeNS(null, 'href')
    || ['video', 'audio'].includes(name) && element.hasAttributeNS(null, 'controls'))) return false;
  // An area has no box of its own. Its focus ring belongs on the image.
  if (name === 'area') {
    if (tabIndexOf(element) < 0 || isInert(element)) return false;
    element = imageForArea(element);
    if (!element) return false;
  }
  const ownStyle = styleOf?.(element);
  if (ownStyle?.visibility === 'hidden' || ownStyle?.visibility === 'collapse' || ownStyle?.display === 'contents') return false;
  for (let node = element; node; node = composedParentElement(node))
    if (nonRenderingSVG(node) || (node === element ? ownStyle : styleOf?.(node))?.display === 'none') return false;
  return !isInert(element);
}

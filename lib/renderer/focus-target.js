import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {isContentEditable} from './editable-state.js';

const parent = node => node.parentElement ?? node.getRootNode?.().host ?? null;
const nativeFocusable = new Set(['button', 'select', 'textarea', 'iframe', 'object', 'embed']);

// Programmatic focus includes negative tabindex. Inspect only the candidate
// and its ancestors; reading style here never requests layout geometry.
export function isFocusableTarget(element, styleOf) {
  if (!element?.isConnected || actuallyDisabled(element)) return false;
  const name = element.localName;
  if (name === 'input' && element.type === 'hidden') return false;
  const tabindex = element.getAttributeNS(null, 'tabindex');
  const explicit = tabindex !== null && /^[\t\n\f\r ]*[+-]?\d+/.test(tabindex);
  const editable = isContentEditable(element) && !isContentEditable(element.parentElement);
  const summary = name === 'summary' && element.parentElement?.localName === 'details'
    && Array.from(element.parentElement.children).find(child => child.localName === 'summary') === element;
  if (!(explicit || editable || summary || nativeFocusable.has(name) || name === 'input'
    || ['a', 'area'].includes(name) && element.hasAttributeNS(null, 'href')
    || ['video', 'audio'].includes(name) && element.hasAttributeNS(null, 'controls'))) return false;
  const ownStyle = styleOf?.(element);
  if (ownStyle?.visibility === 'hidden' || ownStyle?.visibility === 'collapse' || ownStyle?.display === 'contents') return false;
  for (let node = element; node; node = parent(node))
    if (node.hasAttributeNS(null, 'inert') || (node === element ? ownStyle : styleOf?.(node))?.display === 'none') return false;
  return true;
}

import {elementArray} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {shadowRootFor} from '../happy-dom/shadow-tree.js';
import {isInert} from '../happy-dom/inert.js';

const html = 'http://www.w3.org/1999/xhtml';

// Keyboard shortcuts follow the platform presented to the document. A token
// is one Unicode code point, even if it occupies two UTF-16 code units.
function assigned(element) {
  const raw = element.getAttributeNS(null, 'accesskey');
  if (raw) for (const token of raw.split(/[\t\n\f\r ]+/)) {
    if (/^[^\x00-\x1f\x7f]$/u.test(token)) return token;
  }
  return '';
}

export function accessKeyLabel(element, userAgent) {
  const key = assigned(element);
  return key ? (/Mac/.test(userAgent) ? 'Control+Option+' : 'Alt+Shift+') + key : '';
}

export function accessKeyTarget(document, event, userAgent) {
  if (!event.altKey || event.metaKey || !event.key || !/^.$/u.test(event.key)) return null;
  const apple = /Mac/.test(userAgent);
  if (event.ctrlKey !== apple || event.shiftKey === apple) return null;
  // No tree work for ordinary key presses and no stale index after moving
  // a shadow host, changing accesskey or disabling an enclosing fieldset.
  const key = event.key.toLowerCase(), stack = [];
  const push = root => {
    const children = root?.[elementArray];
    if (children) for (let i=children.length-1;i>=0;i--) stack.push(children[i]);
  };
  push(document);
  while (stack.length) {
    const node = stack.pop();
    if (node.namespaceURI === html && node.hasAttributeNS(null, 'hidden')) continue;
    if (node.namespaceURI === html && assigned(node).toLowerCase() === key &&
        !actuallyDisabled(node) && !isInert(node)) return node;
    push(node);
    push(shadowRootFor(node));
  }
  return null;
}

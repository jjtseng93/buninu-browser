import {clearCache} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const html = 'http://www.w3.org/1999/xhtml';
const handlers = new WeakMap(), checked = new WeakMap();

export function isMenuItem(node) {
  return (node?.localName === 'menuitem' || node?.localName === 'menuitemcheckbox' ||
    node?.localName === 'menuitemradio') && node.namespaceURI === html;
}

export function menuOwner(item) {
  return item.parentElement?.closest('menubar,menulist') ?? null;
}

// A foreign interactive control or unowned text makes the entire menu tree
// behave like ordinary lists. Inspect the live tree so moving or repairing a
// branch cannot leave stale state behind. A single Tab traversal can memoize
// its result across all items in the same outermost menu.
export function menuAsList(owner, cache) {
  if (!owner) return true;
  let outer = owner, parent;
  while ((parent = menuOwner(outer))) outer = parent;
  if (cache?.has(outer)) return cache.get(outer);
  const stack = [outer];
  let invalid = false;
  while (!invalid && stack.length) {
    const node = stack.pop();
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (/[^\t\n\f\r ]/.test(child.data) &&
            !node.closest('menuitem,menuitemcheckbox,menuitemradio,legend,menubar,menulist')?.matches(
              'menuitem,menuitemcheckbox,menuitemradio,legend')) {
          invalid = true;
          break;
        }
      } else if (child.nodeType === 1) {
        if (child.hasAttribute('tabindex') || child.namespaceURI === html &&
            (child.matches('a,button,details,embed,iframe,label,select,textarea,audio[controls],video[controls],img[usemap]') ||
             child.localName === 'input' && child.type !== 'hidden' ||
             ['', 'plaintext-only', 'true'].includes(child.getAttribute('contenteditable')?.toLowerCase()))) {
          invalid = true;
          break;
        }
        stack.push(child);
      }
    }
  }
  cache?.set(outer, invalid);
  return invalid;
}

// Only the first menuitem can act as the implicit invoker of the first
// menulist in the same submenu. A checkbox or radio still checks normally.
export function submenuList(item) {
  if (item?.localName !== 'menuitem' || item.namespaceURI !== html ||
      item.parentElement?.localName !== 'submenu') return null;
  let trigger = null, list = null;
  for (const child of item.parentElement.children) {
    if (child.namespaceURI !== html) continue;
    if (child.localName === 'menuitem') trigger ??= child;
    if (child.localName === 'menulist') list ??= child;
  }
  return trigger === item ? list : null;
}

export function menuItemChecked(item) {
  return checked.get(item) ?? item.hasAttributeNS(null, 'defaultchecked');
}

export function setMenuItemChecked(item, value) {
  const set = (node, next) => {
    checked.set(node, next);
    node[clearCache]();
    handlers.get(node.ownerDocument)?.touch(node, [':checked']);
  };
  if (value && item.localName === 'menuitemradio') {
    const group = item.closest('fieldset, menulist, menubar');
    if (group) for (const other of group.querySelectorAll('menuitemradio')) {
      if (other !== item && menuItemChecked(other) && other.closest('fieldset, menulist, menubar') === group)
        set(other, false);
    }
  }
  set(item, Boolean(value));
}

export function observeMenuItems(document, handler) {
  handlers.set(document, handler);
  return () => handlers.delete(document);
}

export function activateMenuItem(item) {
  if (item.isConnected && !item.hasAttributeNS(null, 'disabled'))
    handlers.get(item.ownerDocument)?.activate(item);
}

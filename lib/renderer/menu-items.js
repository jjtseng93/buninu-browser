import {buttonCommand, commandTarget, invokeButtonCommand} from '../happy-dom/button-commands.js';
import {isMenuItem, menuAsList, menuItemChecked, menuOwner, observeMenuItems, setMenuItemChecked, submenuList} from '../happy-dom/menu-elements.js';
import {implicitAnchors} from '../layout/anchor-position.js';
import {isPopoverOpen, popoverTarget} from './popovers.js';
import {isFocusableTarget} from './focus-target.js';

export function focusableMenuItems(owner, styleOf) {
  return Array.from(owner.querySelectorAll('menuitem,menuitemradio,menuitemcheckbox')).filter(item =>
    menuOwner(item) === owner && isFocusableTarget(item, styleOf));
}

function itemAt(node) {
  return isMenuItem(node) ? node : node.closest?.('menuitem,menuitemcheckbox,menuitemradio');
}

function menuRoot(item) {
  let owner = menuOwner(item), parent;
  while (owner && (parent = menuOwner(owner))) owner = parent;
  return owner;
}

export function installMenuItems(document, popovers, touch, styleOf) {
  function closeAncestors(item) {
    let owner = menuOwner(item), outermost;
    while (owner?.localName === 'menulist' && isPopoverOpen(owner)) {
      outermost = owner;
      owner = menuOwner(owner);
    }
    if (outermost) popovers.invoke(outermost, item, 'hide');
  }

  const dispose = observeMenuItems(document, {
    touch,
    activate(item) {
      const submenu = submenuList(item);
      if (submenu) {
        popovers.invoke(submenu, item, 'show');
        return;
      }
      if (item.localName !== 'menuitem') setMenuItemChecked(item, !menuItemChecked(item));
      closeAncestors(item);
      if (item.localName === 'menuitem') invokeButtonCommand(item);
    },
  });

  const searches = new WeakMap();
  function search(owner, items, index, key) {
    const last = searches.get(owner), time = performance.now();
    const prefix = last && time - last.time < 1000 ? last.text : '';
    const text = prefix + key.toLowerCase();
    searches.set(owner, {time, text});
    const repeating = [...text].every(letter => letter === text[0]);
    const start = repeating ? index + 1 : index;
    for (let i = 0; i < items.length; i++) {
      const item = items[(start + i) % items.length];
      if (item.textContent.trim().toLowerCase().startsWith(repeating ? text[0] : text)) {
        item.focus();
        return;
      }
    }
  }

  // Move between top-level items, or return from a child list to its
  // trigger. Never cross an unrelated menubar or a button-owned popup.
  function sideways(owner, item, step) {
    let list = null;
    while (owner?.localName === 'menulist') {
      const trigger = implicitAnchors.get(owner);
      if (!isMenuItem(trigger)) return;
      list = owner;
      item = trigger;
      owner = menuOwner(item);
      if (step < 0 && owner?.localName === 'menulist') {
        popovers.invoke(list, item, 'hide');
        item.focus();
        return;
      }
    }
    if (owner?.localName !== 'menubar') return;
    const items = focusableMenuItems(owner, styleOf);
    if (items.length < 2) return;
    list ??= submenuList(item);
    const switching = list && isPopoverOpen(list);
    if (switching) popovers.invoke(list, item, 'hide');
    const next = items[(items.indexOf(item) + step + items.length) % items.length];
    next.focus();
    const nextMenu = submenuList(next);
    if (switching && nextMenu) popovers.invoke(nextMenu, next, 'show');
  }

  function key(item, event, activate) {
    const {key, ctrlKey, altKey, metaKey} = event;
    if (ctrlKey || altKey || metaKey) return false;
    const owner = isMenuItem(item) ? menuOwner(item) : null;
    const sub = submenuList(item);
    const command = item?.localName === 'button' && (buttonCommand(item).endsWith('-popover')
      ? commandTarget(item) : popoverTarget(item));
    const list = sub ?? (command?.localName === 'menulist' ? command : null);
    if (!owner && !list) return false;
    if (key === 'Tab') {
      if (owner && !menuAsList(owner)) closeAncestors(item);
      return false;
    }
    const bar = owner?.localName === 'menubar';
    const rtl = (key === 'ArrowRight' || key === 'ArrowLeft') && styleOf(item)?.direction === 'rtl';
    const forward = key === (rtl ? 'ArrowLeft' : 'ArrowRight');
    const invoke = key === 'Enter' || key === ' ';
    if (list && (invoke || forward && !bar && sub || (bar || !owner) && (key === 'ArrowDown' || key === 'ArrowUp'))) {
      if (!isPopoverOpen(list)) activate(item);
      if (isPopoverOpen(list)) focusableMenuItems(list, styleOf).at(key === 'ArrowUp' ? -1 : 0)?.focus();
      return true;
    }
    if (!owner) return false;
    if (invoke) {
      activate(item);
      return true;
    }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      sideways(owner, item, forward ? 1 : -1);
      return true;
    }
    const items = focusableMenuItems(owner, styleOf), index = items.indexOf(item);
    if (index < 0) return false;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (!bar) items[(index + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    } else if (key === 'Home') items[0].focus();
    else if (key === 'End') items.at(-1).focus();
    else if (key.length === 1) search(owner, items, index, key);
    else return false;
    return true;
  }

  // Menus support a press, drag and release gesture. Opening on the press
  // leaves the click for the item actually picked on release.
  function press(node) {
    const item = itemAt(node);
    if (!item || item.hasAttribute('disabled')) return null;
    const root = menuRoot(item);
    if (!root) return null;
    const list = submenuList(item);
    if (list) popovers.invoke(list, item, 'show');
    return {item, root};
  }
  function pick(gesture, node, moving) {
    const item = itemAt(node);
    if (!item || item.hasAttribute('disabled') || menuRoot(item) !== gesture.root) return null;
    if (moving && item !== gesture.item && menuOwner(item) === gesture.root && gesture.root.localName === 'menubar') {
      const list = submenuList(item);
      if (list && !isPopoverOpen(list)) popovers.invoke(list, item, 'show');
    }
    return item;
  }

  return {key, press, pick, dispose};
}

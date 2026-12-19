import {clearCache} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {modalDialogs} from './modal-dialogs.js';

// Keep top-layer order separate from the DOM. Unlike modal dialogs, popovers
// leave the rest of the page interactive.
const stacks = new WeakMap();
const empty = Object.freeze([]);
function mode(node) {
  const value = node.getAttribute('popover')?.toLowerCase();
  if (value == null) return null;
  return !value || value === 'auto' ? 'auto' : value === 'hint' ? 'hint' : 'manual';
}
const shown = new WeakMap();
export function openPopovers(document) {
  const list = stacks.get(document);
  if (!list) return empty;
  for (let i = list.length - 1; i >= 0; i--) {
    const node = list[i];
    if (!node.isConnected || node.ownerDocument !== document || shown.get(node) !== mode(node)) {
      list.splice(i, 1);
      shown.delete(node);
    }
  }
  return list;
}
export function isPopoverOpen(node) {
  return shown.has(node) && openPopovers(node.ownerDocument).includes(node);
}
export function topLayer(document) {
  const dialogs = modalDialogs(document), popovers = openPopovers(document);
  return popovers.length ? dialogs.concat(popovers) : dialogs;
}

export function installPopovers({prototype, realm, receiver, nodeOf, DOMException, fire, enqueue}) {
  const pending = new WeakMap(), changing = new WeakSet();
  function sourceOf(options) {
    const source = options?.source ?? null;
    if (source !== null && nodeOf(source)?.nodeType !== 1)
      throw new realm.inputValueIntrinsics.TypeError('Expected an Element');
    return source;
  }
  function transition(node, open, source = null) {
    const kind = mode(node), document = node.ownerDocument;
    if (!kind) throw new DOMException('Element has no popover attribute', 'NotSupportedError');
    if (isPopoverOpen(node) === open) return open;
    if (!node.isConnected || (open && modalDialogs(document).includes(node)))
      throw new DOMException('Element cannot be shown as a popover', 'InvalidStateError');
    if (changing.has(node)) return !open;
    const oldState = open ? 'closed' : 'open', newState = open ? 'open' : 'closed';
    changing.add(node);
    try {
      if (!fire(node, 'beforetoggle', {oldState, newState, source, cancelable:open})) return !open;
      if (!node.isConnected || node.ownerDocument !== document || mode(node) !== kind) return isPopoverOpen(node);
      if (open && kind !== 'manual') {
        for (const other of [...openPopovers(document)].reverse()) {
          if (other.contains(node) || (source && other.contains(nodeOf(source)))) break;
          if (isPopoverOpen(other) && (shown.get(other) === 'hint' || kind === 'auto' && shown.get(other) === 'auto'))
            transition(other, false);
        }
      }
      const list = stacks.get(document) ?? [];
      if (open) {
        list.push(node);
        stacks.set(document, list);
        shown.set(node, kind);
      } else {
        const index = list.indexOf(node);
        if (index !== -1) list.splice(index, 1);
        shown.delete(node);
      }
      node[clearCache]();
      realm.hooks.touch(node, [':popover-open']);
      const change = {oldState:pending.get(node)?.oldState ?? oldState, newState, source};
      pending.set(node, change);
      enqueue(() => {
        if (pending.get(node) !== change) return;
        pending.delete(node);
        fire(node, 'toggle', change);
      });
      return open;
    } finally { changing.delete(node); }
  }
  const methods = {
    showPopover(options = undefined) { transition(receiver(this), true, sourceOf(options)); },
    hidePopover() { transition(receiver(this), false); },
    togglePopover(options = undefined) {
      const node = receiver(this);
      const force = options === null || typeof options === 'object' ? options?.force : options;
      return transition(node, force === undefined ? !isPopoverOpen(node) : Boolean(force), sourceOf(options));
    },
  };
  for (const [name, value] of Object.entries(methods))
    Object.defineProperty(prototype, name, {value, writable:true, configurable:true, enumerable:true});
  return function dismiss(document, target) {
    for (const node of [...openPopovers(document)].reverse()) {
      if (!isPopoverOpen(node)) continue;
      if (target && node.contains(target)) break;
      if (shown.get(node) === 'manual') continue;
      transition(node, false);
      if (!target) return true;
    }
    return false;
  };
}

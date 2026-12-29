import {clearCache,activeElement,disconnectedFromDocument} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {composedContains} from '../happy-dom/shadow-tree.js';
import {popoverChanges} from '../happy-dom/dom-attributes.js';
import {implicitAnchors} from '../layout/anchor-position.js';
import {enterTopLayer,compareTopLayer} from './top-layer.js';
import {fullscreenStack, isFullscreenElement} from './fullscreen-state.js';
import {modalDialogs} from './modal-dialogs.js';
import {ariaAssociatedElements} from '../happy-dom/aria-element-references.js';
import {resolveReference} from '../happy-dom/shadow-reference-target.js';
import {buttonCommand,commandTarget} from '../happy-dom/button-commands.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {submenuList} from '../happy-dom/menu-elements.js';
import {closeSelectPicker,selectPicker} from '../happy-dom/select-picker-state.js';

// Keep top-layer order separate from the DOM. Unlike modal dialogs, popovers
// leave the rest of the page interactive.
const stacks = new WeakMap();
const empty = Object.freeze([]);
function mode(node) {
  const value = node.getAttribute('popover')?.toLowerCase();
  if (value == null && node.localName === 'menulist' && node.namespaceURI === 'http://www.w3.org/1999/xhtml') return 'auto';
  if (value == null) return null;
  return !value || value === 'auto' ? 'auto' : value === 'hint' ? 'hint' : 'manual';
}
const shown = new WeakMap();
const invocations = new WeakMap();
// Showing is blocked until the outermost show/hide has finished. Hiding
// another popover (including from a focus handler) remains possible.
const transitionDepth = new WeakMap();

export function popoverTarget(control) {
  if (!control?.isConnected || !control.hasAttributeNS(null, 'popovertarget') || actuallyDisabled(control)) return null;
  if (control.localName === 'input' && !['button','image','reset','submit'].includes(control.type)) return null;
  if (control.type !== 'button' && control.form) return null;
  const target = resolveReference(ariaAssociatedElements(control, 'popovertarget', true));
  return target?.namespaceURI === 'http://www.w3.org/1999/xhtml' && mode(target) ? target : null;
}

export function invokePopover(control, clicked) {
  const target = popoverTarget(control);
  if (!target || control !== target && control.contains(target) && target.contains(clicked)) return;
  invocations.get(target.ownerDocument)?.(target, control);
}
export function openPopovers(document) {
  const list = stacks.get(document);
  if (!list) return empty;
  for (let i = list.length - 1; i >= 0; i--) {
    const node = list[i];
    if (!node.isConnected || node.ownerDocument !== document) {
      list.splice(i, 1);
      shown.delete(node);
      implicitAnchors.delete(node);
      popoverChanges.delete(node);
    }
  }
  return list;
}
export function isPopoverOpen(node) {
  return shown.has(node) && openPopovers(node.ownerDocument).includes(node);
}
export function topLayer(document) {
  const dialogs = modalDialogs(document), popovers = openPopovers(document);
  const fullscreen = fullscreenStack(document);
  const picker = selectPicker(document);
  if (picker) return dialogs.concat(popovers,fullscreen,picker).sort(compareTopLayer);
  if (!fullscreen.length && !popovers.length) return dialogs;
  if (!dialogs.length && !fullscreen.length) return popovers;
  if (!dialogs.length && !popovers.length) return fullscreen;
  return dialogs.concat(popovers, fullscreen).sort(compareTopLayer);
}

export function installPopovers({document, prototype, realm, receiver, nodeOf, DOMException, fire, enqueue, closeWatchers, focus, restoreFocus, hiding}) {
  const popoverToggles = new WeakMap(), dialogToggles = new WeakMap(), changing = new WeakSet();
  const previousFocus = new WeakMap();
  const removals = new WeakMap();
  function forget(node) {
    closeWatchers.unwatch(node);
    const list=stacks.get(document), index=list?.indexOf(node)??-1;
    if(index!==-1)list.splice(index,1);
    shown.delete(node);
    implicitAnchors.delete(node);
    popoverChanges.delete(node);
    removals.get(node)?.();
    removals.delete(node);
  }
  function watchRemoval(node) {
    // Re-insertion within the same task must not revive an open popover.
    // Like fullscreen, observe only top-layer nodes. Removal skips
    // beforetoggle, focus restoration and the normal closing transition.
    const own=Object.getOwnPropertyDescriptor(node,disconnectedFromDocument);
    const original=node[disconnectedFromDocument];
    Object.defineProperty(node,disconnectedFromDocument,{configurable:true,value(){
      forget(node);
      previousFocus.delete(node);
      return original.call(this);
    }});
    removals.set(node,()=>{
      if(own)Object.defineProperty(node,disconnectedFromDocument,own);
      else delete node[disconnectedFromDocument];
    });
  }
  const actions = {present:node=>node.ownerDocument===document && isPopoverOpen(node), close:node=>transition(node,false)};
  // A non-modal dialog may also be an open popover. Coalescing is per
  // feature, so changing one state must not cancel the other state's event.
  function queueToggle(node, open, source = null, pending = dialogToggles, previous = !open) {
    const change = {oldState:pending.get(node)?.oldState ?? (previous?'open':'closed'),newState:open?'open':'closed',source,
      composed:pending===popoverToggles&&source!=null};
    pending.set(node, change);
    enqueue(() => {
      if (pending.get(node) !== change) return;
      pending.delete(node);
      fire(node, 'toggle', change);
    });
  }
  function sourceOf(options) {
    const source = options?.source;
    if (source === undefined) return null;
    if (nodeOf(source)?.nodeType !== 1)
      throw new realm.inputValueIntrinsics.TypeError('Expected an Element');
    return source;
  }
  function attributeChanged(node) {
    const previous=shown.get(node);
    if (previous && previous!==mode(node) && isPopoverOpen(node))
      transition(node,false,null,previous);
  }
  function transition(node, open, source = null, previousKind = null) {
    const kind = previousKind ?? mode(node), document = node.ownerDocument;
    const depth = transitionDepth.get(document) ?? 0;
    if (open && depth) throw new DOMException('A popover is being shown or hidden', 'InvalidStateError');
    if (!kind) throw new DOMException('Element has no popover attribute', 'NotSupportedError');
    if (isPopoverOpen(node) === open) return open;
    if (open && (!node.isConnected || !realm.hooks.documentActive(document) ||
        isFullscreenElement(node) || modalDialogs(document).includes(node)))
      throw new DOMException('Element cannot be shown as a popover', 'InvalidStateError');
    if (changing.has(node)) return !open;
    const oldState = open ? 'closed' : 'open', newState = open ? 'open' : 'closed';
    transitionDepth.set(document,depth + 1);
    changing.add(node);
    try {
      // An auto/hint popover can have open descendants connected through
      // an invoker rather than through DOM ancestry. Close from the top.
      if (!open && kind !== 'manual') {
        for (const other of [...openPopovers(document)].reverse()) {
          if (other === node) break;
          if (isPopoverOpen(other) && shown.get(other) !== 'manual') transition(other, false);
        }
        if (!isPopoverOpen(node)) return false;
      }
      if (!fire(node, 'beforetoggle', {oldState, newState, source, cancelable:open,composed:source!=null})) return !open;
      if (!node.isConnected || node.ownerDocument !== document || open && mode(node) !== kind) return isPopoverOpen(node);
      if (open && kind !== 'manual') {
        if (kind === 'auto' && !selectPicker(document)?.select.contains(node)) closeSelectPicker(document);
        for (const other of [...openPopovers(document)].reverse()) {
          if (composedContains(other,node) || (source && composedContains(other,nodeOf(source)))) break;
          if (isPopoverOpen(other) && (shown.get(other) === 'hint' || kind === 'auto' && shown.get(other) === 'auto'))
            transition(other, false);
        }
        // Hiding a sibling runs author beforetoggle listeners synchronously.
        // They can disconnect this element or change its popover state.
        if (!node.isConnected || node.ownerDocument !== document || mode(node) !== kind)
          throw new DOMException('Popover changed while opening','InvalidStateError');
      }
      const list = stacks.get(document) ?? [];
      const trigger = node.localName === 'menulist' ? (open && source ? nodeOf(source) : implicitAnchors.get(node)) : null;
      if (open) {
        if (trigger && submenuList(trigger) === node) previousFocus.set(node, trigger);
        else if (kind !== 'manual' && !list.some(item=>shown.get(item)!=='manual'))
          previousFocus.set(node,document[activeElement]);
        enterTopLayer(node);
        list.push(node);
        stacks.set(document, list);
        shown.set(node, kind);
        if (source) implicitAnchors.set(node, nodeOf(source));
        popoverChanges.set(node,attributeChanged);
        watchRemoval(node);
        if (kind !== 'manual') closeWatchers.watch(node, actions);
      } else {
        hiding?.(node,!!previousKind||mode(node)!==kind);
        forget(node);
      }
      node[clearCache]();
      realm.hooks.touch(node, [':popover-open']);
      if (trigger && submenuList(trigger) === node) realm.hooks.touch(trigger, [':open']);
      if (open) {
        changing.delete(node);
        focus(node);
      }
      else {
        const previous=previousFocus.get(node);
        previousFocus.delete(node);
        if (previous?.isConnected && composedContains(node,document[activeElement]))
          restoreFocus(previous);
      }
      queueToggle(node,open,source,open && !isPopoverOpen(node) ? new WeakMap() : popoverToggles);
      return open;
    } finally {
      changing.delete(node);
      if (depth) transitionDepth.set(document,depth);
      else transitionDepth.delete(document);
    }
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
  function invoke(target, control, action = control.popoverTargetAction) {
    if (!target.isConnected || modalDialogs(document).includes(target)) return;
    const open = action === 'show' || action !== 'hide' && !isPopoverOpen(target);
    try { transition(target, open, realm.wrap(control)); }
    catch (error) { if (!(error instanceof DOMException)) throw error; }
  }
  invocations.set(document, invoke);
  function dismiss(target) {
    // A declarative invoker must see the existing open state when its
    // activation runs, or a toggle would always reopen a light-dismissed panel.
    const control=target?.closest?.('button,input,menuitem');
    const invoked=submenuList(control) ?? (control && buttonCommand(control).endsWith('-popover')
      ?commandTarget(control)??popoverTarget(control):popoverTarget(control));
    for (const node of [...openPopovers(document)].reverse()) {
      if (!isPopoverOpen(node)) continue;
      if (target && (composedContains(node,target) || node === invoked)) break;
      if (shown.get(node) === 'manual') continue;
      transition(node, false);
      if (!target) return true;
    }
    return false;
  }
  function hideForDialog(dialog) {
    if (!selectPicker(document)?.select.contains(dialog)) closeSelectPicker(document);
    for (const node of [...openPopovers(document)].reverse()) {
      if (node!==dialog && composedContains(node,dialog)) break;
      if (isPopoverOpen(node) && shown.get(node)!=='manual') transition(node,false);
    }
  }
  return {dismiss, fire, queueToggle, hideForDialog, invoke,
    dispose() {
      if (invocations.get(document) === invoke) invocations.delete(document);
      // Navigating an iframe does not disconnect the old document's
      // nodes. A retained reference can still hide its open popover.
    }};
}

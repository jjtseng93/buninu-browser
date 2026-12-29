import PointerEvent from '../../vendor/happy-dom/packages/happy-dom/src/event/events/PointerEvent.ts';
import {actuallyDisabled} from './form-disabled.js';
import {isFocusableTarget} from '../renderer/focus-target.js';
import {isEventTrusted, markEventTrusted} from './event-state.js';

const focusHandlers = new WeakMap(), forwarding = new WeakSet();
export function installLabelFocus(document, focus, pickSelect) {
  const handlers = {focus,pickSelect};
  focusHandlers.set(document, handlers);
  return () => { if (focusHandlers.get(document) === handlers) focusHandlers.delete(document); };
}

// Descendants of interactive content do not activate an enclosing label.
// Use the original event path even if a listener has moved the target.
export function activateLabel(label, path, event) {
  const control = label.control;
  if (!control || actuallyDisabled(control) || forwarding.has(label)) return;
  for (const {node} of path) {
    if (node === label) break;
    if (node === control || node.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        (node.localName === 'input' ? node.type !== 'hidden'
          : node.matches('a[href],audio[controls],button,details,embed,iframe,img[usemap],label,select,textarea,video[controls]')))
      return;
  }
  forwarding.add(label);
  try {
    const {focus,pickSelect} = focusHandlers.get(label.ownerDocument) ?? {};
    if (focus) focus(control, isEventTrusted(event) && event instanceof PointerEvent && !!event.pointerType);
    else if (isFocusableTarget(control)) control.focus();
    if (actuallyDisabled(control)) return;
    const pointer = event instanceof PointerEvent;
    const click = new PointerEvent('click', {
      bubbles:true, cancelable:true, composed:true,
      altKey:event.altKey, ctrlKey:event.ctrlKey, metaKey:event.metaKey, shiftKey:event.shiftKey,
      pointerId:pointer ? event.pointerId : -1, pointerType:event.pointerType,
      isPrimary:event.isPrimary, detail:pointer ? event.detail : 0,
      clientX:event.clientX, clientY:event.clientY, screenX:event.screenX, screenY:event.screenY,
    });
    control.dispatchEvent(isEventTrusted(event) ? markEventTrusted(click) : click);
    if (control.tagName === 'SELECT' && isEventTrusted(event) && !click.defaultPrevented) pickSelect?.(control);
  } finally { forwarding.delete(label); }
}

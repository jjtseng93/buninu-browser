import {containers, frameDocuments, implicitFrames, focusFrameContainer, restoreFrameFocus} from './frame-focus.js';
import './radio-groups.js';
import HTMLElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts';
import HTMLElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElementUtility.ts';
import HTMLInputElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElement.ts';
import HTMLButtonElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-button-element/HTMLButtonElement.ts';
import HTMLLabelElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-label-element/HTMLLabelElement.ts';
import FocusEvent from '../../vendor/happy-dom/packages/happy-dom/src/event/events/FocusEvent.ts';
import MouseEvent from '../../vendor/happy-dom/packages/happy-dom/src/event/events/MouseEvent.ts';
import Event from '../../vendor/happy-dom/packages/happy-dom/src/event/Event.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import { actuallyDisabled } from './form-disabled.js';
import { markEventTrusted } from './event-state.js';
import { activateFormControl } from './form-control-activation.js';
import { isInert } from './inert.js';

HTMLElementUtility.isInert = isInert;

const click = HTMLElement.prototype.click;
HTMLElement.prototype.click = function(...args) {
  if (!actuallyDisabled(this)) return click.apply(this, args);
};

// Script dispatchEvent still delivers events on disabled controls. Disabled
// submit/reset/label controls have no activation; checkbox/radio legacy
// pre-activation is distinct and still applies (also confirmed in Chromium).
const dispatchButton = HTMLButtonElement.prototype.dispatchEvent;
HTMLButtonElement.prototype.dispatchEvent = function(event) {
  if (event[S.type] !== 'click' || event[S.eventPhase] !== 0 || !(event instanceof MouseEvent))
    return dispatchButton.call(this, event);
  const result = HTMLElement.prototype.dispatchEvent.call(this, event);
  if (event[S.type] === 'click' && !event.defaultPrevented) activateFormControl(this);
  return result;
};
// Label forwarding runs once after the entire event path, in event-state.js.
delete HTMLLabelElement.prototype.dispatchEvent;
const dispatchInput = HTMLInputElement.prototype.dispatchEvent;
HTMLInputElement.prototype.dispatchEvent = function(event) {
  if (event[S.type] !== 'click' || event[S.eventPhase] !== 0 || !(event instanceof MouseEvent))
    return dispatchInput.call(this, event);
  if (this.type === 'radio') return dispatchInput.call(this, event);
  const checked = this.type === 'checkbox' ? this.checked : null, indeterminate = this.indeterminate;
  if (checked !== null) {
    this.checked = !checked;
    this.indeterminate = false;
  }
  const result = HTMLElement.prototype.dispatchEvent.call(this, event);
  if (event[S.type] !== 'click') return result;
  if (event.defaultPrevented) {
    if (checked !== null) { this.checked = checked; this.indeterminate = indeterminate; }
  } else if ((this.type === 'checkbox' || this.type === 'radio' && !checked) && this.isConnected) {
    for (const type of ['input', 'change']) this.dispatchEvent(markEventTrusted(new Event(type, {
      bubbles: true, composed: type === 'input',
    })));
  } else activateFormControl(this);
  return result;
};

// Focus changes the style before focus/blur listeners run. The renderer
// tracks old and new focus paths itself during the next style flush.
const focusObservers = new WeakMap();
export function observeFocusChange(document, callback) {
  if (callback) focusObservers.set(document, callback);
  else focusObservers.delete(document);
}

function sendFocusEvent(target, type, relatedTarget) {
  target.dispatchEvent(markEventTrusted(new FocusEvent(type, {
    relatedTarget, bubbles: type === 'focusin' || type === 'focusout', composed: true,
  })));
}

// Blurring clears activeElement but leaves the sequential navigation
// starting point in place. A detached node must not be kept alive by it.
const blurred = new WeakMap();
export function sequentialFocusStart(document) {
  const node = !document[S.activeElement] && blurred.get(document)?.deref();
  return node?.[S.isConnected] && node[S.ownerDocument]===document ? node : null;
}

HTMLElementUtility.blur = function(element, next = null) {
  const target = element[S.proxy] ?? element, document = target[S.ownerDocument];
  if (document[S.activeElement] !== target) return;
  const child = frameDocuments.get(target);
  if (child?.[S.activeElement]) {
    this.blur(child[S.activeElement]);
    if (document[S.activeElement] !== target || child[S.activeElement]) return;
  }
  if (!next) blurred.set(document,new WeakRef(target));
  document[S.activeElement] = null;
  document[S.clearCache]();
  focusObservers.get(document)?.();
  if (implicitFrames.delete(target)) return;
  sendFocusEvent(target, 'blur', next);
  sendFocusEvent(target, 'focusout', document[S.activeElement] ? null : next);
};

HTMLElementUtility.focus = function(element) {
  const target = element[S.proxy] ?? element, document = target[S.ownerDocument];
  let previous = document[S.activeElement];
  if (previous === target || !target[S.isConnected] || actuallyDisabled(target) || this.isInert(target)) return;
  const frame = containers.get(document);
  if (frame && (!focusFrameContainer(frame) || !target[S.isConnected] || document[S.activeElement] !== previous)) return;
  if (previous) {
    const implicit = implicitFrames.has(previous);
    this.blur(previous, target);
    if (implicit) previous = null;
    // Blur listeners can move focus or make the pending target ineligible.
    if (document[S.activeElement] || !target[S.isConnected] || target[S.ownerDocument] !== document ||
        actuallyDisabled(target) || this.isInert(target)) return;
  }
  restoreFrameFocus(document);
  blurred.delete(document);
  document[S.activeElement] = target;
  document[S.clearCache]();
  focusObservers.get(document)?.();
  sendFocusEvent(target, 'focus', previous);
  if (document[S.activeElement] === target) sendFocusEvent(target, 'focusin', previous);
};

// Focus fixup runs during rendering updates, after attribute/tree mutations.
// Do not add a document observer or retain a list of controls per document.
export function fixDisabledFocus(document) {
  const active = document[S.activeElement];
  if (!active || !actuallyDisabled(active)) return false;
  HTMLElementUtility.blur(active);
  return true;
}

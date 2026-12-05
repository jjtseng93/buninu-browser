import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import Event from '../../vendor/happy-dom/packages/happy-dom/src/event/Event.ts';
import MouseEvent from '../../vendor/happy-dom/packages/happy-dom/src/event/events/MouseEvent.ts';
import {activateSubmitOrReset} from './form-control-activation.js';
import {behaviorActivationTarget, submitBehaviorOf} from './element-behavior-state.js';
import EventTarget from '../../vendor/happy-dom/packages/happy-dom/src/event/EventTarget.ts';
import {retargetShadowNode} from './shadow-tree.js';

// State belongs to the underlying event, not a document's wrapper. A captured
// event can be passed between same-agent realms and redispatched elsewhere.
const trusted = new WeakSet();
const uninitialized = new WeakSet();
const exposedTargets = new WeakMap();

const lifecycleTargets = new WeakMap();
export function setLifecycleDocumentTarget(event, document) { lifecycleTargets.set(event, document); }

export function exposedEventTarget(event, related = false) {
  const state = exposedTargets.get(event), index = related ? 1 : 0;
  if (!state) {
    if (related) return event.relatedTarget ?? null;
    if (event.type === 'pageshow' || event.type === 'pagehide') return lifecycleTargets.get(event) ?? event.target;
    return event.target;
  }
  if (!event[S.dispatching]) return state.after[index];
  return state.listeners.get(event.currentTarget)?.[index] ?? null;
}

// Snapshot the same parent path that native dispatch uses, before listeners
// can move/remove its nodes. Keep raw dispatch targets untouched. Ordinary DOM
// events need neither a path traversal nor a map; only shadow boundaries do.
function snapshotTargets(target, event) {
  const related = event.relatedTarget ?? null;
  const root = target.getRootNode?.();
  if (!root?.host && !related?.getRootNode?.().host) return null;
  const listeners = new Map();
  let node = target;
  let adjusted;
  while (node) {
    adjusted = [retargetShadowNode(target, node), retargetShadowNode(related, node)];
    // Every parent in this tree sees the same adjusted targets. Record the
    // nodes now so moving a listener during dispatch cannot change its pair.
    for (;;) {
      listeners.set(node, adjusted);
      if (!node.parentNode) break;
      node = node.parentNode;
    }
    node = node.nodeType === 11 && event.composed ? node.host
      : node.nodeType === 9 && event.type !== 'load' ? node.defaultView : null;
  }
  const after = adjusted;
  // DOM dispatch clears targets if its final adjusted target still belongs to
  // a shadow tree (an uncomposed event never crossed that boundary).
  const clear = after.some(node => node?.getRootNode?.().host);
  return {listeners, after:clear ? [null, null] : after};
}

export function markEventTrusted(event) { trusted.add(event); return event; }
export function isEventTrusted(event) { return trusted.has(event); }
export function markEventUninitialized(event) { uninitialized.add(event); return event; }
export function isEventDispatching(event) { return event[S.dispatching]; }
export function initializeEvent(event) {
  trusted.delete(event);
  uninitialized.delete(event);
  lifecycleTargets.delete(event);
  event[S.target] = null;
  exposedTargets.delete(event);
}
export function dispatchScriptEvent(target, event, prepare) {
  // Reject reentrant/uninitialized dispatch before clearing trust. Internal
  // native propagation still uses its existing dispatch flag and listener path.
  if (isEventDispatching(event) || uninitialized.has(event)) {
    throw new DOMException('The event is already dispatching or is not initialized', 'InvalidStateError');
  }
  trusted.delete(event);
  lifecycleTargets.delete(event);
  // A reused load event must take the normal dispatch path, not Happy DOM's
  // special listener-only path for an internally forwarded document load.
  event[S.target] = null;
  prepare?.();
  return target.dispatchEvent(event);
}

// Native input/reset/click events need the same dispatch cleanup as synthetic
// events. Only wrap the outer dispatch: native propagation recursively calls
// dispatchEvent for each target while its dispatch flag is set. In particular,
// cleanup must finish before an element runs post-dispatch activation steps.
const nativeDispatch = EventTarget.prototype.dispatchEvent;
EventTarget.prototype.dispatchEvent = function(event) {
  if (!(event instanceof Event) || event[S.dispatching]) return nativeDispatch.call(this, event);
  const exposed = snapshotTargets(this[S.proxy] ?? this, event);
  if (exposed) exposedTargets.set(event, exposed);
  else exposedTargets.delete(event);
  try {
    if (event[S.propagationStopped] || event[S.immediatePropagationStopped]) {
      event[S.target] = this[S.proxy] ?? this;
      return !(event.cancelable && event.defaultPrevented);
    }
    // The click may target an icon inside a button. Select the activation
    // target before dispatch, but let any listener in the path cancel it.
    const activation = event.type === 'click' && event.bubbles && event instanceof MouseEvent
      && this.closest?.('button, a[href], input, select, textarea, label, summary');
    const behaviorTarget = event.type === 'click' && event instanceof MouseEvent
      ? behaviorActivationTarget(this, activation, event.bubbles, event.composed) : null;
    const result = nativeDispatch.call(this, event);
    if (behaviorTarget && !event.defaultPrevented) submitBehaviorOf(behaviorTarget)?.activate();
    if (!behaviorTarget && activation && activation !== this && activation.localName === 'button'
        && activation.namespaceURI === 'http://www.w3.org/1999/xhtml' && !event.defaultPrevented)
      activateSubmitOrReset(activation);
    return result;
  } finally {
    event[S.dispatching] = false;
    event[S.eventPhase] = 0;
    event[S.currentTarget] = null;
    event[S.propagationStopped] = false;
    event[S.immediatePropagationStopped] = false;
    if (exposed) exposed.listeners = null;
  }
};

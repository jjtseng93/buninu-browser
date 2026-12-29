import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import Event from '../../vendor/happy-dom/packages/happy-dom/src/event/Event.ts';
import MouseEvent from '../../vendor/happy-dom/packages/happy-dom/src/event/events/MouseEvent.ts';
import {activateFormControl} from './form-control-activation.js';
import {activateSummary} from './details-activation.js';
import {activateLabel} from './label-activation.js';
import {behaviorActivationTarget, submitBehaviorOf} from './element-behavior-state.js';
import EventTarget from '../../vendor/happy-dom/packages/happy-dom/src/event/EventTarget.ts';
import {beginEventPath,clearEventPath,eventTreeRoot} from './event-path.js';
import {activateMenuItem,isMenuItem} from './menu-elements.js';

// State belongs to the underlying event, not a document's wrapper. A captured
// event can be passed between same-agent realms and redispatched elsewhere.
const trusted = new WeakSet();
const eventTimings = new WeakMap();

// Observe the outer native dispatch, including label-forwarded clicks and
// events from native editing. Author dispatch clears trust before this path.
export function installEventTiming(document, timing) {
  eventTimings.set(document, timing);
  return () => { if (eventTimings.get(document) === timing) eventTimings.delete(document); };
}
const uninitialized = new WeakSet();
const exposedTargets = new WeakMap();
export function invocationInShadowTree(event) {
  return exposedTargets.get(event)?.listeners.get(event.currentTarget)?.[2] === true;
}

const lifecycleTargets = new WeakMap();
export function setLifecycleDocumentTarget(event, document) { lifecycleTargets.set(event, document); }

export function exposedEventTarget(event, related = false) {
  const state = exposedTargets.get(event), index = related ? 1 : 0;
  if (!state) {
    if (related) return event.relatedTarget ?? null;
    if (event.type === 'load' || event.type === 'pageshow' || event.type === 'pagehide') return lifecycleTargets.get(event) ?? event.target;
    return event.target;
  }
  if (!event[S.dispatching]) return state.after[index];
  return state.listeners.get(event.currentTarget)?.[index] ?? null;
}

// Snapshot the same parent path that native dispatch uses, before listeners
// can move/remove its nodes. Keep raw dispatch targets untouched. Ordinary DOM
// events need no extra target map; only shadow boundaries do.
function snapshotTargets(target, event, path) {
  // Suppressed dispatch never invokes a listener or changes relatedTarget.
  if (!path.length) return null;
  const related = event.relatedTarget ?? null;
  if (!path.slotted && !eventTreeRoot(target)?.[S.host] && !eventTreeRoot(related)?.[S.host]) return null;
  const listeners = new Map();
  for(const entry of path)listeners.set(entry.node,[entry.target,entry.related,Boolean(eventTreeRoot(entry.node)?.[S.host])]);
  const last=path.at(-1),after=last?[last.target,last.related]:[null,null];
  // DOM dispatch clears targets if its final adjusted target still belongs to
  // a shadow tree (an uncomposed event never crossed that boundary).
  const clear = after.some(node => eventTreeRoot(node)?.[S.host]);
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

function hasActiveListener(options,type) {
  return options.bubbling.get(type)?.some(active)||options.capturing.get(type)?.some(active);
}
const active=option=>!option.passive;
function canBlockScroll(path,wheel) {
  for(const {node} of path){
    const options=node[S.listenerOptions];
    if(options&&(wheel
      ?hasActiveListener(options,'wheel')||hasActiveListener(options,'mousewheel')
      :hasActiveListener(options,'touchstart')||hasActiveListener(options,'touchmove')))return true;
  }
  return false;
}
function legacyWheelTarget(target) {
  const {bubbling,capturing}=target[S.listeners];
  return !bubbling.get('wheel')?.length&&!capturing.get('wheel')?.length&&
    (bubbling.get('mousewheel')?.length||capturing.get('mousewheel')?.length);
}

// Native input/reset/click events need the same dispatch cleanup as synthetic
// events. Only wrap the outer dispatch: native propagation recursively calls
// dispatchEvent for each target while its dispatch flag is set. In particular,
// cleanup must finish before an element runs post-dispatch activation steps.
const nativeDispatch = EventTarget.prototype.dispatchEvent;
EventTarget.prototype.dispatchEvent = function(event) {
  if (!(event instanceof Event)) return nativeDispatch.call(this,event);
  if(event[S.dispatching]){
    // Legacy wheel delivery is selected separately for each currentTarget.
    // Restore the same event before the next hop and after propagation.
    if(event[S.type]==='wheel'&&trusted.has(event)&&legacyWheelTarget(this)){
      event[S.type]='mousewheel';
      try{return nativeDispatch.call(this,event);}
      finally{event[S.type]='wheel';}
    }
    return nativeDispatch.call(this,event);
  }
  const path=beginEventPath(event,this[S.proxy] ?? this);
  const exposed = snapshotTargets(this[S.proxy] ?? this, event, path);
  if (exposed) exposedTargets.set(event, exposed);
  else exposedTargets.delete(event);
  let timing, entry;
  try {
    if(!path.length)return !(event.cancelable&&event.defaultPrevented);
    if (event[S.propagationStopped] || event[S.immediatePropagationStopped]) {
      event[S.target] = this[S.proxy] ?? this;
      return !(event.cancelable && event.defaultPrevented);
    }
    const type=event[S.type];
    if((type==='wheel'||type==='touchstart'||type==='touchmove')&&event[S.cancelable]&&trusted.has(event))
      event[S.cancelable]=canBlockScroll(path,type==='wheel');
    if (trusted.has(event)) {
      timing = eventTimings.get(this[S.ownerDocument] ?? this);
      entry = timing?.begin(event);
    }
    // The click may target an icon inside a button. Select the activation
    // target before dispatch, but let any listener in the path cancel it.
    const click = event.type === 'click' && event instanceof MouseEvent;
    let activation = click && event.bubbles
      && this.closest?.('button, a[href], input, select, textarea, label, summary, menuitem, menuitemcheckbox, menuitemradio');
    if (activation?.localName === 'summary' && activation !== this) {
      // Interactive content has its own default action inside a summary.
      const embedded=this.closest('audio[controls],video[controls],img[usemap],object[usemap],embed,iframe');
      if(embedded&&activation.contains(embedded))activation=null;
    }
    if (activation?.localName === 'input' && activation.type === 'hidden')
      activation = activation.parentElement?.closest('button, a[href], label, summary');
    if (activation?.localName === 'label' && !activation.control)
      activation = activation.parentElement?.closest('button, a[href], summary') ?? activation;
    const behaviorTarget = click
      ? behaviorActivationTarget(this, activation, event.bubbles, event.composed) : null;
    const control = click && !event.bubbles ? this : activation;
    const result = nativeDispatch.call(this, event);
    if (!behaviorTarget && control?.localName === 'label' &&
        control.namespaceURI === 'http://www.w3.org/1999/xhtml' && !event.defaultPrevented)
      activateLabel(control, path, event);
    if (!behaviorTarget && control && control.tagName === 'SUMMARY' && !event.defaultPrevented)
      activateSummary(control);
    if (!behaviorTarget && isMenuItem(control) && !event.defaultPrevented)
      activateMenuItem(control);
    if (behaviorTarget && !event.defaultPrevented) submitBehaviorOf(behaviorTarget)?.activate();
    if (!behaviorTarget && activation && activation !== this && activation.localName === 'button'
        && activation.namespaceURI === 'http://www.w3.org/1999/xhtml' && !event.defaultPrevented)
      activateFormControl(activation, this);
    return result;
  } finally {
    clearEventPath(event);
    event[S.dispatching] = false;
    event[S.eventPhase] = 0;
    event[S.currentTarget] = null;
    event[S.propagationStopped] = false;
    event[S.immediatePropagationStopped] = false;
    if (exposed) exposed.listeners = null;
    if (entry) timing.end(entry, exposedEventTarget(event));
  }
};

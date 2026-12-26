import {clearCache, disconnectedFromDocument} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {delegatedFeatureAllowed} from './feature-policy.js';
import {fullscreenDocuments, fullscreenElement, fullscreenStack, fullscreenFlags, discardPresentation} from './fullscreen-state.js';
import {isPopoverOpen} from './popovers.js';
import {encodingString} from './encoding-string.js';
import {enterTopLayer} from './top-layer.js';

const html = 'http://www.w3.org/1999/xhtml';
const canPresent = node => node.namespaceURI === html && node.localName !== 'dialog'
  || node.namespaceURI === 'http://www.w3.org/2000/svg' && node.localName === 'svg'
  || node.namespaceURI === 'http://www.w3.org/1998/Math/MathML' && node.localName === 'math';

// The output surface is the browser viewport. Page code cannot resize the
// host window, hide shell controls or intercept the shell's escape path.
export function installFullscreen({document, window, elementPrototype, documentPrototype, realm, nodeOf,
  frame, activation, popovers, enqueue, scheduleFrame, permissions, prepareInlineEvent,
  scheduleHold, cancelHold}) {
  const stack = [], pending = new Map(), removals = new WeakMap();
  const directFrames = new WeakSet(), children = new Map(), locks = new WeakSet();
  let hold = null;
  function release() {
    if (hold !== null) cancelHold(hold);
    hold = null;
  }
  const current = () => stack.at(-1);
  const active = () => realm.hooks.documentActive(document);
  const enabled = () => active() && delegatedFeatureAllowed(frame, 'fullscreen');
  const ready = node => node.ownerDocument === document && node.isConnected && enabled() && !isPopoverOpen(node);
  const parent = () => fullscreenDocuments.get(frame?.container?.()?.ownerDocument);
  const state = {stack, enabled, request, exit, promote, leave, children, directFrames, parent, frame, pressEscape, flush};
  fullscreenDocuments.set(document, state);

  function change(node, type = 'fullscreenchange') {
    // Pending fullscreen events form an ordered set of (type, target).
    let targets = pending.get(type);
    if (!targets) pending.set(type, targets = new Set());
    if (!targets.has(node)) {
      targets.add(node);
      events.push({type, node});
      if (events.length === 1) scheduleFrame();
    }
  }
  const operations = new Set();
  function queueOperation(task, cancel) {
    operations.add(cancel);
    enqueue(() => { if (operations.delete(cancel)) task(); });
  }
  const events = [];
  function flush() {
    if (!events.length) return;
    // Separate local frame schedulers still deliver pending fullscreen
    // events in document tree order, before animation frame callbacks.
    parent()?.flush();
    pending.clear();
    for (const {type,node} of events.splice(0)) {
      const target = node.isConnected && node.ownerDocument === document ? node : document;
      const event = new window.Event(type, {bubbles:true, composed:true});
      prepareInlineEvent(target, type);
      realm.markTrusted(event);
      target.dispatchEvent(event);
    }
  }
  function invalidate(node) {
    node[clearCache]();
    realm.hooks.touch(node, [':fullscreen', ':modal']);
  }
  function remove(node) {
    const i = stack.indexOf(node);
    if (i < 0) return;
    if (node === current()) release();
    locks.delete(node);
    stack.splice(i, 1);
    fullscreenFlags.delete(node);
    directFrames.delete(node);
    const restore = removals.get(node);
    if (restore) restore();
    removals.delete(node);
    invalidate(node);
  }
  function promote(node, direct) {
    if (node === current()) return;
    release();
    popovers.hideForDialog(node);
    if (stack.includes(node)) remove(node);
    stack.push(node);
    fullscreenFlags.add(node);
    enterTopLayer(node);
    if (direct && node.localName === 'iframe') directFrames.add(node);
    // Removal and reinsertion within a single task must still clear the
    // fullscreen flag. Only install this hook on a presented element.
    const own = Object.getOwnPropertyDescriptor(node, disconnectedFromDocument);
    const original = node[disconnectedFromDocument];
    Object.defineProperty(node, disconnectedFromDocument, {configurable:true, value() {
      try {
        if (current() !== node) remove(node);
        else {
          // The disconnected element loses its flag synchronously. Exiting
          // the previous fullscreen element is a separate step.
          const previous = stack.at(-2);
          leave(false);
          if (previous && current() === previous) enqueue(() => {
            if (current() === previous) leave(false);
          });
        }
      } finally { original.call(this); }
    }});
    removals.set(node, () => {
      if (own) Object.defineProperty(node, disconnectedFromDocument, own);
      else delete node[disconnectedFromDocument];
    });
    invalidate(node);
    change(node);
  }
  function request(node, lock, resolve, reject, TypeError) {
    if (!active()) return reject(new TypeError('Document is not fully active'));
    const allowed = canPresent(node) && ready(node) &&
      (activation.consume() || permissions?.permission('fullscreen') === 'granted');
    queueOperation(() => {
      if (!allowed || !ready(node)) {
        change(node, 'fullscreenerror');
        return reject(new TypeError('Fullscreen request denied'));
      }
      promote(node, true);
      if (lock === 'browser') locks.add(node);
      else locks.delete(node);
      for (let child = state, owner; (owner = child.parent()); child = owner) {
        const container = child.frame.container();
        owner.children.set(container, child);
        owner.promote(container, false);
      }
      resolve();
    }, () => reject(new TypeError('Document is no longer active')));
  }
  function leave(all, propagate = true) {
    const top = current();
    if (!top) return;
    for (const [container, child] of children) {
      if (container.isConnected) child.leave(true, false);
    }
    children.clear();
    change(top);
    if (all) while (stack.length) remove(current());
    else remove(top);
    if (!stack.length && propagate) {
      const owner = parent(), container = frame?.container?.();
      if (owner && owner.children.get(container) === state) {
        owner.children.delete(container);
        if (owner.stack.at(-1) === container && !owner.directFrames.has(container)) owner.leave(all);
      }
    }
  }
  function exit(resolve, reject, TypeError) {
    if (!active() || !current()) return reject(new TypeError('Document not active in fullscreen'));
    queueOperation(() => {
      leave(false);
      resolve();
    }, resolve);
  }
  function invoke(receiver, options, exiting) {
    const {Promise, TypeError} = realm.inputValueIntrinsics;
    return new Promise((resolve, reject) => {
      const node = nodeOf(receiver);
      if (node?.nodeType !== (exiting ? 9 : 1)) throw new TypeError('Illegal invocation');
      let lock = 'none';
      const string = value => encodingString(value, (_name, message) => new TypeError(message));
      if (!exiting && options != null) {
        if (typeof options !== 'object' && typeof options !== 'function') throw new TypeError('Expected FullscreenOptions');
        const mode = options.keyboardLock;
        if (mode !== undefined) lock = string(mode);
        if (lock !== 'none' && lock !== 'browser') throw new TypeError('Invalid keyboardLock');
        const ui = options.navigationUI;
        if (ui !== undefined && !['auto','hide','show'].includes(string(ui))) throw new TypeError('Invalid navigationUI');
        if (options.screen != null) throw new TypeError('Expected a ScreenDetailed object');
      }
      const owner = fullscreenDocuments.get(exiting ? node : node.ownerDocument);
      if (!owner) throw new TypeError('Document is not fully active');
      if (exiting) owner.exit(resolve, reject, TypeError);
      else owner.request(node, lock, resolve, reject, TypeError);
    });
  }
  function property(prototype, key, shadow = false) {
    function check(receiver) {
      const node = nodeOf(receiver);
      if (shadow ? !node?.host || node.nodeType !== 11 : node?.nodeType !== 9)
        throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return node;
    }
    const descriptor = Object.getOwnPropertyDescriptor({
      get [key]() {
        const node = check(this);
        if (key.endsWith('Enabled')) return fullscreenDocuments.get(node)?.enabled() ?? false;
        if (!key.endsWith('Element')) return fullscreenStack(node).length > 0;
        const element = fullscreenElement(node);
        return element ? realm.wrap(element) : null;
      },
      set [key](value) { check(this); },
    }, key);
    if (key.startsWith('webkit')) delete descriptor.set;
    Object.defineProperty(prototype, key, descriptor);
  }
  for (const key of ['fullscreenEnabled','fullscreen','fullscreenElement','webkitFullscreenEnabled',
    'webkitIsFullScreen','webkitFullscreenElement','webkitCurrentFullScreenElement']) property(documentPrototype, key);
  property(realm.shadowRootPrototype, 'fullscreenElement', true);
  Object.defineProperties(elementPrototype, Object.getOwnPropertyDescriptors({
    requestFullscreen(options = {}) { return invoke(this, options, false); },
  }));
  Object.defineProperties(documentPrototype, Object.getOwnPropertyDescriptors({
    exitFullscreen() { return invoke(this, null, true); },
    webkitExitFullscreen() { legacyExit(this); },
    webkitCancelFullScreen() { legacyExit(this); },
  }));
  function legacyExit(receiver) {
    const node = nodeOf(receiver);
    if (node?.nodeType !== 9) throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
    const owner = fullscreenDocuments.get(node);
    if (owner?.stack.length) enqueue(() => owner.leave(false));
  }
  function pressEscape(phase) {
    if (!current()) return false;
    const child = children.get(current());
    if (child?.stack.length) return child.pressEscape(phase);
    if (phase === 'keyup') { release(); return true; }
    function exitAll() {
      let owner = state;
      while (owner.parent()?.stack.length) owner = owner.parent();
      owner.leave(true);
    }
    // A held Escape remains an engine-level exit even when the page locks
    // browser shortcuts or cancels the key event. Repeats never reset it.
    if (!locks.has(current())) exitAll();
    else if (phase === 'keydown' && hold === null) hold = scheduleHold(exitAll);
    return true;
  }
  return {
    flush,
    escape(phase) {
      let owner = state;
      while (owner.parent()?.stack.length) owner = owner.parent();
      return owner.pressEscape(phase);
    },
    dispose() {
      // A still-live caller may be awaiting the removed frame's promise.
      for (const cancel of operations) cancel();
      operations.clear();
      release();
      // An already removed frame is outside the tree of documents to
      // unfullscreen. Keep the inactive document's last observable element,
      // without retaining its realm or running further tasks.
      if (frame?.container?.()?.isConnected === false) discardPresentation(document, stack);
      leave(true);
      events.length = 0;
      pending.clear();
      if (fullscreenDocuments.get(document) === state) fullscreenDocuments.delete(document);
    },
  };
}


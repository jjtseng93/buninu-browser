import {isAbortSignal, signalAborted, addAbortAlgorithm} from './abort-signal-state.js';

const records = new WeakMap();

// HTML close watchers share one stack per Window. Multiple registrations
// without a fresh user gesture can be dismissed with a single Escape.
export function createCloseWatchers({activation, active, targets, event, DOMException, typeError}) {
  const groups = [], elements = new WeakMap(), elementRecords = new Set();
  let allowed = 1, nextActivationAllowsGroup = true;
  function activate() {
    if (nextActivationAllowsGroup) allowed++;
    nextActivationAllowsGroup = false;
  }
  function prune() {
    for (const record of elementRecords) if (!record.present()) record.destroy();
  }
  function establish(actions, signal) {
    if (signal && signalAborted(signal)) return null;
    prune();
    if (groups.length < allowed) groups.push(new Set());
    let group = groups.at(-1), running = false, unlink;
    nextActivationAllowsGroup = true;
    const record = {
      present:actions.present,
      destroy() {
        if (!group) return;
        group.delete(record);
        if (!group.size) groups.splice(groups.indexOf(group), 1);
        group = null;
        unlink?.();
        unlink = null;
        if (actions.present) elementRecords.delete(record);
      },
      close(value, force = false) {
        if (!group || !active() || !enabled(force)) return;
        record.destroy();
        actions.close(value);
      },
      request(user = false, value) {
        if (!group || running || !active() || !enabled(!user)) return true;
        const canPrevent = !user || groups.length < allowed && activation.hasHistoryAction;
        running = true;
        let proceed;
        try { proceed = actions.cancel?.(canPrevent); }
        finally { running = false; }
        if (proceed === false) {
          activation.consumeHistoryAction();
          return false;
        }
        record.close(value, !user);
        return true;
      },
    };
    function enabled(force) {
      return (!actions.present || actions.present()) && (force || !actions.enabled || actions.enabled());
    }
    group.add(record);
    if (signal) unlink = addAbortAlgorithm(signal, record.destroy);
    return record;
  }
  function process() {
    prune();
    const last = groups.at(-1);
    // Neither a watcher registered by oncancel nor one removed by another
    // watcher's handler should receive this close request.
    if (last) for (const record of [...last].reverse()) if (!record.request(true)) break;
    if (allowed > 1) allowed--;
  }
  function watch(node, actions) {
    unwatch(node);
    const ref = new WeakRef(node);
    const record = establish({
      present:() => Boolean(ref.deref() && actions.present(ref.deref())),
      enabled:actions.enabled && (() => actions.enabled(ref.deref())),
      cancel:actions.cancel && (cancelable => actions.cancel(ref.deref(), cancelable)),
      close:value => actions.close(ref.deref(), value),
    });
    elements.set(node, record);
    elementRecords.add(record);
  }
  function unwatch(node) {
    elements.get(node)?.destroy();
    elements.delete(node);
  }
  function dispose() {
    for (const group of [...groups]) for (const record of group) record.destroy();
  }
  function lookup(target) {
    if (!records.has(target)) throw typeError('Illegal invocation');
    return records.get(target);
  }
  class CloseWatcher extends targets.EventTarget {
    constructor(options = undefined) {
      super();
      if (options != null && typeof options !== 'object' && typeof options !== 'function')
        throw typeError('Expected CloseWatcherOptions');
      const signal = options?.signal;
      if (signal !== undefined && !isAbortSignal(signal)) throw typeError('Expected an AbortSignal');
      if (!active()) throw new DOMException('Document is not fully active', 'InvalidStateError');
      records.set(this, establish({
        cancel:cancelable => targets.dispatchTrusted(this, event('cancel', {cancelable})),
        close:() => targets.dispatchTrusted(this, event('close')),
      }, signal));
    }
    requestClose() { lookup(this)?.request(); }
    close() { lookup(this)?.close(); }
    destroy() { lookup(this)?.destroy(); }
  }
  for (const name of ['requestClose', 'close', 'destroy'])
    Object.defineProperty(CloseWatcher.prototype, name, {enumerable:true});
  for (const type of ['cancel', 'close']) targets.defineHandler(CloseWatcher.prototype, type, lookup);
  Object.defineProperty(CloseWatcher.prototype, Symbol.toStringTag, {value:'CloseWatcher', configurable:true});
  return {CloseWatcher, activate, process, dispose, watch, unwatch,
    watching:node => elementRecords.has(elements.get(node)),
    request(node, value) { elements.get(node)?.request(false, value); }};
}

import {enqueueCustomElementCallback, withCustomElementReactions} from '../happy-dom/node-replace-all.js';
import {encodingString} from './encoding-string.js';

// Both custom element definition sequences use Web IDL sequence<DOMString>.
// Read the iterator once and close it if conversion of an item fails.
export function definitionStringSequence(value, typeError) {
  if (value === undefined) return;
  const result = [];
  const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
  if (!object(value)) throw typeError('Expected a sequence');
  const method = value[Symbol.iterator];
  if (typeof method !== 'function') throw typeError('Expected an iterable');
  const iterator = Reflect.apply(method, value, []);
  if (!object(iterator)) throw typeError('Iterator must be an object');
  const next = iterator.next;
  if (typeof next !== 'function') throw typeError('Iterator next must be callable');
  while (true) {
    const step = Reflect.apply(next, iterator, []);
    if (!object(step)) throw typeError('Iterator result must be an object');
    if (step.done) break;
    const item = step.value;
    try { result.push(encodingString(item, (_name,message) => typeError(message))); }
    catch (error) {
      try { const close = iterator.return; if (typeof close === 'function') Reflect.apply(close, iterator, []); } catch {}
      throw error;
    }
  }
  return result;
}

/** Snapshot observations and connection before an in-place upgrade. Happy DOM
 * notifies the adapter of a connection after construction based on the final
 * tree. HTML queues that reaction based on the original tree instead. */
export function installUpgradeReactions(Adapter, connect, callback, observed, realm, callPage) {
  const observedNames = new Set(observed);
  const changed = function(name, oldValue, newValue, namespace = null) {
    callPage(callback, realm.wrap(this), [name, oldValue, newValue, namespace]);
  };
  if (observedNames.size) {
    Object.defineProperty(Adapter, "observedAttributes", {value: observed});
    Object.defineProperty(Adapter.prototype, "attributeChangedCallback", {
      value: changed, configurable: true, writable: true,
    });
  }
  const connected = function() { callPage(connect, realm.wrap(this), []); };
  const pending = new WeakMap();
  function deliver(element, initial, wasConnected) {
    // Share the normal per-element queue. A nested attribute write drains
    // remaining reactions before returning, while reflection guards are set.
    withCustomElementReactions(() => {
      for (const args of initial)
        enqueueCustomElementCallback(element, realm.window, changed, 'attributeChangedCallback', args);
      if (wasConnected) enqueueCustomElementCallback(element, realm.window, connected, 'connectedCallback');
    });
  }
  if (connect) Adapter.prototype.connectedCallback = function() {
    const upgrade = pending.get(this);
    if (!upgrade) return connected.call(this);
    pending.delete(this);
    deliver(this, upgrade.initial, upgrade.wasConnected);
  };
  return element => {
    const wasConnected = !!connect && element.isConnected;
    const initial = [];
    if (observedNames.size && element.hasAttributes()) {
      for (const attribute of element.attributes) {
        if (observedNames.has(attribute.localName))
          initial.push([attribute.localName, null, attribute.value, attribute.namespaceURI]);
      }
    }
    // Commit only after successful construction. When the host will issue
    // its own connection, fold it into the original queue exactly once.
    return () => {
      if (connect && element.isConnected) {
        if (initial.length || !wasConnected) pending.set(element, {initial, wasConnected});
      } else if (initial.length || wasConnected) deliver(element, initial, wasConnected);
    };
  };
}

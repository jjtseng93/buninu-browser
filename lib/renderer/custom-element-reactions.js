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

/** Bridge attribute reactions from the host DOM into the page's realm.
 * Capture the callback and observed names at registration, as browsers do.
 */
export function installAttributeReactions(Adapter, callback, observed, realm, callPage) {
  const pending = new WeakMap();
  Object.defineProperty(Adapter, "observedAttributes", {value: observed});
  Object.defineProperty(Adapter.prototype, "attributeChangedCallback", {
    value(name, oldValue, newValue, namespace = null) {
      const args = [name, oldValue, newValue, namespace];
      const reactions = pending.get(this);
      if (reactions) reactions.push(args);
      else callPage(callback, realm.wrap(this), args);
    },
    configurable: true,
    writable: true,
  });
  const observedNames = new Set(Adapter.observedAttributes);
  // The host DOM upgrades existing elements in place, but does not enqueue
  // their initial attribute callbacks. Capture values before construction:
  // those reactions run after the constructor and before connectedCallback.
  return (element) => {
    const reactions = [];
    if (element.hasAttributes()) {
      for (const attribute of element.attributes) {
        if (observedNames.has(attribute.localName))
          reactions.push([attribute.localName, null, attribute.value, attribute.namespaceURI]);
      }
    }
    pending.set(element, reactions);
    return {
      finish() {
        try {
          // Attribute writes by the constructor or earlier callbacks append
          // to this element's queue, after the captured initial reactions.
          for (let index = 0; index < reactions.length; index++) callPage(callback, realm.wrap(element), reactions[index]);
        } finally { pending.delete(element); }
      },
      cancel() { pending.delete(element); },
    };
  };
}

import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {containers} from '../happy-dom/frame-focus.js';
import {delegatedFocusTarget} from './focus-delegation.js';
import {isFocusableTarget} from './focus-target.js';

// The initial DOM is built before the realm is installed. Record connections,
// not attribute writes or tree order at the time focus finally moves.
const lists = new WeakMap(), processed = new WeakSet();
const connect = Element.prototype[S.connectedToDocument];
const disconnect = Element.prototype[S.disconnectedFromDocument];
Element.prototype[S.connectedToDocument] = function() {
  if (this.hasAttributeNS(null, 'autofocus') &&
      (this[S.namespaceURI] === 'http://www.w3.org/1999/xhtml' || this[S.namespaceURI] === 'http://www.w3.org/2000/svg'
        || this[S.namespaceURI] === 'http://www.w3.org/1998/Math/MathML')) {
    const doc = this[S.ownerDocument], list = lists.get(doc);
    if (!processed.has(doc)) {
      const node = this[S.proxy] ?? this;
      if (list) {
        list.nodes.add(node);
        list.request?.();
      } else lists.set(doc, {nodes:new Set([node])});
    }
  }
  return connect.call(this);
};
Element.prototype[S.disconnectedFromDocument] = function() {
  lists.get(this[S.ownerDocument])?.nodes.delete(this[S.proxy] ?? this);
  return disconnect.call(this);
};

function hasTarget(doc) {
  const hash = doc.location?.hash;
  if (!hash) return false;
  let id = hash.slice(1);
  try { id = decodeURIComponent(id); } catch {}
  return !!id && (doc.getElementById(id) || [...doc.getElementsByName(id)].some(e => e.localName === 'a'));
}

export function installAutofocus({document, eligible, style, focus, requestFrame}) {
  const list = lists.get(document) ?? {nodes:new Set()};
  lists.set(document, list);
  let ready = false, pending = false;
  function request() {
    if (!pending && ready && list.nodes.size) {
      pending = true;
      requestFrame();
    }
  }
  list.request = request;
  function flush() {
    if (!pending) return;
    pending = false;
    if (!list.nodes.size) return;
    if (!eligible()) { list.nodes.clear(); return; }
    let top = document;
    while (containers.has(top)) top = containers.get(top).ownerDocument;
    if (processed.has(top) || top[S.activeElement] || hasTarget(top)) {
      list.nodes.clear();
      processed.add(top);
      return;
    }
    for (let doc = document; doc !== top; doc = containers.get(doc).ownerDocument) {
      if (hasTarget(doc)) { list.nodes.clear(); return; }
    }
    for (const node of list.nodes) {
      list.nodes.delete(node);
      if (!node.isConnected || node.ownerDocument !== document) continue;
      // Dialogs and popovers have their own focusing steps when shown.
      if (node.closest('dialog,[popover]')) continue;
      const target = delegatedFocusTarget(node, style);
      if (!isFocusableTarget(target, style)) continue;
      list.nodes.clear();
      processed.add(top);
      focus(target);
      return;
    }
  }
  return {
    start() { ready = true; request(); },
    complete() {
      if (!eligible()) return;
      let top = document;
      while (containers.has(top)) top = containers.get(top).ownerDocument;
      lists.get(top)?.nodes.clear();
      processed.add(top);
    },
    flush,
    dispose() {
      pending = ready = false;
      list.nodes.clear();
      if (lists.get(document) === list) lists.delete(document);
    },
  };
}

import {detachFrameFocus} from './frame-focus.js';
import HTMLIFrameElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-iframe-element/HTMLIFrameElement.ts';
import HTMLObjectElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-object-element/HTMLObjectElement.ts';
import HTMLEmbedElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-embed-element/HTMLEmbedElement.ts';
import * as PropertySymbol from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// The renderer, rather than the inert parser's iframe loader, owns these
// browsing contexts. HTML removes a context during DOM removal, not at the
// next paint or MutationObserver checkpoint. This also catches a removed
// ancestor/shadow host and remove+reinsert within the same script task.
const disconnectors = new WeakMap();

// Collect only actual connections in a live document. Dispatch after the DOM
// operation finishes, when all siblings in a fragment have been inserted.
const connections = new WeakMap();
export function pendingFrameInsertions(document) {
  const pending = new Set();
  connections.set(document, pending);
  return pending;
}
const iframe = HTMLIFrameElement.prototype;
const connected = iframe[PropertySymbol.connectedToDocument];
iframe[PropertySymbol.connectedToDocument] = function() {
  connected.call(this);
  connections.get(this[PropertySymbol.ownerDocument])?.add(this);
};

// Track actual source mutations separately from resolved URLs. Setting
// src="about:blank" on the initial blank frame, or setting src to itself,
// must replace the document. Ordinary relayout must never navigate again.
const sourceRevisions = new WeakMap();
export const frameSourceRevision = element => sourceRevisions.get(element) ?? 0;
for (const key of [PropertySymbol.onSetAttribute, PropertySymbol.onRemoveAttribute]) {
  const original = HTMLIFrameElement.prototype[key];
  HTMLIFrameElement.prototype[key] = function(attribute, previous) {
    const name = attribute[PropertySymbol.localName];
    if (!attribute[PropertySymbol.namespaceURI] && disconnectors.has(this) &&
        (name === 'srcdoc' || name === 'src' && !this.hasAttribute('srcdoc'))) {
      sourceRevisions.set(this, frameSourceRevision(this) + 1);
    }
    return original.call(this, attribute, previous);
  };
}
for (const Type of [HTMLIFrameElement, HTMLObjectElement, HTMLEmbedElement]) {
  const disconnected = Type.prototype[PropertySymbol.disconnectedFromDocument];
  Type.prototype[PropertySymbol.disconnectedFromDocument] = function() {
    connections.get(this[PropertySymbol.ownerDocument])?.delete(this);
    detachFrameFocus(this);
    const disconnect = disconnectors.get(this);
    disconnectors.delete(this);
    try { disconnected.call(this); }
    finally { disconnect?.(); }
  };
}

export function observeFrameDisconnect(element, disconnect) {
  disconnectors.set(element, disconnect);
  return () => {
    // An old context's cleanup must not unregister a reinserted frame.
    if (disconnectors.get(element) === disconnect) disconnectors.delete(element);
  };
}

// Closing Happy DOM destroys the entire tree and installs a blank body.
// A parent can still hold the inactive frame's original Document and nodes.
// Let close() tear down its own tasks, observers and window registrations,
// but give that destructive cleanup a private, empty document.
export function closeDocumentWindow(window, embedded) {
  if (!window?.happyDOM?.close) return;
  if (embedded && !window.closed) window.document = new window.Document();
  window.happyDOM.close();
}

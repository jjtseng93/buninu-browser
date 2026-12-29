import HTMLMetaElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-meta-element/HTMLMetaElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {parseReferrerPolicy} from '../network/referrer-policy.js';

// HTML processes each meta when connected or changed. Removal does not
// revert the policy, and the last update need not be last in tree order.
const policies = new WeakMap();
const refreshObservers = new WeakMap();
const pendingRefresh = new WeakSet();
const refresh = element => element.getAttribute('http-equiv')?.toLowerCase()==='refresh';
export function observeRefreshMeta(document,callback) {
  refreshObservers.set(document,callback);
  if (pendingRefresh.has(document)) {
    for (const meta of document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml','meta'))
      if (refresh(meta)) callback(meta,true);
  }
  return ()=>refreshObservers.delete(document);
}
export function metaReferrerPolicy(document) {
  return policies.get(document) ?? "";
}
function processMeta(meta) {
  if (!meta.isConnected || meta.name.toLowerCase() !== 'referrer') return;
  const document = meta.ownerDocument;
  if (!document || meta.getRootNode() !== document) return;
  const policy = parseReferrerPolicy(meta.content, true);
  if (policy) policies.set(document, policy);
}
const prototype = HTMLMetaElement.prototype;
const inherited = Object.getPrototypeOf(prototype);
prototype[S.connectedToDocument] = function(...args) {
  const result = inherited[S.connectedToDocument].apply(this, args);
  processMeta(this);
  if (refresh(this) && this.getRootNode()===this.ownerDocument) {
    pendingRefresh.add(this.ownerDocument);
    refreshObservers.get(this.ownerDocument)?.(this,false);
  }
  return result;
};
prototype[S.onSetAttribute] = function(attribute, previous) {
  const result = inherited[S.onSetAttribute].call(this, attribute, previous);
  if (!attribute.namespaceURI && (attribute.localName === 'content' || attribute.localName === 'name'))
    processMeta(this);
  return result;
};

// The tree builder reparents leading metadata into an implicit head after
// parsing. Reconcile those connection callbacks once, in document order.
export function finishMetaReferrers(document) {
  if (!policies.has(document)) return;
  policies.delete(document);
  for (const meta of document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml','meta')) processMeta(meta);
}

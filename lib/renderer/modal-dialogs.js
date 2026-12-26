import {enterTopLayer} from './top-layer.js';
import HTMLDialogElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-dialog-element/HTMLDialogElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// HTML tracks all open dialogs, in opening order, separately from the
// modal stack. The parser can connect <dialog open> before a realm exists.
const opened = new WeakMap(), observers = new WeakMap();
function change(node, open) {
  const doc = node[S.ownerDocument];
  const list = opened.get(doc);
  if (open) {
    if (list?.includes(node)) return;
    if (list) list.push(node);
    else opened.set(doc, [node]);
  } else {
    const index = list?.indexOf(node) ?? -1;
    if (index < 0) return;
    list.splice(index,1);
    if (!list.length) opened.delete(doc);
    popModal(node);
  }
  observers.get(doc)?.(node,open);
}
const proto = HTMLDialogElement.prototype;
for (const key of [S.connectedToDocument, S.disconnectedFromDocument]) {
  const original = proto[key];
  proto[key] = function() {
    if (this.open) change(this, key === S.connectedToDocument);
    return original.call(this);
  };
}
for (const key of [S.onSetAttribute, S.onRemoveAttribute]) {
  const original = proto[key];
  proto[key] = function(attribute, previous) {
    if (attribute[S.localName] === 'open' && attribute[S.namespaceURI] === null && this.isConnected)
      change(this, key === S.onSetAttribute);
    return original.call(this,attribute,previous);
  };
}
export function observeDialogs(document, callback) {
  observers.set(document,callback);
  for (const dialog of opened.get(document) ?? []) callback(dialog,true);
  return () => {
    if (observers.get(document) === callback) observers.delete(document);
  };
}
export function lastOpenDialog(document) {
  return opened.get(document)?.at(-1);
}

// Kept outside the DOM so moving a dialog into the top layer does not
// change parentNode, selector matching, or event propagation.
const dialogs=new WeakMap();
export function modalDialogs(document) {
  const list=dialogs.get(document);
  if (!list) return [];
  for(let i=list.length-1;i>=0;i--) if(!list[i].isConnected || !list[i].open || list[i].ownerDocument!==document)list.splice(i,1);
  return list;
}
export function pushModal(node) {
  const list=modalDialogs(node.ownerDocument);
  enterTopLayer(node);
  list.push(node);
  dialogs.set(node.ownerDocument,list);
}
export function popModal(node) {
  const list=modalDialogs(node.ownerDocument), index=list.indexOf(node);
  if(index>=0)list.splice(index,1);
}
export function activeModal(document) {
  return dialogs.has(document) ? modalDialogs(document).at(-1) : undefined;
}

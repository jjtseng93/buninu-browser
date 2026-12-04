import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Engine-only state. Neither page properties nor instanceof checks determine
// whether an element has a platform behavior; author getters are never read.
const submitBehaviors = new WeakMap();
const documentRealms = new WeakMap();
export function registerBehaviorRealm(document, realm) {
  documentRealms.set(document, realm);
  return () => {if (documentRealms.get(document) === realm) documentRealms.delete(document);};
}
export function behaviorRealmFor(element) {return documentRealms.get(element.ownerDocument) ?? null;}
const identity = element => element?.[S.proxy] ?? element;
let used = false;
export function attachSubmitBehavior(element, record) {
  submitBehaviors.set(identity(element), record);
  used = true;
}
export function submitBehaviorOf(element) {
  return element ? submitBehaviors.get(identity(element)) ?? null : null;
}
export function isBehaviorSubmitter(element) {
  return submitBehaviorOf(element)?.isFormAssociated() ?? false;
}
export function behaviorActivationTarget(target, ordinaryActivation, bubbles, composed) {
  if (!used) return null;
  for (let node = target; node;) {
    // Nested native interactive content owns its own activation.
    if (node === ordinaryActivation) return null;
    if (submitBehaviors.has(identity(node))) return node;
    if (!bubbles) return null;
    if (node.parentNode) node=node.parentNode;
    else if (node.nodeType===11 && composed) {
      node=node.host;
      ordinaryActivation=node?.closest?.('button, a[href], input, select, textarea, label, summary');
    } else node=null;
  }
  return null;
}

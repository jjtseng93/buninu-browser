import {registryForNode} from './custom-element-registry-state.js';
import {customElementStates} from './custom-element-state.js';
import {withCustomElementReactions, enqueueCustomElementCallback} from './node-replace-all.js';
import Document from '../../vendor/happy-dom/packages/happy-dom/src/nodes/document/Document.ts';
import Node from '../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts';
import ShadowRoot from '../../vendor/happy-dom/packages/happy-dom/src/nodes/shadow-root/ShadowRoot.ts';
import {templateContentsOwner} from '../renderer/document-constructor.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// DOM's adoption algorithm updates the node document of shadow-including
// descendants and their attributes, without replacing any node or prototype.
// Template contents have their own appropriate template document; they are
// deliberately not ordinary descendants of their template element here.
function setDocument(root, document, candidates, adopting = false) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    const previous = node[S.ownerDocument];
    node[S.ownerDocument] = document;
    if (node[S.nodeType] === 1) {
      if (adopting && previous !== document) {
        const state = customElementStates.get(node);
        if (state?.state === 'custom' && state.definition?.adopted)
          enqueueCustomElementCallback(node, node[S.window], state.definition.adopted, 'adoptedCallback', [previous, document]);
      }
      for (const attribute of node[S.attributes]) attribute[S.ownerDocument] = document;
      if (candidates && node.constructor === node[S.window].HTMLElement && node.localName.includes('-')) {
        const definition = registryForNode(node)?.get(node.localName);
        if (definition) candidates.push([node, definition]);
      }
      if (node instanceof node[S.window].HTMLTemplateElement) {
        const owner = templateContentsOwner(document);
        if (node.content.ownerDocument !== owner) setDocument(node.content, owner, undefined, adopting);
      }
    }
    for (let i = node[S.nodeArray].length - 1; i >= 0; i--) pending.push(node[S.nodeArray][i]);
    if (node[S.shadowRoot]) pending.push(node[S.shadowRoot]);
  }
}

function validate(document, node, importing, errors) {
  if (!(document instanceof Document)) throw new errors.TypeError('Illegal invocation');
  if (!(node instanceof Node)) throw new errors.TypeError('Parameter is not of type Node');
  if (node[S.nodeType] === 9)
    throw new errors.DOMException('A Document cannot be transferred', 'NotSupportedError');
  if (node instanceof ShadowRoot)
    throw new errors.DOMException('A ShadowRoot cannot be transferred', importing ? 'NotSupportedError' : 'HierarchyRequestError');
}

const defaultErrors = {TypeError, DOMException};
export function adoptNode(document, node, errors = defaultErrors) {
  validate(document, node, false, errors);
  // Remove under the original owner, but deliver disconnect and adoption
  // together, per element, after the whole subtree has changed documents.
  return withCustomElementReactions(() => {
    if (node[S.nodeType] === 2) {
      node[S.ownerElement]?.[S.attributes][S.removeNamedItem](node);
    } else node[S.parentNode]?.removeChild(node);
    if (node[S.ownerDocument] !== document) setDocument(node, document, undefined, true);
    return node;
  });
}

const cloneNode = Node.prototype.cloneNode;
export function importNode(document, node, deep = false, errors = defaultErrors) {
  validate(document, node, true, errors);
  // Keep specialized clone steps (input state, namespace prefixes, etc.).
  const clone = cloneNode.call(node, deep);
  // Upgrades for inert markup run in shadow-including tree order after all
  // cloned nodes and attributes belong to the destination.
  const candidates = document.defaultView && !node.ownerDocument?.defaultView ? [] : null;
  setDocument(clone, document, candidates);
  for (const [element, definition] of candidates ?? []) {
    if (element.ownerDocument === document && !(element instanceof definition)) {
      element[S.window] = document.defaultView;
      element[S.onCustomElementConnected](true);
    }
  }
  return clone;
}

Document.prototype.adoptNode = function(node) { return adoptNode(this, node); };
Document.prototype.importNode = function(node, deep = false) { return importNode(this, node, Boolean(deep)); };

// On cross-document insertion, queue adoption in shadow-including tree order
// before connection. Descendants already have the new owner during recursion.
const connectedToNode = Node.prototype[S.connectedToNode];
Node.prototype[S.connectedToNode] = function() {
  if (this[S.nodeType] === 1) {
    const parent = this[S.parentNode] || this[S.host];
    const document = parent[S.ownerDocument] || parent;
    if (this[S.ownerDocument] !== document) {
      return withCustomElementReactions(() => {
        setDocument(this, document, undefined, true);
        return connectedToNode.call(this);
      });
    }
  }
  return connectedToNode.call(this);
};

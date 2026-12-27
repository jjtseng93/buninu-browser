import {customElementStates} from './custom-element-state.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Native identities only. Page-facing registries and author dictionaries must
// be converted by the binding before reaching these functions. A missing
// assignment follows the node document's global registry, not its current
// parent: insertion into another shadow tree cannot change an existing
// element's registry. Parser creation explicitly captures the context registry.
// Ordinary elements in the global document never acquire a WeakMap entry.
const assignments = new WeakMap();
const globalRegistries = new WeakMap();
export const creationRegistry = Symbol('customElementRegistry creation option');
export const hasRegistryAssignment = node => assignments.has(node);

export function registerGlobalRegistry(document, registry) {
  globalRegistries.set(document, registry);
}

export function globalRegistryFor(document) {
  return globalRegistries.get(document) ?? document[S.defaultView]?.customElements ?? null;
}

export function registryForDocument(document) {
  const assigned = assignments.get(document);
  return assigned === undefined ? globalRegistryFor(document) : assigned;
}

export function registryForNode(node) {
  const assigned = assignments.get(node);
  if (assigned !== undefined) return assigned;
  return node[S.nodeType] === 9 ? registryForDocument(node) : globalRegistryFor(node[S.ownerDocument]);
}

export function assignRegistry(node, registry) {
  // Explicit null is a waiting state. It must survive removal and same-document
  // insertion; it is never interchangeable with absence/default inheritance.
  const document = node[S.nodeType] === 9 ? node : node[S.ownerDocument];
  if (registry !== null && registry === globalRegistryFor(document)) assignments.delete(node);
  else assignments.set(node, registry);
}

export function registryForCreation(document, options) {
  const selected = options?.[creationRegistry];
  return selected === undefined ? registryForDocument(document) : selected;
}

export function creationOptionsForRegistry(registry) {
  return {[creationRegistry]: registry};
}

export function copyRegistryAssignment(source, clone) {
  if (source[S.nodeType] !== 1 && source[S.nodeType] !== 9 && !source[S.host]) return;
  const assigned = assignments.get(source);
  if (assigned !== undefined) assignRegistry(clone, assigned);

}

// Capture DOM descendants in tree order without crossing shadow boundaries or
// inert template contents. initialize() may assign only these nodes; upgrade()
// separately includes shadow subtrees and filters by exact registry identity.
export function registryDescendants(root, includeShadow) {
  const nodes = [], pending = [root];
  while (pending.length) {
    const node = pending.pop();
    nodes.push(node);
    const children = node[S.nodeArray];
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
    if (includeShadow && node[S.shadowRoot]) pending.push(node[S.shadowRoot]);
  }
  return nodes;
}

// Called only after public receiver/Node/global-registry compatibility checks.
// Complete the association pass before any author upgrade callback executes.
export function initializeRegistryNodes(registry, root) {
  if ((root[S.nodeType] === 9 || root[S.host]) && registryForNode(root) === null)
    assignRegistry(root, registry);
  const candidates = [];
  for (const node of registryDescendants(root, false)) {
    if (node[S.nodeType] !== 1) continue;
    if (registryForNode(node) === null) assignRegistry(node, registry);
    if (registryForNode(node) === registry) {
      assignRegistry(node, registry);
      candidates.push(node);
    }
  }
  return candidates;
}


// Association can switch to a destination global registry on adoption, while
// an already upgraded element keeps its original definition and callbacks.
// Ordinary builtin attribute writes need neither private-record nor Map lookup.
export function nativeCustomElementDefinition(element) {
  const name = element[S.isValue] ?? element[S.localName];
  if (!name?.includes('-')) return undefined;
  const state = customElementStates.get(element);
  // An upgrade constructor can change attributes, but the element only
  // becomes custom (and eligible for new reactions) once it has succeeded.
  if (state && state.state !== 'custom') return undefined;
  const definition = state?.definition;
  const registry = definition?.registry ?? registryForNode(element);
  return registry?.[S.registry]?.get(definition?.name ?? name);
}

// Connection order can differ from tree order after insertion or a move.
// Append in constant time and order the candidates once, at definition.
const candidate = Symbol('upgrade candidate');
export function enqueueUpgrade(callbacks, name, element, callback) {
  callback[candidate] = element;
  const list = callbacks.get(name);
  if (list) list.push(callback);
  else callbacks.set(name, [callback]);
}

export function orderUpgrades(callbacks) {
  if (callbacks.length < 2) return;
  let count = 0;
  for (const callback of callbacks) if (callback[candidate]) count++;
  if (count < 2) return;

  // Only descend through ancestors of candidates. Leave promise callbacks
  // in their original slots, including the page's leading settlement job.
  const branches = new Set(), roots = new Set(), targets = new Map();
  for (const callback of callbacks) {
    let node = callback[candidate];
    if (!node) continue;
    targets.set(node, callback);
    while (!branches.has(node)) {
      branches.add(node);
      const parent = node[S.parentNode] ?? node[S.host];
      if (!parent) { roots.add(node); break; }
      node = parent;
    }
  }
  let index = 0;
  const stack = [...roots].reverse();
  while (stack.length) {
    const node = stack.pop();
    const callback = targets.get(node);
    if (callback) {
      while (!callbacks[index][candidate]) index++;
      callbacks[index++] = callback;
    }
    const children = node[S.nodeArray];
    for (let i = children.length - 1; i >= 0; i--)
      if (branches.has(children[i])) stack.push(children[i]);
    if (branches.has(node[S.shadowRoot])) stack.push(node[S.shadowRoot]);
  }
}

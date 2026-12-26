import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Native-only state shared by reflected DOM accessors and attribute mutation.
// Independently implemented from HTML's reflected Element/FrozenArray rules:
// https://html.spec.whatwg.org/multipage/common-dom-interfaces.html#reflect
// Explicit references are weak; cached getter results follow the specified
// FrozenArray identity invariant. Untouched elements allocate no records.
const records = new WeakMap();
// The common no-reflection renderer does not inspect attribute names.
export let hasExplicitAriaReferences = false;
const canonical = element => element[S.proxy] ?? element;
export const ariaElementAttributes = Object.freeze({
  ariaActiveDescendantElement: 'aria-activedescendant',
  ariaActionsElements: 'aria-actions',
  ariaControlsElements: 'aria-controls',
  ariaDescribedByElements: 'aria-describedby',
  ariaDetailsElements: 'aria-details',
  ariaErrorMessageElements: 'aria-errormessage',
  ariaFlowToElements: 'aria-flowto',
  ariaLabelledByElements: 'aria-labelledby',
  ariaOwnsElements: 'aria-owns',
});
function state(element, attribute) {
  element = canonical(element);
  let attributes = records.get(element);
  if (!attributes) records.set(element, attributes = new Map());
  let entry = attributes.get(attribute);
  if (!entry) attributes.set(attribute, entry = {explicit: null, cached: null, value: null});
  return entry;
}
export function clearExplicitAriaReference(element, attribute) {
  const entry = records.get(canonical(element))?.get(attribute);
  if (entry) entry.explicit = null;
}
export function setExplicitAriaReference(element, attribute, nodes) {
  if (nodes !== null) hasExplicitAriaReferences = true;
  state(element, attribute).explicit = nodes === null ? null : nodes.map(node => new WeakRef(node));
}
const rootOf = node => {
  while (node[S.parentNode]) node = node[S.parentNode];
  return canonical(node);
};
function inScope(element, candidate) {
  const targetRoot = rootOf(candidate);
  for (let root = rootOf(element); root; root = root.host ? rootOf(root.host) : null)
    if (root === targetRoot) return true;
  return false;
}
function firstWithId(root, id) {
  if (!id) return null;
  // This includes a detached element root and does not enter shadow trees.
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.nodeType === 1 && node.getAttributeNS(null, 'id') === id) return node;
    const children = node[S.nodeArray];
    if (children) for (let index = children.length - 1; index >= 0; index--) stack.push(children[index]);
  }
  return null;
}
export function ariaAssociatedElements(element, attribute, single = false) {
  element = canonical(element);
  const explicit = records.get(element)?.get(attribute)?.explicit;
  if (explicit !== null && explicit !== undefined) {
    const nodes = [];
    for (const reference of explicit) {
      const node = reference.deref();
      if (node && inScope(element, node)) nodes.push(node);
    }
    return single ? nodes[0] ?? null : nodes;
  }
  const text = element.getAttributeNS(null, attribute);
  if (text === null) return null;
  const root = rootOf(element);
  if (single) return firstWithId(root, text);
  const nodes = [];
  // ASCII whitespace splitting is a list, not a set: repeated IDREFs remain.
  for (const id of text.match(/[^\t\n\f\r ]+/g) ?? []) {
    const node = firstWithId(root, id);
    if (node) nodes.push(node);
  }
  return nodes;
}
export function cachedAriaElements(element, attribute, nodes, create) {
  const entry = state(element, attribute), previous = entry.cached;
  if (previous === nodes || previous && nodes && previous.length === nodes.length
    && previous.every((node, index) => node === nodes[index])) return entry.value;
  const value = nodes === null ? null : create(nodes);
  entry.cached = nodes;
  return entry.value = value;
}

import {interactionGeneration, matchesInteraction, fragmentTarget} from './interaction-state.js';
import {matchesFullscreen, isFullscreenElement} from '../renderer/fullscreen-state.js';
import {isPopoverOpen} from '../renderer/popovers.js';
import {activeToolForms,activeToolButtons} from './tool-form-state.js';
import {interestSources,interestTargets} from './interest-state.js';
import {isSelectOpen} from './select-picker-state.js';
import {slotAssignedNodes} from '../renderer/slot-assignment.js';
import {modalDialogs} from '../renderer/modal-dialogs.js';
import {registryForNode} from './custom-element-registry-state.js';
import {customElementIsDefined} from './custom-element-state.js';
import CustomElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/custom-element/CustomElementUtility.ts';
import {elementDirectionality} from './directionality.js';
import {headingLevel} from './heading-level.js';
import {matchesLanguage} from './selector-language.js';
import { actuallyDisabled, supportsDisabled } from './form-disabled.js';
import {menuItemChecked,submenuList} from './menu-elements.js';
import {implicitAnchors} from '../layout/anchor-position.js';
import { inputRangeState } from './input-value-constraints.js';
import { editorValue } from './text-control-edit-state.js';
import './selector-syntax.js';
import { isContentEditable } from '../renderer/editable-state.js';
import './form-validation-candidate.js';
import { formOwner, radioGroup } from './radio-groups.js';
import { formControls } from './form-association.js';
import {hasCustomState} from '../renderer/element-internals.js';
import {isFormAssociatedCustomElement, customElementWillValidate, customElementValidity} from './custom-element-form.js';
import SelectorItem from "../../vendor/happy-dom/packages/happy-dom/src/query-selector/SelectorItem.ts";
import QuerySelector from "../../vendor/happy-dom/packages/happy-dom/src/query-selector/QuerySelector.ts";
import Node from "../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts";
import HTMLInputElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElement.ts";
import HTMLTextAreaElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-text-area-element/HTMLTextAreaElement.ts";
import HTMLSelectElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-select-element/HTMLSelectElement.ts";
import HTMLButtonElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-button-element/HTMLButtonElement.ts";
import HTMLOptionElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-option-element/HTMLOptionElement.ts";
import HTMLFormElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-form-element/HTMLFormElement.ts";
import * as PropertySymbol from "../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts";
import { compileSelector, matchesCompiled } from "./selector-matcher.js";

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const controls = new Set(['input', 'select', 'textarea', 'button']);
const placeholderTypes = new Set(['text','search','tel','url','email','password','number']);
const withoutRequired = new Set(['hidden', 'range', 'color', 'button', 'submit', 'image', 'reset']);
const isSubmitter = element => element.localName === 'button' ? element.type === 'submit'
  : element.localName === 'input' && (element.type === 'submit' || element.type === 'image');

function matchesControl(element, name) {
  if (element.namespaceURI !== htmlNamespace) return false;
  const tag = element.localName;
  if (tag === 'menuitemcheckbox' || tag === 'menuitemradio')
    return name === 'checked' ? menuItemChecked(element) : name === 'default' && element.hasAttributeNS(null,'defaultchecked');
  const input = tag === 'input';
  const checkable = input && (element.type === 'checkbox' || element.type === 'radio');
  switch (name) {
    case 'checked':
      return tag === 'option' ? element.selected : checkable && element.checked;
    case 'indeterminate':
      if (tag === 'progress') return !element.hasAttributeNS(null, 'value');
      return checkable && (element.type === 'checkbox' ? element.indeterminate
        : !radioGroup(element).some(peer => peer.checked));
    case 'default': {
      if (tag === 'option') return element.hasAttributeNS(null, 'selected');
      if (checkable) return element.hasAttributeNS(null, 'checked');
      if (!isSubmitter(element)) return false;
      // The first submit button in tree order can be outside its form.
      const form = formOwner(element);
      return form && formControls(form, {includeImages:true}).find(isSubmitter) === (element[PropertySymbol.proxy] ?? element);
    }
    case 'required':
    case 'optional': {
      if (!controls.has(tag)) return false;
      const required = tag !== 'button' && !(input && withoutRequired.has(element.type))
        && element.hasAttributeNS(null, 'required');
      return required === (name === 'required');
    }
  }
}
const isCandidate = element => element.namespaceURI === htmlNamespace &&
  (controls.has(element.localName) ? element.willValidate
    : isFormAssociatedCustomElement(element) && customElementWillValidate(element));
const controlValid = element => controls.has(element.localName)
  ? element.validity.valid : customElementValidity(element).valid;

function* descendants(root) {
  const pending = [...root.children].reverse();
  while (pending.length) {
    const element = pending.pop();
    yield element;
    for (let i = element.children.length - 1; i >= 0; i--) pending.push(element.children[i]);
  }
}

// Matching must not call checkValidity(): that API dispatches invalid events.
function validityMatch(element) {
  if (element.namespaceURI !== htmlNamespace) return null;
  if (element.localName === 'form' || element.localName === 'fieldset') {
    const form = element.localName === 'form';
    const root = form ? element.getRootNode() : element;
    for (const control of descendants(root)) {
      const owner = form ? formOwner(control) : null;
      const belongs = !form || (owner?.[PropertySymbol.proxy] ?? owner) === (element[PropertySymbol.proxy] ?? element);
      if (isCandidate(control) && belongs && !controlValid(control)) return false;
    }
    return true;
  }
  return isCandidate(element) ? controlValid(element) : null;
}

// DOM state setters do not all invalidate Happy DOM's selector caches. A
// generation check invalidates those caches once after a mutation, instead
// of recreating cache records (and their affectsCache links) on every query.
// Escaped selector spellings are conservative candidates for this check.
const validitySelector = /:(?:active|hover|focus|focus-visible|focus-within|dir|lang|heading|state|target|open|popover-open|interest-source|interest-target|tool-form-active|tool-submit-active|modal|fullscreen|valid|invalid|enabled|disabled|checked|indeterminate|default|required|optional|read-only|read-write|in-range|out-of-range|placeholder-shown|has-slotted)(?![\w-])|\\/i;
let validityGeneration = 0, previousInteraction = 0;
let clearingForQuery = false;
const generationSeen = new WeakMap();
const rootGenerationSeen = new WeakMap();
const clearCache = Node.prototype[PropertySymbol.clearCache];
Node.prototype[PropertySymbol.clearCache] = function(...args) {
  if (!clearingForQuery) validityGeneration++;
  return clearCache.apply(this, args);
};
for (const name of ['matches', 'querySelector', 'querySelectorAll']) {
  const query = QuerySelector[name];
  QuerySelector[name] = function(node, selector, ...args) {
    if (previousInteraction !== interactionGeneration) {
      previousInteraction = interactionGeneration;
      validityGeneration++;
    }
    if (typeof selector === 'string' && validitySelector.test(selector) && generationSeen.get(node) !== validityGeneration) {
      clearingForQuery = true;
      try {
        const root = node.getRootNode();
        if (rootGenerationSeen.get(root) !== validityGeneration) {
          root[PropertySymbol.clearCache]();
          rootGenerationSeen.set(root, validityGeneration);
        }
        if (node !== root) node[PropertySymbol.clearCache]();
      }
      finally { clearingForQuery = false; }
      generationSeen.set(node, validityGeneration);
    }
    return query.call(this, node, selector, ...args);
  };
}
QuerySelector.globalMatchFunction = QuerySelector.matches.bind(QuerySelector);
for (const Type of [HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, HTMLButtonElement, HTMLOptionElement, HTMLFormElement]) {
  for (const name of ['value', 'checked', 'indeterminate', 'selected', 'selectedIndex', 'files']) {
    const descriptor = Object.getOwnPropertyDescriptor(Type.prototype, name);
    if (!descriptor?.set) continue;
    Object.defineProperty(Type.prototype, name, { ...descriptor, set(value) {
      try { return descriptor.set.call(this, value); }
      finally { validityGeneration++; }
    } });
  }
  for (const name of ['setCustomValidity', 'reset', 'setRangeText']) {
    const descriptor = Object.getOwnPropertyDescriptor(Type.prototype, name);
    if (typeof descriptor?.value !== 'function') continue;
    Object.defineProperty(Type.prototype, name, { ...descriptor, value(...args) {
      try { return descriptor.value.apply(this, args); }
      finally { validityGeneration++; }
    } });
  }
}

// Follow each :has() branch from the anchor, leaving the caller's :scope
// intact. Avoid recursing down the DOM for the common descendant search.
function matchRelative(scope, anchor, items, index=0) {
  const item=items[index];
  const accepts=child=>item.match(scope,child) &&
    (index+1===items.length || matchRelative(scope,child,items,index+1));
  switch (item.combinator) {
    case 'adjacentSibling': {
      const next=anchor.nextElementSibling;
      return next && accepts(next);
    }
    case 'subsequentSibling':
      for (let next=anchor.nextElementSibling;next;next=next.nextElementSibling) {
        if (!item.match(scope,next)) continue;
        if (index+1===items.length || matchRelative(scope,next,items,index+1)) return true;
        // A later sibling could only try a subset of the same suffix.
        if (items[index+1].combinator==='subsequentSibling') break;
      }
      break;
    case 'child':
      for (const child of anchor[PropertySymbol.elementArray]) if (accepts(child)) return true;
      break;
    default:
      // Walk the element arrays directly. A nested sibling test can
      // advance the DOM sibling cursor before this traversal consumes it.
      let children=anchor[PropertySymbol.elementArray], at=0, stack;
      for (;;) {
        if (at===children.length) {
          if (!stack?.length) break;
          at=stack.pop();
          children=stack.pop();
          continue;
        }
        const node=children[at++];
        if (item.match(scope,node)) {
          if (index+1===items.length || matchRelative(scope,node,items,index+1)) return true;
          // For A B, searching below this A has already tested every
          // possible B below any nested A. Resume at the next subtree.
          if (items[index+1].combinator==='descendant') continue;
        }
        const nested=node[PropertySymbol.elementArray];
        if (nested.length) {
          if (at<children.length) (stack??=[]).push(children,at);
          children=nested;
          at=0;
        }
      }
  }
  return false;
}

const original = SelectorItem.prototype.matchPseudoItem;
const selectorLists = new WeakMap();
SelectorItem.prototype.matchPseudoItem = function (scope, element, siblings, pseudo, ignoreErrors) {
  if (pseudo.name === 'target') return element.isConnected && fragmentTarget(element.ownerDocument)===element ? {priorityWeight:10} : null;
  if (pseudo.name === 'fullscreen') return matchesFullscreen(element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'tool-form-active') return activeToolForms.has(element[PropertySymbol.proxy]??element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'tool-submit-active') return activeToolButtons.has(element[PropertySymbol.proxy]??element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'popover-open') return isPopoverOpen(element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'interest-source') return interestSources.has(element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'interest-target') return interestTargets.has(element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'open') {
    if (element.localName === 'menuitem') {
      const menu = submenuList(element);
      return menu && isPopoverOpen(menu) && implicitAnchors.get(menu) === element ? {priorityWeight:10} : null;
    }
    const open = element.namespaceURI === htmlNamespace && (element.localName === 'select' ? isSelectOpen(element)
      : (element.localName === 'details' || element.localName === 'dialog') && element.hasAttributeNS(null, 'open'));
    return open ? {priorityWeight:10} : null;
  }
  if (pseudo.name === 'checked' || pseudo.name === 'indeterminate' || pseudo.name === 'default'
    || pseudo.name === 'required' || pseudo.name === 'optional') {
    return matchesControl(element, pseudo.name) ? {priorityWeight:10} : null;
  }
  if (pseudo.name === 'modal') return isFullscreenElement(element) || element.localName==='dialog' && modalDialogs(element.ownerDocument).includes(element) ? {priorityWeight:10} : null;
  if (pseudo.name === 'defined') {
    const state = customElementIsDefined(element);
    if (state !== null) return state ? {priorityWeight:10} : null;
    const candidate = element.namespaceURI === htmlNamespace &&
      (element[PropertySymbol.isValue] != null || CustomElementUtility.isValidCustomElementName(element.localName));
    if (!candidate) return {priorityWeight:10};
    // Host-side Happy DOM definitions have no page-facade state. Match the
    // actual registered native constructor, not just a name or a non-HTMLElement
    // prototype: an undefined customized builtin already has HTMLButtonElement.
    const definition = registryForNode(element)?.get(element[PropertySymbol.isValue] ?? element.localName);
    return definition && element instanceof definition ? {priorityWeight:10} : null;
  }
  if (pseudo.name === 'heading') {
    const level = headingLevel(element);
    return level && (!pseudo.levels || pseudo.levels.includes(level)) ? {priorityWeight:10} : null;
  }
  if (pseudo.name === 'dir') return (pseudo.direction === 'ltr' || pseudo.direction === 'rtl') && elementDirectionality(element) === pseudo.direction ? {priorityWeight:10} : null;
  if (pseudo.name === 'lang') return matchesLanguage(element, pseudo.languageRanges) ? {priorityWeight:10} : null;
  if (pseudo.name === 'state') return hasCustomState(element, pseudo.stateName) ? {priorityWeight:10} : null;
  if (pseudo.name === 'enabled' || pseudo.name === 'disabled') {
    return supportsDisabled(element) && actuallyDisabled(element) === (pseudo.name === 'disabled')
      ? { priorityWeight: 10 } : null;
  }
  if (pseudo.name === 'read-only' || pseudo.name === 'read-write') {
    const html = element.namespaceURI === htmlNamespace;
    const input = html && element.localName === 'input', textarea = html && element.localName === 'textarea';
    const readonlyTypes = ['text', 'search', 'tel', 'url', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number'];
    const editable = input || textarea
      ? (textarea || readonlyTypes.includes(element.type)) && !element.hasAttributeNS(null, 'readonly') && !actuallyDisabled(element)
      : isContentEditable(element);
    return editable === (pseudo.name === 'read-write') ? { priorityWeight: 10 } : null;
  }
  if (pseudo.name === 'placeholder-shown') {
    return element.namespaceURI === htmlNamespace &&
      (element.localName === 'textarea' || element.localName === 'input' && placeholderTypes.has(element.type)) &&
      element.hasAttributeNS(null, 'placeholder') && editorValue(element) === '' ? { priorityWeight: 10 } : null;
  }
  if (pseudo.name === 'in-range' || pseudo.name === 'out-of-range') {
    return element.namespaceURI === htmlNamespace && inputRangeState(element) === (pseudo.name === 'in-range')
      ? { priorityWeight: 10 } : null;
  }
  if (pseudo.name === 'valid' || pseudo.name === 'invalid') {
    const valid = validityMatch(element);
    return valid !== null && valid === (pseudo.name === 'valid') ? { priorityWeight: 10 } : null;
  }
  if (pseudo.name === "link" || pseudo.name === "any-link" || pseudo.name === "visited") {
    // Selector APIs must not reveal the user's browsing history.
    if (pseudo.name === "visited") return null;
    const link = element.namespaceURI === htmlNamespace
      ? (element.localName === "a" || element.localName === "area") && element.hasAttribute("href")
      : element.namespaceURI === "http://www.w3.org/2000/svg" && element.localName === "a" &&
        (element.hasAttribute("href") || element.hasAttributeNS("http://www.w3.org/1999/xlink","href"));
    return link ? {priorityWeight:10} : null;
  }
  if (pseudo.name === "hover" || pseudo.name === "active" || pseudo.name === "focus" || pseudo.name === "focus-visible")
    return matchesInteraction(element,pseudo.name) ? {priorityWeight:10} : null;
  if (pseudo.name === "focus-within") return matchesInteraction(element,pseudo.name) ? {priorityWeight:10} : null;
  if (pseudo.nthFunction && pseudo.compiled) {
    // Count a sibling once even if it matches multiple selectors in "of S".
    if (!matchesCompiled(element,pseudo.compiled,scope)) return null;
    const step=pseudo.name==='nth-child' ? 1 : -1;
    let index=1;
    for (let i=step===1 ? 0 : siblings.length-1; i>=0 && i<siblings.length; i+=step) {
      if (siblings[i]===element) return pseudo.nthFunction(index) ? {priorityWeight:10} : null;
      if (matchesCompiled(siblings[i],pseudo.compiled,scope)) index++;
    }
    return null;
  }
  if (pseudo.relative) {
    // The host is the parent of shadow children when matching a shadow
    // rule. Its light children and siblings are outside this search.
    const anchor=scope?.nodeType===11 && scope.host===element ? scope : element;
    for (const items of pseudo.relative) if (matchRelative(scope,anchor,items)) return {priorityWeight:10};
    return null;
  }
  // Functional selector lists match their complete complex selectors. The
  // upstream per-item path tests only a group's first compound, so e.g.
  // :where(h2 code) incorrectly matches the h2 instead of its code child.
  if (["is", "where", "not"].includes(pseudo.name) && pseudo.arguments) {
    let compiled = pseudo.compiled ?? selectorLists.get(pseudo);
    if (compiled === undefined) {
      compiled = compileSelector(element, pseudo.arguments) ?? null;
      selectorLists.set(pseudo, compiled);
    }
    const matches = compiled && matchesCompiled(element, compiled, scope);
    return (pseudo.name === "not" ? !matches : matches)
      ? { priorityWeight: pseudo.name === "where" ? 0 : 10 } : null;
  }
  if (pseudo.name === 'has-slotted') {
    if (element.localName !== 'slot' || element.namespaceURI !== htmlNamespace) return null;
    // CSS Shadow §3.2.5 counts even an empty assigned Text node. A selector
    // argument instead applies to elements, with their normal DOM siblings.
    const nodes=slotAssignedNodes(element,true);
    const matched=pseudo.compiled
      ? nodes.some(node=>node.nodeType===1 && matchesCompiled(node,pseudo.compiled,scope))
      : nodes.length>0;
    return matched ? {priorityWeight:10} : null;
  }
  // CSS :empty considers nonempty text (including whitespace), but not comments.
  if (pseudo.name === "empty") {
    for (const child of element.childNodes) {
      if (child.nodeType === 1 || (child.nodeType === 3 || child.nodeType === 4) && child.data.length) return null;
    }
    return { priorityWeight: 10 };
  }
  return original.call(this, scope, element, siblings, pseudo, ignoreErrors);
};

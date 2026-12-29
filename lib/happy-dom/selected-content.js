import HTMLElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts';
import HTMLUnknownElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-unknown-element/HTMLUnknownElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {replaceAllNodes} from './node-replace-all.js';
import {ariaAssociatedElements} from './aria-element-references.js';
import {generatedScriptCopies} from './script-async.js';

const html = 'http://www.w3.org/1999/xhtml';
const states = new WeakMap();
const associations = new WeakMap();
const parsing = new WeakMap();
let insertion;
const identity = element => element[S.proxy] ?? element;
const isContent = element => element?.[S.localName] === 'selectedcontent' && element[S.namespaceURI] === html;

function stateFor(select) {
  let state = states.get(select);
  if (!state) {
    state = {targets:new Set(), options:[], multiple:false, pending:false, updating:false, revision:0};
    states.set(select, state);
  }
  return state;
}

// A nested select, option or selectedcontent would allow the clone operation
// to copy its own destination. Ignore those targets even across atomic moves.
function ownerOf(target) {
  let owner = null;
  for (let node = target.parentElement; node; node = node.parentElement) {
    if (node.namespaceURI !== html) continue;
    if (node.localName === 'option' || node.localName === 'selectedcontent') return null;
    if (node.localName === 'select') {
      if (owner) return null;
      if (node[S.updateSelectedness]) owner = identity(node);
    }
  }
  return owner;
}

function copyChildren(option, destination) {
  for (const source of option[S.nodeArray]) {
    const copy = source.cloneNode(true);
    // The renderer discovers parser scripts from the completed document.
    // A cloned script must never become a second parser-inserted script.
    if (copy.nodeType === 1) {
      const stack = [copy];
      while (stack.length) {
        const node = stack.pop();
        if (node.localName === 'script') generatedScriptCopies.add(node);
        for (const child of node[S.elementArray]) stack.push(child);
      }
    }
    destination.appendChild(copy);
  }
}

function replaceContent(target, state) {
  const document = target.ownerDocument;
  const fragment = document.createDocumentFragment();
  if (state.multiple) {
    for (const option of state.options) {
      const div = document.createElementNS(html, 'div');
      copyChildren(option, div);
      fragment.appendChild(div);
    }
  } else if (state.options.length) copyChildren(state.options[0], fragment);
  replaceAllNodes(target, fragment);
}

function render(select, state, individual = null) {
  if (state.updating) return;
  const deferred = parsing.get(select.ownerDocument);
  if (deferred) { deferred.add(select); return; }
  state.updating = true;
  if (!individual) state.revision++;
  try {
    const targets = individual ? new Set([individual]) : new Set(state.targets);
    const external = ariaAssociatedElements(select, 'selectedcontentelement', true);
    if (!individual && isContent(external)) targets.add(external);
    for (const target of targets) {
      if (target === external) {
        if (target.contains(select) || state.options.some(option => option.contains(target))) continue;
      } else if (ownerOf(target) !== select) continue;
      replaceContent(target, state);
    }
  } finally { state.updating = false; }
}

function queueUpdate(select, state) {
  if (state.pending) return;
  state.pending = true;
  queueMicrotask(() => {
    if (!state.pending) return;
    state.pending = false;
    render(select, state);
  });
}

// Page DOM insertions run script and selectedcontent post-connection steps
// in tree order. Native parser and innerHTML insertions cannot run scripts.
// Allocate a step list only for subtrees that actually have a pending update.
export function collectSelectedContentSteps(insert) {
  const parent = insertion;
  insertion = null;
  try { insert(); return insertion; }
  finally { insertion = parent; }
}
function postConnection(node, callback) {
  if (insertion === undefined) return callback();
  (insertion ??= new Map()).set(node, callback);
}

function rememberSelection(select, state) {
  const options = Array.from(select.selectedOptions);
  const changed = state.multiple !== select.multiple || options.length !== state.options.length
    || options.some((option, index) => state.options[index] !== option);
  state.options = options;
  state.multiple = select.multiple;
  return changed;
}

// Selection setters are synchronous. Removal and state-preserving moves
// coalesce at a microtask checkpoint, unless a synchronous change wins first.
export function updateSelectedContent(element, reason = 'change', insertedOption = null) {
  const select = identity(element);
  let state = states.get(select);
  if (!state?.targets.size && !select.hasAttributeNS(null, 'selectedcontentelement')) return;
  state ??= stateFor(select);
  const changed = rememberSelection(select, state);
  if (reason === 'remove' || reason === 'move') {
    if (changed) queueUpdate(select, state);
    return;
  }
  if (reason === 'insert' && !select.isConnected) return;
  if (!changed && reason !== 'force' && !(state.pending && reason === 'insert')) return;
  if (reason === 'insert' && insertedOption && insertion !== undefined) {
    queueUpdate(select, state);
    postConnection(insertedOption, () => {
      if (!state.pending) return;
      state.pending = false;
      render(select, state);
    });
    return;
  }
  state.pending = false;
  render(select, state);
}

export function selectedContentReferenceChanged(element) {
  const select = identity(element);
  const target = ariaAssociatedElements(select, 'selectedcontentelement', true);
  if (!isContent(target)) return;
  const state = stateFor(select);
  rememberSelection(select, state);
  render(select, state, target);
}

export function associateSelectedContent(target, moved = false) {
  if (!isContent(target)) return;
  const old = associations.get(target);
  const owner = ownerOf(target);
  if (old !== owner) {
    if (old) states.get(old)?.targets.delete(target);
    associations.delete(target);
    if (owner) {
      associations.set(target, owner);
      stateFor(owner).targets.add(target);
    }
  }
  if (!owner || !target.isConnected || moved && old === owner) return;
  const state = stateFor(owner);
  rememberSelection(owner, state);
  if (moved) queueUpdate(owner, state);
  else if (!state.pending) {
    const revision = state.revision;
    postConnection(target, () => {
      if (!state.pending && state.revision === revision) render(owner, state, target);
    });
  }
}

// The native tree builder uses HTMLUnknownElement for selectedcontent. Keep
// the hook local to that native class and preserve inherited adoption hooks.
for (const symbol of [S.connectedToNode, S.disconnectedFromNode]) {
  HTMLUnknownElement.prototype[symbol] = function(...args) {
    const result = HTMLElement.prototype[symbol].apply(this, args);
    if (this[S.localName] === 'selectedcontent') associateSelectedContent(this);
    return result;
  };
}

// During a document parse the option is inserted before its children have
// been tokenized. Populate each select only after its complete subtree exists.
export function parseWithSelectedContent(document, parse) {
  const deferred = new Set();
  parsing.set(document, deferred);
  let result;
  try { result = parse(); }
  finally { parsing.delete(document); }
  for (const select of deferred) updateSelectedContent(select, 'force');
  return result;
}

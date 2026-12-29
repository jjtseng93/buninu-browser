import { optionDisabled } from './form-disabled.js';
import './node-document-transfer.js';
import HTMLSelectElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-select-element/HTMLSelectElement.ts';
import HTMLOptionsCollection from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-select-element/HTMLOptionsCollection.ts';
import HTMLElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts';
import HTMLOptionElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-option-element/HTMLOptionElement.ts';
import HTMLOptGroupElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-opt-group-element/HTMLOptGroupElement.ts';
import HTMLCollection from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/HTMLCollection.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {replaceNode} from './node-replacement.js';
import {closeSelectPicker,isSelectOpen} from './select-picker-state.js';
import {collectOptions,optionOwner} from './select-ownership.js';
import {selectedContentReferenceChanged,updateSelectedContent} from './selected-content.js';

// The reflected IDL value defaults to zero; the effective single/multiple
// display size defaults to one/four. Keep validation and selectedness aligned.
function parseSelectSize(text = '') {
  const number = /^[\t\n\f\r ]*\+?\d/.test(text) ? Number.parseInt(text, 10) : 0;
  return number <= 2147483647 ? number : 0;
}

export function selectSize(select) {
  return parseSelectSize(select.getAttributeNS(null, 'size') ?? '');
}

export function selectDisplaySize(select) {
  return selectSize(select) || (select.hasAttributeNS(null, 'multiple') ? 4 : 1);
}

Object.defineProperty(HTMLSelectElement.prototype, 'size', { configurable: true, enumerable: true,
  get() { return selectSize(this); },
  set(value) {
    const number = Number(value) >>> 0;
    this.setAttributeNS(null, 'size', String(number <= 2147483647 ? number : 0));
  },
});

for (const name of ['required', 'multiple']) {
  Object.defineProperty(HTMLSelectElement.prototype, name, { configurable: true, enumerable: true,
    get() { return this.hasAttributeNS(null, name); },
    set(value) {
      if (value) this.setAttributeNS(null, name, '');
      else this.removeAttributeNS(null, name);
    },
  });
}

for (const hook of [S.onSetAttribute, S.onRemoveAttribute]) {
  const original = HTMLSelectElement.prototype[hook];
  HTMLSelectElement.prototype[hook] = function(attribute, ...args) {
    const previous = hook === S.onRemoveAttribute ? attribute : args[0];
    const oldSize = parseSelectSize(previous?.[S.value] ?? '');
    const result = original.call(this, attribute, ...args);
    if (hook === S.onSetAttribute && attribute[S.namespaceURI] === null
      && attribute[S.localName] === 'selectedcontentelement') selectedContentReferenceChanged(this);
    // An equivalent size assignment must not undo selectedIndex = -1.
    if (attribute[S.namespaceURI] === null && attribute[S.localName] === 'size' && oldSize !== selectSize(this))
      this[S.updateSelectedness]();
    if (attribute[S.namespaceURI] === null && attribute[S.localName] === 'multiple'
      && (hook === S.onRemoveAttribute || !previous)) {
      // Removing multiple retains the first selected option, whereas ordinary
      // single-select insertion/reset can choose the last selected option.
      if (hook === S.onRemoveAttribute) {
        let found = false;
        for (const option of this.options) if (option[S.selectedness]) {
          if (found) option[S.selectedness] = false;
          found = true;
        }
      }
      this[S.updateSelectedness]();
    }
    if (attribute[S.namespaceURI] === null && ['size','multiple','disabled'].includes(attribute[S.localName])
      && isSelectOpen(this) && (selectDisplaySize(this) !== 1 || this.disabled)) closeSelectPicker(this.ownerDocument);
    return result;
  };
}

// A normal removal closes the picker even if the same node is reinserted
// before the next style read. State-preserving moves skip disconnection.
const disconnectedSelect = HTMLSelectElement.prototype[S.disconnectedFromDocument];
HTMLSelectElement.prototype[S.disconnectedFromDocument] = function(...args) {
  if (isSelectOpen(this)) closeSelectPicker(this.ownerDocument);
  return disconnectedSelect.apply(this,args);
};

// HTML's options collection operations mutate only the addressed option. The
// vendor implementation rebuilt all children, losing optgroups and other nodes.
export function addSelectOption(select, element, before = null) {
  if (element.contains(select)) throw new DOMException('The option is an ancestor of this select', 'HierarchyRequestError');
  if (before?.nodeType && (!select.contains(before) || before === select))
    throw new DOMException('The reference element is not a descendant of this select', 'NotFoundError');
  if (element === before) return;
  const reference = before?.nodeType ? before : Number.isInteger(before) ? select.options[before] ?? null : null;
  (reference?.parentNode ?? select).insertBefore(element, reference);
}

export function removeSelectOption(select, index) {
  const option = index >= 0 ? select.options[index] : null;
  if (option) option.parentNode.removeChild(option);
}

function appendBlankOptions(select, count) {
  const fragment = select.ownerDocument.createDocumentFragment();
  for (let i = 0; i < count; i++) fragment.appendChild(select.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'option'));
  select.appendChild(fragment);
}

export function setSelectLength(select, length) {
  const current = select.options.length;
  // This bound is specified by HTML, and also prevents enormous accidental allocations.
  if (length > current) {
    if (length <= 100000) appendBlankOptions(select, length - current);
  } else if (length < current) {
    const remove = Array.from(select.options).slice(length);
    for (const option of remove) option.parentNode.removeChild(option);
  }
}

export function setSelectOption(select, index, option) {
  if (option === null) return removeSelectOption(select, index);
  const length = select.options.length;
  // Match browser resource limits for sparse writes as well as length growth.
  if (index > length && index >= 100000) return;
  if (index > length) appendBlankOptions(select, index - length);
  if (index >= length) select.appendChild(option);
  else {
    const previous = select.options[index];
    replaceNode(previous.parentNode, option, previous);
  }
}

HTMLSelectElement.prototype.add = function(element, before = null) { addSelectOption(this, element, before); };
const remove = HTMLSelectElement.prototype.remove;
HTMLSelectElement.prototype.remove = function(index) {
  if (!arguments.length) return remove.call(this);
  removeSelectOption(this, index);
};
// Rebuild this snapshot on option insertion, removal and atomic moves. Reading
// a live collection by index must not rescan the subtree for every item.
const lists = new WeakMap();
function optionList(select) {
  select = select[S.proxy] ?? select;
  let options = lists.get(select);
  if (!options) lists.set(select, options = collectOptions(select));
  return options;
}
function choose(select, options, index) {
  const chosen = options[index];
  for (const option of options) option[S.selectedness] = option === chosen;
  if (chosen) chosen[S.dirtyness] = true;
  select[S.selectedIndex] = chosen ? index : -1;
  select[S.clearCache]();
  updateSelectedContent(select, 'force');
}
Object.defineProperties(HTMLSelectElement.prototype, {
  options: { configurable:true, enumerable:true,
    get() {
      if (!this[S.options]) {
        const select = this[S.proxy] ?? this;
        // Reuse the native collection's indexed/named property traps and
        // option methods, supplying the select-specific tree walker.
        const collection = Reflect.construct(HTMLCollection,
          [S.illegalConstructor, () => optionList(select)], HTMLOptionsCollection);
        collection[S.ownerElement] = select;
        this[S.options] = collection;
      }
      return this[S.options];
    },
  },
  length: { configurable:true, enumerable:true,
    get() { return optionList(this).length; },
    set(value) { setSelectLength(this, Number(value) >>> 0); },
  },
  value: { configurable:true, enumerable:true,
    get() { return optionList(this).find(option => option[S.selectedness])?.value ?? ''; },
    set(value) {
      value = String(value);
      const options = optionList(this);
      choose(this, options, options.findIndex(option => option.value === value));
    },
  },
  selectedIndex: { configurable:true, enumerable:true,
    get() { return optionList(this).findIndex(option => option[S.selectedness]); },
    set(value) {
      const index = Number(value) | 0;
      choose(this, optionList(this), index);
    },
  },
});
Object.defineProperties(HTMLOptionElement.prototype, {
  form: { configurable:true, enumerable:true, get() { return optionOwner(this)?.form ?? null; } },
  index: { configurable:true, enumerable:true, get() {
    const select = optionOwner(this);
    return select ? Math.max(0, optionList(select).indexOf(this)) : 0;
  } },
});

// The vendor's multiple-selected branch used the number of selected items as
// an index into all options, choosing an unrelated option when gaps existed.
// Apply HTML's selectedness setting algorithm using node identity instead.
HTMLSelectElement.prototype[S.updateSelectedness] = function(selectedOption, reason, insertedOption) {
  const select = this[S.proxy] ?? this;
  const options = collectOptions(select);
  lists.set(select, options);
  if (selectedOption && !options.includes(selectedOption)) selectedOption = null;
  if (this.hasAttributeNS(null, 'multiple')) {
    this[S.selectedIndex] = options.findIndex(option => option[S.selectedness]);
    updateSelectedContent(select, reason, insertedOption);
    return;
  }
  let selected = null, firstEnabled = null;
  for (const option of options) {
    // Further options in a newly inserted wrapper still have their own
    // insertion steps ahead. Preserve their incoming selectedness until then.
    if (option[S.selectNode] !== select) continue;
    if (selectedOption) option[S.selectedness] = option === selectedOption;
    if (option[S.selectedness]) {
      if (selected) selected[S.selectedness] = false;
      selected = option;
    }
    if (!firstEnabled && !optionDisabled(option))
      firstEnabled = option;
  }
  if (!selected && firstEnabled && selectDisplaySize(this) === 1) { firstEnabled[S.selectedness] = true; selected = firstEnabled; }
  this[S.selectedIndex] = options.indexOf(selected);
  updateSelectedContent(select, reason, insertedOption);
};

// Inserting a selected option into a single-select selects the incoming node,
// including when it precedes the old selection. The vendor's connection hook
// just resets the group, losing which selected option triggered the insertion.
HTMLOptionElement.prototype[S.connectedToNode] = function(...args) {
  const previous = this[S.selectNode];
  const result = HTMLElement.prototype[S.connectedToNode].apply(this, args);
  const select = this[S.selectNode] = optionOwner(this);
  if (previous !== select) {
    previous?.[S.updateSelectedness](null, 'remove');
    select?.[S.updateSelectedness](this[S.selectedness] ? this : null, 'insert', this);
  }
  return result;
};

HTMLOptionElement.prototype[S.disconnectedFromNode] = function(...args) {
  this[S.selectNode]?.[S.updateSelectedness](null, 'remove');
  return HTMLElement.prototype[S.disconnectedFromNode].apply(this, args);
};

for (const Type of [HTMLOptionElement, HTMLOptGroupElement]) {
  const removeAttribute = Type.prototype[S.onRemoveAttribute];
  Type.prototype[S.onRemoveAttribute] = function(attribute, ...args) {
    const result = removeAttribute.call(this, attribute, ...args);
    if (attribute?.[S.namespaceURI] === null && attribute[S.localName] === 'disabled')
      optionOwner(this)?.[S.updateSelectedness]();
    return result;
  };
}

HTMLSelectElement.prototype[S.cloneNode] = function(deep) {
  const clone = HTMLElement.prototype[S.cloneNode].call(this, deep);
  // Native deep cloning links child nodes directly without insertion steps.
  for (const option of collectOptions(clone)) {
    option[S.selectNode] = clone;
    option[S.selectedness] = option.hasAttributeNS(null, 'selected');
  }
  clone[S.updateSelectedness]();
  return clone;
};

// Membership depends on selectedness as well as DOM mutations. The vendor's
// cached query result outlives selectedIndex/value changes and therefore goes stale.
const selected = new WeakMap();
Object.defineProperty(HTMLSelectElement.prototype, 'selectedOptions', {
  configurable:true, enumerable:true,
  get() {
    const select = this[S.proxy] ?? this;
    let collection = selected.get(select);
    if (!collection) {
      collection = new HTMLCollection(S.illegalConstructor, () => Array.from(select.options).filter(option => option[S.selectedness]));
      selected.set(select, collection);
    }
    return collection;
  },
});

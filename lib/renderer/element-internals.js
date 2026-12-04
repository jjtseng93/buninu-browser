import {encodingString} from './encoding-string.js';
import {formControlValue} from './form-data.js';
import {labelCollectionQuery} from '../happy-dom/label-associations.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {ensureCustomElementFormState, customElementFormOwner, customElementWillValidate,
  customElementValidity, customElementValidationMessage, customElementValidityFlags,
  setCustomElementFormValue, setCustomElementValidity, checkCustomElementValidity} from '../happy-dom/custom-element-form.js';

// Shared brands permit borrowing methods across same-origin realms. Records
// retain their target while an internals/state-set wrapper is reachable, but
// the weak keys do not keep otherwise unreachable documents alive.
const attached = new WeakMap();
const internalsRecords = new WeakMap();
const stateRecords = new WeakMap();
const iteratorRecords = new WeakMap();
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
const ariaStrings = ['role', ...('Atomic AutoComplete BrailleLabel BrailleRoleDescription Busy Checked ColCount ColIndex ColIndexText ColSpan Current Description Disabled Expanded HasPopup Hidden Invalid KeyShortcuts Label Level Live Modal MultiLine MultiSelectable Orientation Placeholder PosInSet Pressed ReadOnly Relevant Required RoleDescription RowCount RowIndex RowIndexText RowSpan Selected SetSize Sort ValueMax ValueMin ValueNow ValueText'.split(' ').map(suffix => 'aria' + suffix))];
const ariaArrays = ['ariaControlsElements', 'ariaDescribedByElements', 'ariaDetailsElements', 'ariaErrorMessageElements', 'ariaFlowToElements', 'ariaLabelledByElements', 'ariaOwnsElements'];
const composedRoot = node => {
  // Follow the real tree rather than cached connectivity. Detached shadow
  // trees still share a shadow-including root with their host.
  let current = node, parent;
  while ((parent = current.parentNode ?? (current.nodeType === 11 ? current.host : null))) current = parent;
  return current;
};

// Selector callers can query an ordinary element without allocating state.
export function hasCustomState(element, name) {
  return attached.get(element)?.values.has(name) ?? false;
}

/**
 * definitionOf(element) returns its definition/state, not a tag-name lookup:
 * {state: 'precustomized'|'custom', autonomous: true, disableInternals: false}.
 * shadowRootOf returns only roots marked available to internals at attachment.
 * Form-associated APIs share the engine's form owner, submission, labels and
 * constraint-validation algorithms instead of keeping a second form model.
 */
export function createElementInternalsInterface({realm, nodeOf, definitionOf,
  shadowRootOf = () => null, customStateChanged = () => {}, ariaChanged = () => {},
  focusValidationAnchor = () => {}}) {
  let intrinsics = {Object, Array, Function, TypeError, DOMException};
  const error = (name, message) => name === 'TypeError'
    ? new intrinsics.TypeError(message) : new intrinsics.DOMException(message, name);
  const string = value => encodingString(value, error);
  const required = (count, minimum) => {if (count < minimum) throw error('TypeError', 'Missing required argument');};
  const branded = (map, self) => {
    const record = map.get(self);
    if (!record) throw error('TypeError', 'Illegal invocation');
    return record;
  };
  const element = value => {
    const native = nodeOf(value);
    if (native?.nodeType !== 1) throw error('TypeError', 'Expected an Element');
    return native;
  };
  const resultObject = (value, done) => Object.assign(Object.create(intrinsics.Object.prototype), {value, done});
  const pair = value => {const array = new intrinsics.Array(2); array[0] = value; array[1] = value; return array;};

  function ElementInternals() {throw error('TypeError', 'Illegal constructor');}
  function CustomStateSet() {throw error('TypeError', 'Illegal constructor');}
  const iteratorPrototype = {
    next() {
      const iterator = branded(iteratorRecords, this);
      const next = iterator.native.next();
      return resultObject(!next.done && iterator.entries ? pair(next.value) : next.value, next.done);
    },
  };
  Object.defineProperty(iteratorPrototype, Symbol.toStringTag, {value: 'CustomStateSet Iterator', configurable: true});
  const iterate = (self, entries) => {
    const record = branded(stateRecords, self), iterator = Object.create(iteratorPrototype);
    iteratorRecords.set(iterator, {native: record.values.values(), entries, record});
    return iterator;
  };
  const stateMethods = {
    add(value) {
      const record = branded(stateRecords, this); required(arguments.length, 1);
      const name = string(value);
      if (!record.values.has(name)) {
        record.values.add(name);
        record.customStateChanged(record.element, name);
      }
      return this;
    },
    clear() {
      const record = branded(stateRecords, this);
      if (record.values.size) {
        record.values.clear();
        record.customStateChanged(record.element, null);
      }
    },
    delete(value) {
      const record = branded(stateRecords, this); required(arguments.length, 1);
      const name = string(value), removed = record.values.delete(name);
      if (removed) record.customStateChanged(record.element, name);
      return removed;
    },
    has(value) {
      const record = branded(stateRecords, this); required(arguments.length, 1);
      return record.values.has(string(value));
    },
    entries() {return iterate(this, true);},
    values() {return iterate(this, false);},
    forEach(callback, thisArg = undefined) {
      const record = branded(stateRecords, this); required(arguments.length, 1);
      if (typeof callback !== 'function') throw error('TypeError', 'Callback must be callable');
      record.values.forEach(value => Reflect.apply(callback, thisArg, [value, value, this]));
    },
  };
  Object.defineProperty(CustomStateSet.prototype, 'size', {get() {return branded(stateRecords, this).values.size;}, enumerable: true, configurable: true});
  for (const [key, value] of Object.entries(stateMethods)) Object.defineProperty(CustomStateSet.prototype, key, {value, writable: true, enumerable: true, configurable: true});
  for (const key of ['keys', Symbol.iterator]) Object.defineProperty(CustomStateSet.prototype, key, {value: stateMethods.values, writable: true, enumerable: true, configurable: true});

  Object.defineProperties(ElementInternals.prototype, {
    shadowRoot: {get() {const record = branded(internalsRecords, this); return record.realm.wrap(record.shadowRootOf(record.element));}, enumerable: true, configurable: true},
    states: {get() {return branded(internalsRecords, this).states;}, enumerable: true, configurable: true},
  });
  const formTarget = record => {
    ensureCustomElementFormState(record.element, error);
    return record.element;
  };
  const validityChanged = record => {
    record.element[S.clearCache]();
    record.realm.hooks?.touch?.(record.element, [':valid', ':invalid']);
  };
  const formMethods = {
    setFormValue(value, state) {
      const record = branded(internalsRecords, this); required(arguments.length, 1);
      const converted = formControlValue(value, error);
      const restore = arguments.length < 2 ? converted : formControlValue(state, error);
      setCustomElementFormValue(formTarget(record), converted, restore, error);
    },
    setValidity(flags, message = '', anchor = undefined) {
      const record = branded(internalsRecords, this); required(arguments.length, 1);
      if (flags != null && !object(flags)) throw error('TypeError', 'Validity flags must be a dictionary');
      const converted = {};
      for (const name of customElementValidityFlags) converted[name] = Boolean(flags?.[name]);
      message = string(message);
      let native = null;
      if (anchor !== undefined) {
        native = element(anchor);
        if (native.namespaceURI !== HTML_NAMESPACE) throw error('TypeError', 'Expected an HTMLElement anchor');
      }
      setCustomElementValidity(formTarget(record), converted, message, native, error);
      validityChanged(record);
    },
    checkValidity() {return checkCustomElementValidity(formTarget(branded(internalsRecords, this)));},
    reportValidity() {
      const record = branded(internalsRecords, this);
      return checkCustomElementValidity(formTarget(record), (anchor, message) => {
        record.focusValidationAnchor(record.element, anchor);
        record.realm.hooks?.reportValidation?.(anchor, message);
      });
    },
  };
  for (const [key, value] of Object.entries(formMethods))
    Object.defineProperty(ElementInternals.prototype, key, {value, writable:true, enumerable:true, configurable:true});
  const formGetters = {
    form() {const record = branded(internalsRecords, this); return record.realm.wrap(customElementFormOwner(formTarget(record)));},
    willValidate() {return customElementWillValidate(formTarget(branded(internalsRecords, this)));},
    validationMessage() {return customElementValidationMessage(formTarget(branded(internalsRecords, this)));},
    validity() {
      const record = branded(internalsRecords, this), target = formTarget(record);
      if (!record.validity) {
        const source = {};
        for (const key of [...customElementValidityFlags, 'valid'])
          Object.defineProperty(source, key, {get:() => customElementValidity(target)[key]});
        record.validity = record.realm.wrapValidity(source);
      }
      return record.validity;
    },
    labels() {
      const record = branded(internalsRecords, this), target = formTarget(record);
      record.labelQuery ??= () => labelCollectionQuery(target)?.() ?? [];
      return record.realm.live(record.labelQuery);
    },
  };
  for (const [key, get] of Object.entries(formGetters))
    Object.defineProperty(ElementInternals.prototype, key, {get, enumerable:true, configurable:true});
  const changedAria = (record, key) => record.ariaChanged(record.element, key);
  for (const key of ariaStrings) Object.defineProperty(ElementInternals.prototype, key, {
    get() {return branded(internalsRecords, this).aria.get(key) ?? null;},
    set(value) {
      const record = branded(internalsRecords, this), converted = value == null ? null : string(value);
      if ((record.aria.get(key) ?? null) === converted) return;
      if (converted === null) record.aria.delete(key); else record.aria.set(key, converted);
      changedAria(record, key);
    }, enumerable: true, configurable: true,
  });
  const inScope = (record, target) => composedRoot(target) === composedRoot(record.element);
  const reflectedElements = (record, key) => {
    const value = record.aria.get(key);
    if (value == null) return null;
    if (key === 'ariaActiveDescendantElement') return inScope(record, value) ? record.realm.wrap(value) : null;
    const nodes = value.nodes.filter(target => inScope(record, target));
    if (!value.visible || nodes.length !== value.visible.length || nodes.some((target, index) => target !== value.visible[index])) {
      const array = new record.Array(nodes.length);
      for (let index = 0; index < nodes.length; index++) array[index] = record.realm.wrap(nodes[index]);
      value.visible = nodes;
      value.frozen = Object.freeze(array);
    }
    return value.frozen;
  };
  Object.defineProperty(ElementInternals.prototype, 'ariaActiveDescendantElement', {
    get() {return reflectedElements(branded(internalsRecords, this), 'ariaActiveDescendantElement');},
    set(value) {
      const record = branded(internalsRecords, this), native = value == null ? null : element(value);
      if ((record.aria.get('ariaActiveDescendantElement') ?? null) === native) return;
      if (native === null) record.aria.delete('ariaActiveDescendantElement'); else record.aria.set('ariaActiveDescendantElement', native);
      changedAria(record, 'ariaActiveDescendantElement');
    }, enumerable: true, configurable: true,
  });
  for (const key of ariaArrays) Object.defineProperty(ElementInternals.prototype, key, {
    get() {return reflectedElements(branded(internalsRecords, this), key);},
    set(value) {
      const record = branded(internalsRecords, this);
      if (value == null) {
        if (record.aria.delete(key)) changedAria(record, key);
        return;
      }
      if (!object(value)) throw error('TypeError', 'Expected a sequence of Elements');
      const method = value[Symbol.iterator];
      if (typeof method !== 'function') throw error('TypeError', 'Expected an iterable sequence of Elements');
      // Convert transactionally, capturing iterator methods once. Explicit
      // protocol validation keeps generated TypeErrors in the page realm.
      const iterator = Reflect.apply(method, value, []);
      if (!object(iterator)) throw error('TypeError', 'Iterator must be an object');
      const next = iterator.next;
      if (typeof next !== 'function') throw error('TypeError', 'Iterator next must be callable');
      const nodes = [];
      while (true) {
        const step = Reflect.apply(next, iterator, []);
        if (!object(step)) throw error('TypeError', 'Iterator result must be an object');
        if (step.done) break;
        const item = step.value;
        try {nodes.push(element(item));}
        catch (failure) {
          // IteratorClose with an abrupt completion preserves the original
          // conversion error even if return itself throws.
          try {const close = iterator.return; if (typeof close === 'function') Reflect.apply(close, iterator, []);} catch {}
          throw failure;
        }
      }
      record.aria.set(key, {nodes, visible: null, frozen: null});
      changedAria(record, key);
    }, enumerable: true, configurable: true,
  });

  const operations = {
    attachInternals() {
      const native = element(this);
      if (native.namespaceURI !== HTML_NAMESPACE) throw error('TypeError', 'Expected an HTMLElement');
      const definition = definitionOf(native);
      if (!definition || !definition.autonomous || definition.disableInternals ||
          !['precustomized', 'custom'].includes(definition.state) || attached.has(native))
        throw error('NotSupportedError', 'Element internals are unavailable or already attached');
      const internals = Object.create(ElementInternals.prototype), states = Object.create(CustomStateSet.prototype);
      const record = {element: native, internals, states, values: new Set(), aria: new Map(), realm,
        Array: intrinsics.Array, shadowRootOf, customStateChanged, ariaChanged, focusValidationAnchor};
      attached.set(native, record); internalsRecords.set(internals, record); stateRecords.set(states, record);
      return internals;
    },
  };
  for (const C of [ElementInternals, CustomStateSet]) {
    Object.defineProperty(C, 'prototype', {writable: false});
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value: C.name, configurable: true});
  }
  return {
    globals: {ElementInternals, CustomStateSet},
    attachInternals: operations.attachInternals,
    hasState: hasCustomState,
    // An accessibility consumer applies the element's authored attributes
    // before consulting these defaults. Merely reading a default never
    // changes DOM attributes, dispatches reactions, or invalidates layout.
    defaultAriaValue(native, key) {
      const record = attached.get(native);
      if (!record) return null;
      return key === 'ariaActiveDescendantElement' || ariaArrays.includes(key)
        ? reflectedElements(record, key) : record.aria.get(key) ?? null;
    },
    initialize(global) {
      intrinsics = {Object: global.Object, Array: global.Array, Function: global.Function,
        TypeError: global.TypeError, DOMException: global.DOMException};
      const arrayIterator = Reflect.apply(global.Array.prototype.values, new global.Array(), []);
      Object.setPrototypeOf(iteratorPrototype, Object.getPrototypeOf(Object.getPrototypeOf(arrayIterator)));
      const prototypes = [ElementInternals.prototype, CustomStateSet.prototype, iteratorPrototype];
      for (const C of [ElementInternals, CustomStateSet]) {
        Object.setPrototypeOf(C, global.Function.prototype);
        Object.setPrototypeOf(C.prototype, global.Object.prototype);
      }
      for (const prototype of prototypes) for (const key of Reflect.ownKeys(prototype)) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
        for (const value of [descriptor.value, descriptor.get, descriptor.set])
          if (typeof value === 'function') Object.setPrototypeOf(value, global.Function.prototype);
      }
      Object.setPrototypeOf(operations.attachInternals, global.Function.prototype);
    },
  };
}

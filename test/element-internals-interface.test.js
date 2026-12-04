import {test, expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createElementInternalsInterface, hasCustomState} from '../lib/renderer/element-internals.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';

const natives = new WeakMap(), definitions = new WeakMap(), availableRoots = new WeakMap();
function fixture() {
  const {window, document} = parseHTMLDocument('<!doctype html><body></body>');
  const wrappers = new WeakMap(), stateChanges = [], ariaChanges = [], focusReports = [];
  const realm = {wrap(node) {
    if (node == null) return null;
    let wrapper = wrappers.get(node);
    if (!wrapper) {wrapper = {}; wrappers.set(node, wrapper); natives.set(wrapper, node);}
    return wrapper;
  }};
  const global = runInNewContext(`({Object,Array,Function,TypeError,DOMException:class DOMException extends Error {
    constructor(message,name){super(message);this.name=name;}
  }})`);
  const api = createElementInternalsInterface({realm, nodeOf: value => natives.get(value),
    definitionOf: node => definitions.get(node), shadowRootOf: node => availableRoots.get(node) ?? null,
    customStateChanged: (node, key) => stateChanges.push([node, key]),
    ariaChanged: (node, key) => ariaChanges.push([node, key]),
    focusValidationAnchor: (node, anchor) => focusReports.push([node, anchor])});
  api.initialize(global); Object.assign(global, api.globals);
  const custom = (options = {}) => {
    const node = document.createElement('x-control');
    definitions.set(node, {state: 'custom', autonomous: true, disableInternals: false, ...options});
    return {node, wrapper: realm.wrap(node)};
  };
  return {document, realm, global, api, custom, stateChanges, ariaChanges, focusReports, close: () => window.happyDOM.close()};
}

test('borrowed form reporting uses the target internals document hooks', () => {
  const a=fixture(),b=fixture();
  try {
    const {node,wrapper}=a.custom();
    customElementStates.set(node,{state:'custom',autonomous:true,definition:{formAssociated:true}});
    a.document.body.append(node);
    const internals=a.api.attachInternals.call(wrapper);
    internals.setValidity({customError:true},'invalid');
    expect(b.global.ElementInternals.prototype.reportValidity.call(internals)).toBe(false);
    expect(a.focusReports).toEqual([[node,node]]);
    expect(b.focusReports).toEqual([]);
  } finally {a.close();b.close();}
});
function errorName(callback, name, Constructor) {
  let caught;
  try {callback();} catch (error) {caught = error;}
  expect(caught).toBeInstanceOf(Constructor);
  expect(caught.name).toBe(name);
}

test('ElementInternals attaches only once to a constructed autonomous element, including borrowed methods', () => {
  const a = fixture(), b = fixture();
  try {
    const {api, global} = a;
    const first = a.custom({state: 'precustomized'});
    const value = api.attachInternals.call(first.wrapper);
    expect(value).toBeInstanceOf(global.ElementInternals);
    expect(Object.prototype.toString.call(value)).toBe('[object ElementInternals]');
    expect(Object.keys(value)).toEqual([]);
    errorName(() => b.api.attachInternals.call(first.wrapper), 'NotSupportedError', b.global.DOMException);
    for (const options of [{state:'undefined'}, {state:'failed'}, {state:'uncustomized'}, {autonomous:false}, {disableInternals:true}]) {
      errorName(() => api.attachInternals.call(a.custom(options).wrapper), 'NotSupportedError', global.DOMException);
    }
    for (const node of [a.document.createElement('div'), a.document.createElement('x-undefined')])
      errorName(() => api.attachInternals.call(a.realm.wrap(node)), 'NotSupportedError', global.DOMException);
    for (const receiver of [{}, null, a.realm.wrap(a.document), a.realm.wrap(a.document.createElementNS('http://www.w3.org/2000/svg', 'svg'))])
      expect(() => api.attachInternals.call(receiver)).toThrow(global.TypeError);
    for (const C of [global.ElementInternals, global.CustomStateSet]) {
      expect(() => new C()).toThrow(global.TypeError);
      expect(() => C()).toThrow(global.TypeError);
      expect(Object.getPrototypeOf(C)).toBe(global.Function.prototype);
      expect(Object.getPrototypeOf(C.prototype)).toBe(global.Object.prototype);
      expect(Object.getOwnPropertyDescriptor(C, 'prototype').writable).toBeFalse();
    }
    expect(() => new api.attachInternals()).toThrow();
    const statesGetter = Object.getOwnPropertyDescriptor(global.ElementInternals.prototype, 'states').get;
    for (const fake of [{}, Object.create(global.ElementInternals.prototype), new Proxy(value, {})])
      expect(() => statesGetter.call(fake)).toThrow(global.TypeError);
    const captured = global.TypeError; global.TypeError = function() {throw 'replaced';};
    expect(() => statesGetter.call({})).toThrow(captured);
  } finally {a.close(); b.close();}
});

test('CustomStateSet has live branded set operations and invalidates only changed membership', () => {
  const a = fixture(), b = fixture();
  try {
    const {node, wrapper} = a.custom();
    expect(hasCustomState(node, 'active')).toBeFalse();
    const internals = a.api.attachInternals.call(wrapper), states = internals.states;
    expect(states).toBe(internals.states);
    expect(states).toBeInstanceOf(a.global.CustomStateSet);
    expect(Object.prototype.toString.call(states)).toBe('[object CustomStateSet]');
    expect(states.size).toBe(0);
    expect(states.keys).toBe(states.values);
    expect(states[Symbol.iterator]).toBe(states.values);
    expect(states.supports).toBeUndefined();
    expect(states.add('active')).toBe(states);
    states.add('active'); states.add(''); states.add('--a\tb');
    expect([...states]).toEqual(['active', '', '--a\tb']);
    expect(states.size).toBe(3);
    expect(hasCustomState(node, 'active')).toBeTrue();
    expect(a.stateChanges.map(([, key]) => key)).toEqual(['active', '', '--a\tb']);
    expect(states.delete('missing')).toBeFalse();
    const iterator = states.entries();
    expect(iterator[Symbol.iterator]()).toBe(iterator);
    const pair = iterator.next();
    expect(Object.getPrototypeOf(pair)).toBe(a.global.Object.prototype);
    expect(pair.value).toBeInstanceOf(a.global.Array);
    expect(Array.from(pair.value)).toEqual(['active', 'active']);
    states.delete(''); states.add('later');
    expect(Array.from(iterator, pair => Array.from(pair))).toEqual([['--a\tb', '--a\tb'], ['later', 'later']]);
    expect(iterator.next()).toMatchObject({done:true, value:undefined});
    states.add('after-end'); expect(iterator.next().done).toBeTrue();
    const context = {}, seen = [];
    states.forEach(function(value, key, owner) {
      expect(this).toBe(context); expect(owner).toBe(states); expect(value).toBe(key);
      seen.push(value);
      if (value === 'active') {states.delete('--a\tb'); states.add('from-callback');}
    }, context);
    expect(seen).toEqual(['active', 'later', 'after-end', 'from-callback']);
    b.global.CustomStateSet.prototype.add.call(states, 'cross-realm');
    expect(a.stateChanges.at(-1)).toEqual([node, 'cross-realm']);
    expect(b.stateChanges).toEqual([]);
    states.clear(); const count = a.stateChanges.length; states.clear();
    expect(a.stateChanges.length).toBe(count);
    expect(states.size).toBe(0); expect(hasCustomState(node, 'active')).toBeFalse();
    const marker = {}; let caught;
    try {states.add({toString(){throw marker;}});} catch (error) {caught = error;}
    expect(caught).toBe(marker);
    for (const method of ['add', 'has', 'delete']) {
      expect(() => states[method]()).toThrow(a.global.TypeError);
      expect(() => states[method](Symbol())).toThrow(a.global.TypeError);
      expect(() => b.global.CustomStateSet.prototype[method].call({}, 'x')).toThrow(b.global.TypeError);
    }
    for (const value of [null, 1, {}]) expect(() => states.forEach(value)).toThrow(a.global.TypeError);
    const next = Object.getPrototypeOf(states.values()).next;
    expect(() => next.call({})).toThrow(a.global.TypeError);
    expect(() => new states.add('x')).toThrow();
  } finally {a.close(); b.close();}
});

test('ElementInternals shadow roots use availability rather than public open/closed visibility', () => {
  const a = fixture();
  try {
    for (const mode of ['open', 'closed']) {
      const {node, wrapper} = a.custom(), internals = a.api.attachInternals.call(wrapper);
      expect(internals.shadowRoot).toBeNull();
      const root = node.attachShadow({mode}); availableRoots.set(node, root);
      expect(internals.shadowRoot).toBe(a.realm.wrap(root));
      if (mode === 'closed') expect(node.shadowRoot).toBeNull();
    }
    const old = a.custom(); old.node.attachShadow({mode:'closed'});
    expect(a.api.attachInternals.call(old.wrapper).shadowRoot).toBeNull();
  } finally {a.close();}
});

test('ElementInternals ARIA defaults are nullable strings without attribute mutations', () => {
  const a = fixture();
  try {
    const {node, wrapper} = a.custom(), internals = a.api.attachInternals.call(wrapper);
    expect(internals.role).toBeNull(); expect(internals.ariaLabel).toBeNull();
    internals.role = 'button'; internals.ariaLabel = 42;
    expect(internals.ariaLabel).toBe('42');
    expect(node.attributes.length).toBe(0);
    node.setAttribute('role', 'checkbox'); node.setAttribute('aria-label', 'authored');
    expect(internals.role).toBe('button');
    expect(a.api.defaultAriaValue(node, 'ariaLabel')).toBe('42');
    internals.ariaLabel = '42'; expect(a.ariaChanges.length).toBe(2);
    internals.ariaLabel = undefined; expect(internals.ariaLabel).toBeNull();
    expect(node.getAttribute('aria-label')).toBe('authored');
    expect(() => {internals.role = Symbol();}).toThrow(a.global.TypeError);
    expect(internals.role).toBe('button');
    expect('ariaErrorMessageElement' in internals).toBeFalse();
    errorName(() => internals.form, 'NotSupportedError', a.global.DOMException);
    errorName(() => internals.setValidity({}), 'NotSupportedError', a.global.DOMException);
  } finally {a.close();}
});

test('ElementInternals ARIA references track composed roots and frozen array identity atomically', () => {
  const a = fixture();
  try {
    const {node, wrapper} = a.custom(); a.document.body.append(node);
    const internals = a.api.attachInternals.call(wrapper), target = a.document.createElement('span');
    const targetWrapper = a.realm.wrap(target);
    internals.ariaActiveDescendantElement = targetWrapper;
    expect(internals.ariaActiveDescendantElement).toBeNull();
    a.document.body.append(target);
    expect(internals.ariaActiveDescendantElement).toBe(targetWrapper);
    const ownShadow = node.attachShadow({mode:'closed'}), shadowChild = a.document.createElement('b');
    ownShadow.append(shadowChild);
    const shadowWrapper = a.realm.wrap(shadowChild), input = [targetWrapper, shadowWrapper];
    internals.ariaLabelledByElements = input; input.length = 0;
    const first = internals.ariaLabelledByElements;
    expect(first).toBeInstanceOf(a.global.Array); expect(Object.isFrozen(first)).toBeTrue();
    expect(Array.from(first)).toEqual([targetWrapper, shadowWrapper]);
    expect(first).toBe(internals.ariaLabelledByElements);
    target.remove();
    expect(internals.ariaActiveDescendantElement).toBeNull();
    const filtered = internals.ariaLabelledByElements;
    expect(Array.from(filtered)).toEqual([shadowWrapper]);
    expect(filtered).toBe(internals.ariaLabelledByElements);
    expect(Array.from(first)).toEqual([targetWrapper, shadowWrapper]);
    a.document.body.append(target);
    expect(Array.from(internals.ariaLabelledByElements)).toEqual([targetWrapper, shadowWrapper]);
    const stable = internals.ariaLabelledByElements; let closed = false, getterCalls = 0;
    const iterable = {get [Symbol.iterator]() {getterCalls++; return function*() {
      try {yield targetWrapper; yield {}; } finally {closed = true;}
    };}};
    expect(() => {internals.ariaLabelledByElements = iterable;}).toThrow(a.global.TypeError);
    expect(closed).toBeFalse(); expect(getterCalls).toBe(1);
    expect(internals.ariaLabelledByElements).toBe(stable);
    for (const value of [{}, 1, 'text', [null], [a.realm.wrap(a.document)],
      {[Symbol.iterator]() {return 1;}},
      {[Symbol.iterator]() {return {next:null};}},
      {[Symbol.iterator]() {return {next() {return 1;}};}}])
      expect(() => {internals.ariaLabelledByElements = value;}).toThrow(a.global.TypeError);
    internals.ariaLabelledByElements = []; expect(Array.from(internals.ariaLabelledByElements)).toEqual([]);
    expect(internals.ariaLabelledByElements).toBe(internals.ariaLabelledByElements);
    internals.ariaLabelledByElements = null; expect(internals.ariaLabelledByElements).toBeNull();
    internals.ariaActiveDescendantElement = null; expect(internals.ariaActiveDescendantElement).toBeNull();
    node.remove(); internals.ariaActiveDescendantElement = shadowWrapper;
    expect(internals.ariaActiveDescendantElement).toBe(shadowWrapper);
    internals.ariaActiveDescendantElement = targetWrapper;
    expect(internals.ariaActiveDescendantElement).toBeNull();
    expect(node.attributes.length).toBe(0);
  } finally {a.close();}
});

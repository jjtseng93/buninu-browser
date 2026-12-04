import * as workerThreads from 'node:worker_threads';
import NativeRegistry from '../../vendor/happy-dom/packages/happy-dom/src/custom-element/CustomElementRegistry.ts';
import CustomElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/custom-element/CustomElementUtility.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {encodingString} from './encoding-string.js';
import {customElementStates} from '../happy-dom/custom-element-state.js';
import {registerGlobalRegistry, registryForNode, registryForDocument, registryDescendants,
  initializeRegistryNodes} from '../happy-dom/custom-element-registry-state.js';

// Shared private brands permit same-origin method borrowing without accepting
// author lookalikes. Values are native identities, never exposed dictionaries.
const records = new WeakMap();
const nativeRecords = new WeakMap();
const nativeClone = globalThis.structuredClone;
let markFacade;

// Some older Bun releases expose worker_threads functions before implementing
// them. Probe a private object once, not author data, before choosing the cheap
// native marker. It is permanent and checked before clone traverses expandos.
export function registryFacadeMarker(mark = workerThreads.markAsUncloneable) {
  if (typeof mark === 'function') {
    const probe = {};
    let supported = false;
    try {
      mark(probe);
      try { nativeClone({nested: probe}); }
      catch (error) { supported = error?.name === 'DataCloneError'; }
    } catch {}
    if (supported) return value => {mark(value); return value;};
  }
  return value => new Proxy(value, {});
}
function registryFacade(value) {
  return (markFacade ??= registryFacadeMarker())(value);
}
export function isCustomElementRegistry(value) {return records.has(value);}

const HTML = 'http://www.w3.org/1999/xhtml';
const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');

export function publicRegistryForNode(node) {
  return nativeRecords.get(registryForNode(node))?.facade ?? null;
}

export function nativeRegistryFrom(value, fail) {
  if (value === null) return null;
  const record = records.get(value);
  if (!record) throw fail('TypeError', 'Expected a CustomElementRegistry');
  return record.native;
}

export function checkRegistryDocument(registry, document, fail) {
  const record = nativeRecords.get(registry);
  if (record?.global && registry !== registryForDocument(document))
    throw fail('NotSupportedError', 'A global registry belongs to another document');
}

export function definitionForNode(node) {
  const record = nativeRecords.get(registryForNode(node));
  return record?.definitions.get(record.constructors.get(node[S.isValue] ?? node[S.localName]));
}

// definitionOperations(record) returns the existing Adapter/lifecycle definition
// implementation specialized to this record, plus upgrade(element). It is not
// a page callback. Its errors argument belongs to the invoked interface realm.
export function createCustomElementRegistryInterface({window, nodeOf, definitionOperations,
  globalConstructors = new Map(), globalDefinitions = new WeakMap()}) {
  let intrinsics = {Object, Function, Promise, TypeError, DOMException};
  const fail = (name, message) => name === 'TypeError'
    ? new intrinsics.TypeError(message) : new intrinsics.DOMException(message, name);
  const string = value => encodingString(value, fail);
  const required = (count, minimum) => {if (count < minimum) throw fail('TypeError', 'Missing required argument');};
  const recordOf = self => {const record = records.get(self);if (!record) throw fail('TypeError', 'Illegal invocation');return record;};
  const nodeArgument = value => {const node = nodeOf(value);if (!node) throw fail('TypeError', 'Expected a Node');return node;};

  function create(facade, native, global) {
    const record = {facade, native, global, document:window.document,
      constructors:global ? globalConstructors : new Map(),
      definitions:global ? globalDefinitions : new WeakMap(), promises:new Map()};
    record.operations = definitionOperations(record);
    records.set(facade, record);nativeRecords.set(native, record);
    return record;
  }
  function CustomElementRegistry() {
    if (!new.target) throw fail('TypeError', "CustomElementRegistry requires 'new'");
    const facade = registryFacade(this);
    create(facade, new NativeRegistry(window), false);
    return facade;
  }
  const methods = {
    define(name, constructor, options = undefined) {
      const record = recordOf(this);required(arguments.length, 2);
      const tag = string(name);
      if (typeof constructor !== 'function') throw fail('TypeError', 'Expected a constructor callback');
      if (options != null && !object(options)) throw fail('TypeError', 'Invalid definition options');
      const extension = options?.extends;
      const converted = extension === undefined ? undefined : {extends:string(extension)};
      record.operations.define(tag, constructor, converted, fail);
    },
    get(name) {
      const record = recordOf(this);required(arguments.length, 1);
      return record.constructors.get(string(name));
    },
    getName(constructor) {
      const record = recordOf(this);required(arguments.length, 1);
      if (typeof constructor !== 'function') throw fail('TypeError', 'Expected a constructor callback');
      return record.definitions.get(constructor)?.name ?? null;
    },
    whenDefined(name) {
      // Promise-returning WebIDL operations reject even for receiver and
      // argument conversion errors. Cache only pending requests by registry.
      try {
        const record = recordOf(this);required(arguments.length, 1);
        const tag = string(name);
        if (!CustomElementUtility.isValidCustomElementName(tag)) throw fail('SyntaxError', 'Invalid custom element name');
        const defined = record.constructors.get(tag);
        if (defined !== undefined) return intrinsics.Promise.resolve(defined);
        let promise = record.promises.get(tag);
        if (!promise) {
          promise = new intrinsics.Promise((resolve, reject) => {
            record.native.whenDefined(tag).then(() => {
              record.promises.delete(tag);resolve(record.constructors.get(tag));
            }, reject);
          });
          record.promises.set(tag, promise);
        }
        return promise;
      } catch (error) { return intrinsics.Promise.reject(error); }
    },
    upgrade(root) {
      const record = recordOf(this);required(arguments.length, 1);
      const candidates = registryDescendants(nodeArgument(root), true).filter(node =>
        node[S.nodeType] === 1 && node[S.namespaceURI] === HTML
        && registryForNode(node) === record.native && !customElementStates.has(node));
      for (const node of candidates)
        if (registryForNode(node) === record.native && !customElementStates.has(node)) record.operations.upgrade(node);
    },
    initialize(root) {
      const record = recordOf(this);required(arguments.length, 1);
      const node = nodeArgument(root), document = node[S.nodeType] === 9 ? node : node[S.ownerDocument];
      checkRegistryDocument(record.native, document, fail);
      const candidates = initializeRegistryNodes(record.native, node);
      for (const candidate of candidates)
        if (candidate[S.namespaceURI] === HTML && registryForNode(candidate) === record.native
          && !customElementStates.has(candidate)) {
          record.operations.upgrade(candidate);
          // Newly associated connected waiting elements must also participate
          // in subsequent define(), even when their definition is not here yet.
          if (!customElementStates.has(candidate) && candidate[S.isConnected]) candidate[S.connectedToDocument]();
        }
    },
  };
  for (const [name, value] of Object.entries(methods))
    Object.defineProperty(CustomElementRegistry.prototype, name, {value, writable:true, enumerable:true, configurable:true});
  Object.defineProperty(CustomElementRegistry, 'prototype', {writable:false});
  Object.defineProperty(CustomElementRegistry.prototype, Symbol.toStringTag, {value:'CustomElementRegistry', configurable:true});
  const customElements = registryFacade(Object.create(CustomElementRegistry.prototype));
  registerGlobalRegistry(window.document, window.customElements);
  create(customElements, window.customElements, true);
  return {
    globals:{CustomElementRegistry, customElements},
    initializeIntrinsics(page) {
      intrinsics = {Object:page.Object, Function:page.Function, Promise:page.Promise,
        TypeError:page.TypeError, DOMException:page.DOMException};
      Object.setPrototypeOf(CustomElementRegistry, page.Function.prototype);
      Object.setPrototypeOf(CustomElementRegistry.prototype, page.Object.prototype);
      for (const fn of Object.values(methods)) Object.setPrototypeOf(fn, page.Function.prototype);
    },
  };
}

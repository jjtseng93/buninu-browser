import {parsePropertySyntax} from './property-syntax.js';
import {registeredPropertyValue} from './registered-property-values.js';

const documents = new WeakMap();
export const propertyRegistryFor = document => documents.get(document);
export function ensurePropertyRegistry(document) {
  let registry = documents.get(document);
  if (!registry) documents.set(document, registry = new PropertyRegistry());
  return registry;
}

// One registry per document. Construct lazily at the first registration; it
// owns compiled descriptions, never page-owned descriptor objects or methods.
export class PropertyRegistry {
  #registered = new Map();
  #version = 0;
  get version() { return this.#version; }
  get size() { return this.#registered.size; }
  get(name) { return this.#registered.get(name); }
  values() { return this.#registered.values(); }

  /** Inputs have already undergone Web IDL dictionary conversion. */
  register({name, syntax = '*', inherits, initialValue}, options = {}) {
    const fail = (kind, message) => {throw options.error?.(kind, message) ?? new DOMException(message, kind);};
    if (name.length < 3 || !name.startsWith('--')) fail('SyntaxError','Custom property names must start with --');
    // Duplicate detection precedes syntax/initial validation, as in Blink's
    // PropertyRegistration::registerProperty and the registration algorithm.
    if (this.#registered.has(name)) fail('InvalidModificationError','Custom property is already registered');
    const compiled = parsePropertySyntax(syntax);
    if (!compiled) fail('SyntaxError','Invalid custom property syntax');
    let initial = null;
    if (initialValue !== undefined) {
      initial = registeredPropertyValue(compiled, initialValue, {...options,initial:true});
      if (initial === null) fail('SyntaxError','Initial value is invalid or depends on element context');
    } else if (!compiled.universal) fail('SyntaxError','This syntax requires an initial value');
    const registration = Object.freeze({name,syntax:compiled,inherits,initial,initialSource:initialValue});
    this.#registered.set(name, registration);
    this.#version++;
    return registration;
  }
}

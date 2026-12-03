import {registeredPropertyValue} from './registered-property-values.js';

// Initial values are shared by all elements of a document. Resolve contextual
// units once per registry generation / viewport context, never per element.
// Universal values remain unparsed, including text that resembles a length.
const cache = new WeakMap();
export function computedPropertyInitials(registry, contextKey, options) {
  if (!registry?.size) return registry;
  const version = registry.version ?? 0;
  const previous = cache.get(registry);
  if (previous?.version === version && previous.key === contextKey) return previous.result;
  let result = registry;
  for (const entry of registry.values()) {
    if (entry.syntax.universal || entry.initialSource === undefined) continue;
    const initial = registeredPropertyValue(entry.syntax, entry.initialSource, options);
    if (initial === entry.initial) continue;
    if (result === registry) result = new Map([...registry.values()].map(entry => [entry.name, entry]));
    result.set(entry.name, Object.freeze({...entry, initial}));
  }
  cache.set(registry, {version, key:contextKey, result});
  return result;
}

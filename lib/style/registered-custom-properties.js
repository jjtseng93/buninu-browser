import {registeredPropertyValue} from './registered-property-values.js';
import {trimCSSWhitespace} from './css-value-tokens.js';

// Selected only for documents with a registry. Resolve registered values
// before substituting them, so aliases receive computed tokens (1in -> 96px).
export function registeredCustomProperties(inherited, declarations, registry, substitute, options = {}, lowerLayers) {
  const result = new Map(inherited), local = new Map(), resolved = new Set();
  const active = new Set(), invalid = new Set();
  const lookup = {get:resolve};
  const valueOptions = options.resolveRelative ? {...options,resolveRelative:value=>options.resolveRelative(value,lookup)} : options;
  const inheritedValue = registration => inherited.get(registration.name) ?? registration.initial;
  const defaultValue = registration => registration.inherits ? inheritedValue(registration) : registration.initial;
  for (const registration of registry.values()) {
    const value = defaultValue(registration);
    if (value == null) result.delete(registration.name); else result.set(registration.name, value);
  }
  for (const declaration of declarations.values()) if (declaration.name.startsWith('--')) local.set(declaration.name, declaration.value);
  function resolve(name) {
    if (resolved.has(name) || !local.has(name)) return result.get(name);
    const registration = registry.get(name);
    if (active.has(name)) {
      let cycle = false;
      for (const entry of active) {cycle ||= entry === name;if (cycle) invalid.add(entry);}
      return null;
    }
    if (active.size >= 256) return null;
    active.add(name);
    let value = substitute(local.get(name), {get:resolve});
    if (/^revert-layer$/i.test(value)) {
      for (const lower of lowerLayers?.(name) ?? []) {
        value = substitute(lower.value, {get:resolve});
        if (!/^revert-layer$/i.test(value)) break;
      }
    }
    if (value != null) value = trimCSSWhitespace(value);
    active.delete(name);
    if (invalid.has(name)) value = null;
    else if (/^inherit$/i.test(value)) value = registration ? inheritedValue(registration) : inherited.get(name);
    else if (/^(?:unset|revert|revert-layer)$/i.test(value)) value = registration ? defaultValue(registration) : inherited.get(name);
    else if (/^initial$/i.test(value)) value = registration?.initial;
    else if (value != null && registration) value = registeredPropertyValue(registration.syntax, value, valueOptions);
    if (value == null && registration && !registration.syntax.universal) value = defaultValue(registration);
    if (value == null) result.delete(name); else result.set(name, value);
    resolved.add(name);
    return value;
  }
  for (const name of local.keys()) resolve(name);
  return result;
}

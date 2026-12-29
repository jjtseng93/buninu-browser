import {registeredPropertyValue} from './registered-property-values.js';
import {trimCSSWhitespace} from './css-value-tokens.js';
import {copyAttributeTaint,isAttributeTainted,setAttributeTaint} from './attribute-values.js';

// Selected only for documents with a registry. Resolve registered values
// before substituting them, so aliases receive computed tokens (1in -> 96px).
export function registeredCustomProperties(inherited, declarations, registry, substitute, options = {}, lowerLayers) {
  // Computed maps are immutable after publication. Most descendants do not
  // change a variable, so keep their parent's map until the first real write.
  let result = inherited;
  const local = new Map(), resolved = new Set();
  function store(name, value, tainted=false) {
    if (value == null ? !result.has(name) : result.get(name) === value && isAttributeTainted(result,name)===tainted) return;
    if (result === inherited) {
      result = new Map();
      // SES wraps iteration; forEach avoids its per-entry iterator overhead.
      inherited.forEach((value, key) => result.set(key, value));
      copyAttributeTaint(inherited,result);
    }
    if (value == null) result.delete(name); else result.set(name, value);
    setAttributeTaint(result,name,value!=null&&tainted);
  }
  const active = new Set(), invalid = new Set();
  // A typed length can depend on a native property such as font-size while
  // that property's var() expression depends on this length. Keep both kinds
  // of nodes on the same stack; fallbacks cannot revive a cycle participant.
  const lookup = {get:resolve, dependency,isTainted:name=>isAttributeTainted(result,name)};
  const valueOptions = options.resolveRelative ? {...options,resolveRelative:value=>options.resolveRelative(value,lookup)} : options;
  if(options.resolveScheme&&valueOptions!==options)valueOptions.resolveScheme=()=>options.resolveScheme(lookup);
  const inheritedValue = registration => inherited.get(registration.name) ?? registration.initial;
  const defaultValue = registration => registration.inherits ? inheritedValue(registration) : registration.initial;
  for (const registration of registry.values()) {
    const value = defaultValue(registration);
    store(registration.name, value,registration.inherits&&isAttributeTainted(inherited,registration.name));
  }
  for (const declaration of declarations.values()) if (declaration.name.startsWith('--')) local.set(declaration.name, declaration.value);
  function cycle(name) {
    let inside = false;
    for (const entry of active) {inside ||= entry === name;if (inside) invalid.add(entry);}
  }
  function dependency(name, compute) {
    if (active.has(name)) cycle(name);
    if (invalid.has(name)) return;
    active.add(name);
    try {
      const value = compute();
      return invalid.has(name) ? undefined : value;
    } finally { active.delete(name); }
  }
  function resolve(name) {
    if (resolved.has(name) || !local.has(name)) return result.get(name);
    const registration = registry.get(name);
    if (active.has(name)) {
      cycle(name);
      return null;
    }
    if (active.size >= 256) return null;
    active.add(name);
    const budget={calls:0,custom:true,subject:declarations.get(name)?.attributeSubject,inherited,options:valueOptions};
    let value = substitute(local.get(name), lookup,undefined,undefined,budget);
    if (/^revert-layer$/i.test(value)) {
      for (const lower of lowerLayers?.(name) ?? []) {
        value = substitute(lower.value, lookup,undefined,undefined,budget);
        if (!/^revert-layer$/i.test(value)) break;
      }
    }
    if(value!=null&&!budget.keepTrailing)value=trimCSSWhitespace(value);
    const inherits=/^inherit$/i.test(value)||/^(?:unset|revert|revert-layer)$/i.test(value)&&(!registration||registration.inherits);
    if (invalid.has(name)||budget.unsafeURL&&registration&&!registration.syntax.universal) value = null;
    else if (/^inherit$/i.test(value)) value = registration ? inheritedValue(registration) : inherited.get(name);
    else if (/^(?:unset|revert|revert-layer)$/i.test(value)) value = registration ? defaultValue(registration) : inherited.get(name);
    else if (/^initial$/i.test(value)) value = registration?.initial;
    else if (value != null && registration) value = registeredPropertyValue(registration.syntax, value, valueOptions);
    // Conversion of relative units can discover a native-property cycle,
    // after var() substitution has already completed.
    active.delete(name);
    if (invalid.has(name)) value = null;
    if (value == null && registration && !registration.syntax.universal) value = defaultValue(registration);
    store(name, value,!!budget.taint||!!declarations.get(name)?.attributeTainted||
      inherits&&isAttributeTainted(inherited,name));
    resolved.add(name);
    return value;
  }
  for (const name of local.keys()) resolve(name);
  return result;
}

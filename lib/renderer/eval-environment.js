// Sloppy direct eval can add var/function bindings to its caller. A private
// environment per invocation keeps those bindings out of the page global.
const scopes = new WeakMap();
// Uncurry once so cached reads need no argument array or getter.call lookup.
const invokeGetter = Function.prototype.call.bind(Function.prototype.call);
export function evalEnvironment(global, parent = null, descriptors = {}, onBinding = null) {
  const bindings = Object.create(null);
  const lexical = Object.defineProperties(Object.create(null),descriptors);
  let getters;
  const fallback = parent ?? global;
  // Walk only private eval scopes directly. The first external object
  // still receives normal has/get traps, and lexical getters stay live.
  const scope = {
    // Until a declaration or reflective definition, there is no local
    // property that could shadow a lexical getter. Keep checking after
    // the first one, even if the binding is subsequently deleted.
    mayHaveBindings: false,
    markBound() {
      if (scope.mayHaveBindings) return;
      scope.mayHaveBindings = true;
      onBinding?.();
    },
    defineProperty(target, key, descriptor) {
      scope.markBound();
      return Reflect.defineProperty(target, key, descriptor);
    },
    bindings, lexical, parent, outer: scopes.get(parent), fallback,
    get(target, key) {
      if (scope.mayHaveBindings && Object.hasOwn(target, key)) return target[key];
      // Generated lexical accessors are permanent. Cache only their function,
      // never the live value, and let later eval declarations shadow them.
      const getter = getters?.[key];
      if (getter) return invokeGetter(getter, lexical);
      if (Object.hasOwn(lexical, key)) {
        const descriptor = Object.getOwnPropertyDescriptor(lexical, key);
        if (descriptor.get && !descriptor.configurable)
          (getters ??= Object.create(null))[key] = descriptor.get;
        return lexical[key];
      }
      let base = fallback;
      for (let current = scope.outer; current; current = current.outer) {
        if (Object.hasOwn(current.bindings, key)) return current.bindings[key];
        if (Object.hasOwn(current.lexical, key)) return current.lexical[key];
        base = current.fallback;
      }
      if (key in base) return base[key];
      if (typeof key === 'symbol') return undefined;
      throw new ReferenceError(`${key} is not defined`);
    },
    has(target, key) {
      if (Object.hasOwn(target, key) || Object.hasOwn(lexical, key)) return true;
      let base = fallback;
      for (let current = scope.outer; current; current = current.outer) {
        if (Object.hasOwn(current.bindings, key) || Object.hasOwn(current.lexical, key)) return true;
        base = current.fallback;
      }
      return key in base;
    },
    set(target, key, value) {
      if (Object.hasOwn(target, key)) { target[key] = value; return true; }
      if (Object.hasOwn(lexical, key)) { lexical[key] = value; return true; }
      // Resolve writes through private scopes like reads. Keep the lexical
      // setter receiver and dispatch to the original external object once.
      let base = fallback;
      for (let current = scope.outer; current; current = current.outer) {
        if (Object.hasOwn(current.bindings, key)) { current.bindings[key] = value; return true; }
        if (Object.hasOwn(current.lexical, key)) { current.lexical[key] = value; return true; }
        base = current.fallback;
      }
      base[key] = value;
      return true;
    },
    deleteProperty(target, key) {return Object.hasOwn(target,key) ? delete target[key] : Object.hasOwn(lexical,key) ? false : Reflect.deleteProperty(fallback,key);},
  };
  const proxy = new Proxy(bindings, scope);
  scopes.set(proxy,scope);
  return proxy;
}
// A parent can gain bindings after a closure was created. Check the live
// chain each time, without enumerating empty scopes or retaining names.
export function mayHaveEvalBindings(environment) {
  for (let current = scopes.get(environment); current; current = current.outer)
    if (current.mayHaveBindings) return true;
  return false;
}
export function evalBindingNames(environment) {
  const names = new Set();
  for (let current = scopes.get(environment); current; current = current.outer)
    if (current.mayHaveBindings) for (const name of Object.keys(current.bindings)) names.add(name);
  return names;
}
// A function created inside a with environment can gain an eval binding of
// its own. Stop at the environment outside that with: outer bindings must
// not override properties of the with object.
export function evalBindingOwner(environment,name,boundary=null){
  for (let current = environment; current !== boundary;) {
    const scope = scopes.get(current);
    if (!scope) break;
    if (Object.hasOwn(scope.bindings, name)) return current;
    current = scope.parent;
  }
  return null;
}
export function declareEvalBinding(environment, name) {
  const scope = scopes.get(environment);
  if (!scope) return;
  scope.markBound();
  const target = scope.bindings;
  if (!Object.hasOwn(target,name)) target[name] = undefined;
}

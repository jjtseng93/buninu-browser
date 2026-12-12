// Sloppy direct eval can add var/function bindings to its caller. A private
// environment per invocation keeps those bindings out of the page global.
const targets = new WeakMap();
const parents = new WeakMap();
export function evalEnvironment(global, parent = null, descriptors = {}) {
  const bindings = Object.create(null);
  const lexical = Object.defineProperties(Object.create(null),descriptors);
  const fallback = parent ?? global;
  // A parent eval environment already resolves absent names and symbols.
  // Probing it first walks the same chain once per enclosing scope.
  const nested = targets.has(parent);
  const proxy = new Proxy(bindings, {
    get(target, key) {
      if (Object.hasOwn(target, key)) return target[key];
      if (Object.hasOwn(lexical,key)) return lexical[key];
      if (nested || key in fallback) return fallback[key];
      if (typeof key === 'symbol') return undefined;
      throw new ReferenceError(`${key} is not defined`);
    },
    has: (target, key) => Object.hasOwn(target, key) || Object.hasOwn(lexical,key) || key in fallback,
    set(target, key, value) {
      if (Object.hasOwn(target, key)) target[key] = value;
      else if (Object.hasOwn(lexical,key)) lexical[key] = value;
      else fallback[key] = value;
      return true;
    },
    deleteProperty(target, key) {return Object.hasOwn(target,key) ? delete target[key] : Object.hasOwn(lexical,key) ? false : Reflect.deleteProperty(fallback,key);},
  });
  targets.set(proxy,bindings);
  parents.set(proxy,parent);
  return proxy;
}
export function evalBindingNames(environment) {
  const names = new Set();
  for (let current=environment;targets.has(current);current=parents.get(current))
    for (const name of Object.keys(targets.get(current))) names.add(name);
  return names;
}
// A function created inside a with environment can gain an eval binding of
// its own. Stop at the environment outside that with: outer bindings must
// not override properties of the with object.
export function evalBindingOwner(environment,name,boundary=null){
  for(let current=environment;current!==boundary&&targets.has(current);current=parents.get(current))
    if(Object.hasOwn(targets.get(current),name))return current;
  return null;
}
export function declareEvalBinding(environment, name) {
  const target = targets.get(environment);
  if (target && !Object.hasOwn(target,name)) target[name] = undefined;
}

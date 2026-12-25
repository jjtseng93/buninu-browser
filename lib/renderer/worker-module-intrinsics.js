// A module worker can lock down its own builtins after loading its modules.
// Keep its replacements local. Dynamic functions use the same browser compiler
// as classic workers, independent of the surrounding module's strictness.
export function installWorkerModuleIntrinsics(compartment,LocalFunction) {
  const scope = compartment.globalThis;
  const BaseObject = scope.Object;
  const BaseFunction = scope.Function;
  const BaseRegExp = scope.RegExp;
  const originals = new Map();

  function ownProperties(target, source, skip) {
    for (const key of Reflect.ownKeys(source)) {
      if (skip.includes(key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if ('value' in descriptor) descriptor.writable = true;
      Object.defineProperty(target, key, {...descriptor, configurable:true});
    }
  }

  const functionPrototype = LocalFunction.prototype;
  Object.defineProperty(LocalFunction, 'prototype', {value:functionPrototype, writable:false});
  originals.set(BaseFunction.prototype, functionPrototype);
  for (const sample of [async function(){}, function*(){}, async function*(){}]) {
    const shared = Object.getPrototypeOf(sample);
    const local = Object.create(functionPrototype);
    ownProperties(local, shared, ['constructor']);
    Object.defineProperty(local, 'constructor', {value:shared.constructor, writable:true, configurable:true});
    originals.set(shared, local);
  }

  // Use the real RegExp slots and native accessors with a worker-local
  // prototype. Calling RegExp with an existing instance preserves identity.
  const LocalRegExp = compartment.evaluate(`(Base => function RegExp(pattern, flags) {
    if (!new.target && flags === undefined && pattern != null && pattern[Symbol.match] && pattern.constructor === RegExp) return pattern;
    return Reflect.construct(Base, arguments, new.target || RegExp);
  })(RegExp)`);
  const regexPrototype = new BaseRegExp();
  Object.setPrototypeOf(regexPrototype, Object.getPrototypeOf(BaseRegExp.prototype));
  ownProperties(regexPrototype, BaseRegExp.prototype, ['constructor']);
  Object.defineProperty(regexPrototype, 'constructor', {value:LocalRegExp,writable:true,configurable:true});
  Object.defineProperty(LocalRegExp, 'prototype', {value:regexPrototype, writable:false});
  ownProperties(LocalRegExp, BaseRegExp, ['prototype','name','length']);
  originals.set(BaseRegExp.prototype, regexPrototype);

  const LocalObject = compartment.evaluate(`(Base => function Object(value) {
    return new.target && new.target !== Object ? Reflect.construct(Base, arguments, new.target) : Base(value);
  })(Object)`);
  Object.defineProperty(LocalObject, 'prototype', {value:BaseObject.prototype, writable:false});
  // installPageObject already allocated this prototype for this worker.
  // The module wrapper must also be the constructor inherited by literals
  // and by platform objects without an exposed interface constructor.
  Object.defineProperty(BaseObject.prototype, 'constructor', {
    value:LocalObject, writable:true, configurable:true,
  });
  ownProperties(LocalObject, BaseObject, ['prototype','name','length','getPrototypeOf']);
  const localReflect = {};
  ownProperties(localReflect, scope.Reflect, ['getPrototypeOf']);
  for (const [target, get] of [[LocalObject, BaseObject.getPrototypeOf], [localReflect, Reflect.getPrototypeOf]]) {
    Object.defineProperty(target, 'getPrototypeOf', {value(value) {
      const proto = get(value);
      return originals.get(proto) ?? proto;
    }, writable:true, configurable:true});
  }
  Object.assign(scope, {Object:LocalObject, Reflect:localReflect, RegExp:LocalRegExp, Function:LocalFunction});
}

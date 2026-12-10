// Preserve the native descriptors before lockdown hardens shared intrinsics.
// Date's time values and conversion rules remain implemented by the engine;
// only the public constructor/prototype belong to the receiving document.
const NativeDate = Date;
const prototypeDescriptors = Object.getOwnPropertyDescriptors(Date.prototype);
const constructorDescriptors = Object.getOwnPropertyDescriptors(Date);

export function installPageDate(page) {
  const prototype = Object.create(page.Object.prototype);
  const Local = new Proxy(function Date() { return NativeDate(); }, {
    construct(_target, args, newTarget) {
      const result = Reflect.construct(NativeDate, args, newTarget);
      // GetPrototypeFromConstructor uses the constructor's realm when a
      // newTarget supplies a primitive prototype. Do not read that getter twice.
      if (Object.getPrototypeOf(result) === NativeDate.prototype)
        Object.setPrototypeOf(result, prototype);
      return result;
    },
  });
  for (const key of Reflect.ownKeys(prototypeDescriptors)) {
    const descriptor = prototypeDescriptors[key];
    Object.defineProperty(prototype, key, key === 'constructor' ? {...descriptor, value:Local} : descriptor);
  }
  for (const key of Reflect.ownKeys(constructorDescriptors)) {
    const descriptor = constructorDescriptors[key];
    Object.defineProperty(Local, key, key === 'prototype' ? {...descriptor, value:prototype} : descriptor);
  }
  page.Date = Local;
}

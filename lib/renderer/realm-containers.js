const namespaceDescriptors=Object.fromEntries(['Reflect','JSON','Math'].map(name=>
  [name,Object.getOwnPropertyDescriptors(globalThis[name])]));

export function installRealmNamespaces(pageGlobal){
  // Namespace objects that libraries extend (reflect-metadata adds to
  // Reflect, polyfills to JSON and Math): each page gets its own mutable
  // copy with the same functions; the shared frozen intrinsics stay as they are.
  for (const name of ["Reflect", "JSON", "Math"]) {
    const shared = pageGlobal[name];
    const descriptors = Object.getOwnPropertyDescriptors(shared);
    for (const key of Reflect.ownKeys(descriptors)) {
      const original=namespaceDescriptors[name][key],descriptor=descriptors[key];
      // Keep SES's operation values with the browser's original flags.
      // Math constants stay read-only; symbol tags remain configurable.
      if(original&&'value' in original)descriptors[key]={...original,value:Reflect.get(shared,key)};
      else {
        descriptor.configurable=true;
        if('value' in descriptor)descriptor.writable=true;
      }
    }
    Object.defineProperty(pageGlobal, name, {
      value: Object.create(Object.getPrototypeOf(shared), descriptors), writable: true, configurable: true,
    });
  }
}

export function installRealmArray(pageGlobal,rangeError){
  // Polyfills extend Array's unscopables table even when methods already exist.
  // Keep this mutable metadata local to the page, not SES's shared prototype.
  const BaseArray = pageGlobal.Array;
  // Ordinary calls and construction share the realm's fixed prototype.
  // Preserve the original newTarget for subclasses and Reflect.construct.
  function ArrayAllocation() {}
  const constructArray = (args, target) => {
    if (target === PageArray) target = ArrayAllocation;
    if (args.length === 1 && typeof args[0] === 'number') {
      // Pass small valid lengths directly to the native allocator. Large
      // lengths stay on the sparse path below to avoid preallocating slots.
      if (target === ArrayAllocation && (args[0] & 0xffff) === args[0])
        return Reflect.construct(BaseArray, args, target);
      // GetPrototypeFromConstructor precedes length validation. Allocate an
      // empty array first so an author's newTarget getter runs exactly once
      // and any exception it throws retains its original identity and realm.
      const result = Reflect.construct(BaseArray, [], target);
      // Setting this fresh array's own length runs no author hooks and lets
      // the engine keep very large arrays sparse, including length 2**32-1.
      // Only intrinsic length validation errors are translated here.
      try { Object.defineProperty(result, 'length', {value:args[0]}); }
      catch (error) { throw new (rangeError())(error.message); }
      return result;
    }
    return Reflect.construct(BaseArray, args, target);
  };
  // A proxy construct trap avoids the ordinary JS constructor's preliminary
  // allocation, which otherwise reads newTarget.prototype a second time.
  const PageArray = new Proxy(function Array(...args) { return constructArray(args, PageArray); }, {
    construct(_target, args, target) { return constructArray(args, target); },
  });
  Object.defineProperty(PageArray,'length',{value:1,configurable:true});
  const arrayPrototype=[];
  ArrayAllocation.prototype=arrayPrototype;
  Object.setPrototypeOf(arrayPrototype,Object.getPrototypeOf(BaseArray.prototype));
  for(const key of Reflect.ownKeys(BaseArray.prototype)) {
    if(key==='constructor'||key==='length')continue;
    const original=Object.getOwnPropertyDescriptor(BaseArray.prototype,key);
    const value=key===Symbol.unscopables?{...BaseArray.prototype[key]}:Reflect.get(BaseArray.prototype,key);
    Object.defineProperty(arrayPrototype,key,{value,writable:true,configurable:true,enumerable:original.enumerable});
  }
  Object.defineProperty(arrayPrototype,'constructor',{value:PageArray,writable:true,configurable:true});
  Object.defineProperty(PageArray,'prototype',{value:arrayPrototype,writable:false});
  for(const key of Reflect.ownKeys(BaseArray))if(!['name','length','prototype'].includes(key))
    Object.defineProperty(PageArray,key,{...Object.getOwnPropertyDescriptor(BaseArray,key),configurable:true});
  pageGlobal.Array=PageArray;
  return PageArray;
}

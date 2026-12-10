// BigInt and Symbol are callable, nonconstructable intrinsics. Capture their
// native property flags before lockdown; shared well-known symbols and the
// symbol registry retain their identity across documents.
const intrinsics=[BigInt,Symbol].map(Base=>({Base,
  constructor:Object.getOwnPropertyDescriptors(Base),
  prototype:Object.getOwnPropertyDescriptors(Base.prototype),
}));

export function installPrimitiveIntrinsics(page) {
  const prototypes=Object.create(null);
  for(const saved of intrinsics) {
    const {Base}=saved,name=Base.name;
    const prototype=Object.create(Object.prototype);
    const Local={[name](...args){return Reflect.apply(Base,undefined,args);}}[name];
    for(const key of Reflect.ownKeys(saved.constructor)) {
      const descriptor=saved.constructor[key];
      Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}:descriptor);
    }
    for(const key of Reflect.ownKeys(saved.prototype)) {
      const descriptor=saved.prototype[key];
      Object.defineProperty(prototype,key,key==='constructor'?{...descriptor,value:Local}:descriptor);
    }
    page[name]=Local;
    prototypes[name.toLowerCase()]=prototype;
  }
  return prototypes;
}

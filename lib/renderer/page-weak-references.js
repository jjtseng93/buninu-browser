// Weak targets and registry records stay in the engine's native slots. Only
// the public constructor, prototype and operations belong to the document.
const saved=[WeakRef,FinalizationRegistry].map(Base=>({Base,
  constructor:Object.getOwnPropertyDescriptors(Base),
  prototype:Object.getOwnPropertyDescriptors(Base.prototype),
}));
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageWeakReferences(page) {
  const TypeError=page.TypeError;
  for(const item of saved) {
    const {Base}=item,prototype=Object.create(page.Object.prototype);
    const Local=new Proxy(function(){throw new TypeError(`${Base.name} requires new`);},{
      construct(_target,args,newTarget){
        // Native validation precedes GetPrototypeFromConstructor. Forward
        // that lookup once at the same point, including an author's throws.
        const target=new Proxy(function(){},{get(_target,key){
          if(key==='prototype'){
            const value=newTarget.prototype;
            return object(value)?value:prototype;
          }
        }});
        return Reflect.construct(Base,args,target);
      },
    });
    Object.setPrototypeOf(Local,page.Function.prototype);
    for(const key of Reflect.ownKeys(item.constructor)) {
      const descriptor=item.constructor[key];
      Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}:descriptor);
    }
    for(const key of Reflect.ownKeys(item.prototype)) {
      const descriptor=item.prototype[key];
      Object.defineProperty(prototype,key,key==='constructor'?{...descriptor,value:Local}:descriptor);
    }
    page[Base.name]=Local;
  }
}

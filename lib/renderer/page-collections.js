// Record native descriptor shapes before SES turns inherited methods and
// tags into override-taming accessors. The data stays in native collections;
// public constructors and prototype chains belong to one document.
const collections = [Map,Set,WeakMap,WeakSet].map(Base=>({Base,
  constructor:Object.getOwnPropertyDescriptors(Base),
  prototype:Object.getOwnPropertyDescriptors(Base.prototype),
}));
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageCollections(page) {
  const TypeError=page.TypeError;
  const arrayPrototype=page.Array.prototype;
  for(const saved of collections) {
    const {Base}=saved,name=Base.name;
    const prototype=Object.create(page.Object.prototype);
    // Only the original collection constructor has a known fixed prototype.
    function LocalAllocation(){}
    LocalAllocation.prototype=prototype;
    const Local=new Proxy(function(){throw new TypeError(`${name} requires new`);},{
      construct(_target,args,newTarget){
        if(newTarget===Local)return Reflect.construct(Base,args,LocalAllocation);
        // Resolve the author's newTarget once, before inspecting an iterable.
        // The private target also supplies the document fallback prototype.
        const parent=newTarget.prototype;
        function Allocation(){}
        Allocation.prototype=object(parent)?parent:prototype;
        return Reflect.construct(Base,args,Allocation);
      },
    });
    for(const key of Reflect.ownKeys(saved.constructor)) {
      const descriptor=saved.constructor[key];
      Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}:descriptor);
    }
    for(const key of Reflect.ownKeys(saved.prototype)) {
      const descriptor=saved.prototype[key];
      Object.defineProperty(prototype,key,key==='constructor'?{...descriptor,value:Local}:descriptor);
    }
    // Native factories allocate in their intrinsic realm. Expose only their
    // newly created collections here; get()/callbacks keep author identity.
    if(name==='Map'&&saved.constructor.groupBy) {
      const operation=saved.constructor.groupBy.value;
      const forEach=saved.prototype.forEach.value;
      const groupBy={groupBy(items,callback){
        const result=Reflect.apply(operation,this,[items,callback]);
        Reflect.apply(forEach,result,[group=>Object.setPrototypeOf(group,arrayPrototype)]);
        return Object.setPrototypeOf(result,prototype);
      }}.groupBy;
      Object.defineProperty(Local,'groupBy',{...saved.constructor.groupBy,value:groupBy});
    }
    if(name==='Set')for(const key of ['union','intersection','difference','symmetricDifference']) {
      const descriptor=saved.prototype[key];if(!descriptor)continue;
      const operation=descriptor.value;
      const value={[key](other){return Object.setPrototypeOf(Reflect.apply(operation,this,[other]),prototype);}}[key];
      Object.defineProperty(prototype,key,{...descriptor,value});
    }
    page[name]=Local;
  }
}

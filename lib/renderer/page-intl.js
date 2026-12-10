import {markNative} from './native-functions.js';

const namespace=Object.getOwnPropertyDescriptors(Intl);
const constructors=Object.entries(namespace).filter(([,d])=>typeof d.value==='function'&&d.value.prototype)
  .map(([name,{value:Base}])=>({name,Base,constructor:Object.getOwnPropertyDescriptors(Base),
    prototype:Object.getOwnPropertyDescriptors(Base.prototype)}));
const nativeSegments=new Intl.Segmenter('en').segment('');
const segmentDescriptors=Object.getOwnPropertyDescriptors(Object.getPrototypeOf(nativeSegments));
const segmentIteratorDescriptors=Object.getOwnPropertyDescriptors(Object.getPrototypeOf(nativeSegments[Symbol.iterator]()));
const brands=new WeakMap(),boundFunctions=new WeakSet();
// ECMA-402's fallback symbol is shared across realms. The legacy instance
// check still uses the particular constructor's document prototype.
const legacySymbol=Symbol('IntlLegacyConstructedSymbol');
const ordinaryHasInstance=Function.prototype[Symbol.hasInstance];
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageIntl(page) {
  const objectPrototype=page.Object.prototype,arrayPrototype=page.Array.prototype;
  const functionPrototype=page.Function.prototype,TypeError=page.TypeError;
  const local=(operation,invoke)=>{
    const method={[operation.name](...args){return invoke(this,args);}}[operation.name];
    Object.defineProperty(method,'length',{value:operation.length,configurable:true});
    Object.setPrototypeOf(method,functionPrototype);
    return markNative(method,operation.name);
  };
  // These are newly produced Intl records/arrays, containing only other
  // newly produced records/arrays and primitives; no author graph is walked.
  const expose=value=>{
    if(!object(value))return value;
    Object.setPrototypeOf(value,Array.isArray(value)?arrayPrototype:objectPrototype);
    for(const key of Object.keys(value))expose(value[key]);
    return value;
  };
  const exposeBound=fn=>{
    // A formatter caches its bound function. Its first getter's realm owns
    // that function, even when a later getter is borrowed from another realm.
    if(!boundFunctions.has(fn)){
      Object.setPrototypeOf(fn,functionPrototype);boundFunctions.add(fn);
    }
    return fn;
  };
  const segments=Object.create(objectPrototype),iterator=Object.create(page.Iterator.prototype);
  for(const key of Reflect.ownKeys(segmentIteratorDescriptors)){
    const descriptor=segmentIteratorDescriptors[key],operation=descriptor.value;
    Object.defineProperty(iterator,key,typeof operation==='function'
      ?{...descriptor,value:local(operation,(self,args)=>expose(Reflect.apply(operation,self,args)))}:descriptor);
  }
  for(const key of Reflect.ownKeys(segmentDescriptors)){
    const descriptor=segmentDescriptors[key],operation=descriptor.value;
    Object.defineProperty(segments,key,typeof operation==='function'?{...descriptor,value:local(operation,(self,args)=>{
      const result=Reflect.apply(operation,self,args);
      return key===Symbol.iterator?Object.setPrototypeOf(result,iterator):expose(result);
    })}:descriptor);
  }
  const result=Object.create(objectPrototype);
  for(const key of Reflect.ownKeys(namespace)){
    const descriptor=namespace[key],operation=descriptor.value;
    if(typeof operation==='function'&&operation.prototype)continue;
    Object.defineProperty(result,key,typeof operation==='function'
      ?{...descriptor,value:local(operation,(self,args)=>expose(Reflect.apply(operation,self,args)))}:descriptor);
  }
  for(const saved of constructors){
    const {name,Base}=saved,prototype=Object.create(objectPrototype);
    const legacy=name==='DateTimeFormat'||name==='NumberFormat';
    const callable=legacy||name==='Collator';
    const construct=(args,newTarget)=>{
      const target=new Proxy(function(){},{get(_target,key){
        if(key==='prototype'){
          const value=newTarget.prototype;
          return object(value)?value:prototype;
        }
      }});
      const value=Reflect.construct(Base,args,target);
      brands.set(value,name);
      return value;
    };
    const Local=new Proxy(function(){},{
      apply(_target,self,args){
        if(!callable)throw new TypeError(`Intl.${name} requires new`);
        const value=construct(args,Local);
        // Formatting options are processed before inspecting the legacy
        // receiver. DefineProperty preserves its proxy hooks and exceptions.
        if(legacy&&Reflect.apply(ordinaryHasInstance,Local,[self])){
          Object.defineProperty(self,legacySymbol,{value,writable:false,enumerable:false,configurable:false});return self;
        }
        return value;
      },
      construct(_target,args,newTarget){return construct(args,newTarget);},
    });
    Object.setPrototypeOf(Local,functionPrototype);
    const unwrap=self=>{
      if(brands.get(self)===name)return self;
      if(Reflect.apply(ordinaryHasInstance,Local,[self])){
        const value=self[legacySymbol];
        if(brands.get(value)===name)return value;
      }
      throw new TypeError(`Invalid Intl.${name} receiver`);
    };
    for(const key of Reflect.ownKeys(saved.constructor)){
      const descriptor=saved.constructor[key],operation=descriptor.value;
      Object.defineProperty(Local,key,key==='prototype'?{...descriptor,value:prototype}
        :typeof operation==='function'?{...descriptor,value:local(operation,(self,args)=>expose(Reflect.apply(operation,self,args)))}:descriptor);
    }
    for(const key of Reflect.ownKeys(saved.prototype)){
      const descriptor=saved.prototype[key],operation=descriptor.value;
      if(key==='constructor')Object.defineProperty(prototype,key,{...descriptor,value:Local});
      else if(descriptor.get){
        const get=descriptor.get;
        Object.defineProperty(prototype,key,{...descriptor,get:local(get,(self,args)=>{
          const value=Reflect.apply(get,legacy&&key==='format'?unwrap(self):self,args);
          return typeof value==='function'?exposeBound(value):expose(value);
        })});
      }else if(typeof operation==='function'){
        Object.defineProperty(prototype,key,{...descriptor,value:local(operation,(self,args)=>{
          const value=Reflect.apply(operation,legacy&&key==='resolvedOptions'?unwrap(self):self,args);
          if(name==='Locale'&&(key==='maximize'||key==='minimize')){
            brands.set(value,name);return Object.setPrototypeOf(value,prototype);
          }
          if(name==='Segmenter'&&key==='segment')return Object.setPrototypeOf(value,segments);
          return expose(value);
        })});
      }else Object.defineProperty(prototype,key,descriptor);
    }
    Object.defineProperty(result,name,{...namespace[name],value:Local});
  }
  page.Intl=result;
}

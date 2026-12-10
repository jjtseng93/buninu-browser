import {installPageArrayIteration} from './array-iteration.js';
import {markNative} from './native-functions.js';

// Capture algorithms and descriptor flags before lockdown. Iteration state
// remains native; only freshly allocated results acquire document prototypes.
const Base=Iterator,rootDescriptors=Object.getOwnPropertyDescriptors(Base.prototype);
const constructorDescriptors=Object.getOwnPropertyDescriptors(Base);
const generatorPrototype=Object.getPrototypeOf(function*(){}.prototype);
const generatorDescriptors=Object.getOwnPropertyDescriptors(generatorPrototype);
const helperDescriptors=Object.getOwnPropertyDescriptors(Object.getPrototypeOf([].values().map(x=>x)));
const sources=[
  {name:'Map',base:Map.prototype,sample:new Map().entries()},
  {name:'Set',base:Set.prototype,sample:new Set().entries()},
  {name:'String',base:String.prototype,sample:''[Symbol.iterator]()},
].map(source=>({...source,methods:Object.getOwnPropertyDescriptors(source.base),
  iterator:Object.getOwnPropertyDescriptors(Object.getPrototypeOf(source.sample))}));
const entries=new WeakSet(),wrapped=new WeakMap();
const ordinaryHasInstance=Function.prototype[Symbol.hasInstance];
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function installPageIterators(page) {
  const objectPrototype=page.Object.prototype,arrayPrototype=page.Array.prototype;
  const functionPrototype=page.Function.prototype,stringPrototype=page.String.prototype,TypeError=page.TypeError;
  const expose=value=>Object.setPrototypeOf(value,objectPrototype);
  const local=(operation,call)=>{
    const value={[operation.name](...args){return call(this,args);}}[operation.name];
    Object.defineProperty(value,'length',{value:operation.length,configurable:true});
    Object.setPrototypeOf(value,functionPrototype);
    return markNative(value,operation.name);
  };
  const prototype=Object.create(objectPrototype);
  const Local=new Proxy(function Iterator(){throw new TypeError('Iterator is an abstract constructor');},{
    construct(_target,_args,newTarget){
      if(newTarget===Local)throw new TypeError('Iterator is an abstract constructor');
      const parent=newTarget.prototype;
      return Object.create(object(parent)?parent:prototype);
    },
  });
  Object.setPrototypeOf(Local,functionPrototype);
  Object.defineProperty(Local,'prototype',{...constructorDescriptors.prototype,value:prototype});
  const helperPrototype=Object.create(prototype);
  for(const key of Reflect.ownKeys(helperDescriptors)) {
    const descriptor=helperDescriptors[key],operation=descriptor.value;
    Object.defineProperty(helperPrototype,key,typeof operation==='function'
      ?{...descriptor,value:local(operation,(self,args)=>expose(Reflect.apply(operation,self,args)))}:descriptor);
  }
  // These setters create own properties on descendants but reject assignment
  // to the intrinsic itself, including calls with a primitive receiver.
  function accessor(key,value) {
    const methods={
      get(){return value;},
      set(value){
        if(!object(this)||this===prototype)throw new TypeError('Invalid Iterator prototype receiver');
        if(Object.getOwnPropertyDescriptor(this,key)===undefined)
          Object.defineProperty(this,key,{value,writable:true,enumerable:true,configurable:true});
        else if(!Reflect.set(this,key,value,this))throw new TypeError('Cannot assign Iterator property');
      },
    };
    Object.defineProperty(prototype,key,{enumerable:false,configurable:true,
      get:local(methods.get,(self,args)=>Reflect.apply(methods.get,self,args)),
      set:local(methods.set,(self,args)=>Reflect.apply(methods.set,self,args))});
  }
  accessor('constructor',Local);
  accessor(Symbol.toStringTag,'Iterator');
  const factories=new Set(['map','filter','take','drop','flatMap']);
  for(const key of Reflect.ownKeys(rootDescriptors)) {
    if(key==='constructor'||key===Symbol.toStringTag||key==='chunks'||key==='windows')continue;
    const descriptor=rootDescriptors[key],operation=descriptor.value;
    if(typeof operation!=='function')continue;
    const value=local(operation,(self,args)=>{
      const result=Reflect.apply(operation,self,args);
      return factories.has(key)?Object.setPrototypeOf(result,helperPrototype)
        :key==='toArray'?Object.setPrototypeOf(result,arrayPrototype):result;
    });
    Object.defineProperty(prototype,key,{...descriptor,value});
  }
  const wrapperPrototype=Object.create(prototype);
  const wrapperMethods={
    next(){
      const state=wrapped.get(this);
      if(!state)throw new TypeError('Invalid Iterator receiver');
      return Reflect.apply(state.next,state.iterator,[]);
    },
    return(){
      const state=wrapped.get(this);
      if(!state)throw new TypeError('Invalid Iterator receiver');
      const method=state.iterator.return;
      return method==null?expose({value:undefined,done:true}):Reflect.apply(method,state.iterator,[]);
    },
  };
  for(const [key,operation] of Object.entries(wrapperMethods))
    Object.defineProperty(wrapperPrototype,key,{value:local(operation,(self,args)=>Reflect.apply(operation,self,args)),writable:true,configurable:true});
  const from={from(value){
    if(!object(value)&&typeof value!=='string')throw new TypeError('Iterator.from requires an object or string');
    const method=typeof value==='string'?Reflect.get(stringPrototype,Symbol.iterator,value):value[Symbol.iterator];
    const iterator=method==null?value:Reflect.apply(method,value,[]);
    if(!object(iterator))throw new TypeError('Iterator must be an object');
    // Get next even when the iterator will be returned unchanged.
    const next=iterator.next;
    if(Reflect.apply(ordinaryHasInstance,Local,[iterator]))return iterator;
    const result=Object.create(wrapperPrototype);
    wrapped.set(result,{iterator,next});
    return result;
  }}.from;
  Object.defineProperty(Local,'from',{...constructorDescriptors.from,value:local(from,(self,args)=>Reflect.apply(from,self,args))});
  page.Iterator=Local;
  installPageArrayIteration(page,prototype);
  for(const source of sources) {
    const iteratorPrototype=Object.create(prototype);
    for(const key of Reflect.ownKeys(source.iterator)) {
      const descriptor=source.iterator[key],operation=descriptor.value;
      Object.defineProperty(iteratorPrototype,key,typeof operation==='function'?{...descriptor,value:local(operation,(self,args)=>{
        const result=Reflect.apply(operation,self,args);
        if(!result.done&&entries.has(self))Object.setPrototypeOf(result.value,arrayPrototype);
        return expose(result);
      })}:descriptor);
    }
    const methods=new Map();
    for(const key of source.name==='String'?[Symbol.iterator]:['entries','keys','values',Symbol.iterator]) {
      const descriptor=source.methods[key],operation=descriptor.value;
      let value=methods.get(operation);
      if(!value){
        value=local(operation,(self,args)=>{
          const result=Reflect.apply(operation,self,args);
          if(operation===source.methods.entries?.value)entries.add(result);
          return Object.setPrototypeOf(result,iteratorPrototype);
        });
        methods.set(operation,value);
      }
      Object.defineProperty(page[source.name].prototype,key,{...descriptor,value});
    }
  }
  // Generators must inherit this same Iterator root, including for from()
  // identity. Their resume results follow the generator execution realm,
  // unlike Array/Map/Set next(); leave native resume results untouched here.
  const generator=Object.create(prototype);
  for(const key of Reflect.ownKeys(generatorDescriptors)) {
    if(key==='constructor')continue;
    const descriptor=generatorDescriptors[key],operation=descriptor.value;
    Object.defineProperty(generator,key,typeof operation==='function'
      ?{...descriptor,value:local(operation,(self,args)=>Reflect.apply(operation,self,args))}:descriptor);
  }
  return {generatorPrototype:generator,sharedGeneratorPrototype:generatorPrototype};
}

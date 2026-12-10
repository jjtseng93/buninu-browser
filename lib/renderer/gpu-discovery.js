import {encodingString} from './encoding-string.js';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';

const gpus=new WeakMap(),navigators=new WeakMap(),featureSets=new WeakMap(),iterators=new WeakMap();
const isObject=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// WebGPU adapter discovery remains usable without a device backend. The
// renderer currently has no WebGPU adapter or WGSL compiler, so requests
// resolve to null and no language extensions are advertised. This is not a
// GPUDevice implementation and never substitutes WebGL/canvas for an adapter.
// https://gpuweb.github.io/gpuweb/#dom-gpu-requestadapter
export function createGPUDiscovery({queueTask}) {
  let intrinsics;
  const navigatorGetters=[];
  const error=message=>new intrinsics.TypeError(message);
  const string=value=>encodingString(value,(_name,message)=>error(message));
  const check=(map,self)=>{const value=map.get(self);if(!value)throw error('Illegal invocation');return value;};
  const record=value=>Object.assign(Object.create(intrinsics.ObjectPrototype),value);
  const array=value=>Object.setPrototypeOf(value,intrinsics.ArrayPrototype);
  const state={
    reject(reason){return new intrinsics.Promise((_,reject)=>reject(reason));},
    request(){return new intrinsics.Promise(resolve=>queueTask(()=>resolve(null)));},
    iterator(values,kind) {
      const result=uncloneableFacade(Object.create(iteratorPrototype));
      iterators.set(result,{values:[...values],index:0,kind,owner:state});return result;
    },
    next(own) {
      const done=own.index>=own.values.length,value=done?undefined:own.values[own.index++];
      return record({value:done?undefined:own.kind==='entries'?array([value,value]):value,done});
    },
  };
  function GPU(){throw error('Illegal constructor');}
  function WGSLLanguageFeatures(){throw error('Illegal constructor');}
  const features=uncloneableFacade(Object.create(WGSLLanguageFeatures.prototype));
  featureSets.set(features,{values:new Set(),owner:state});
  const members={
    get wgslLanguageFeatures(){return check(gpus,this).features;},
    getPreferredCanvasFormat(){check(gpus,this);return 'rgba8unorm';},
    requestAdapter(options=undefined) {
      const own=gpus.get(this);
      try {
        if(!own)throw error('Illegal invocation');
        if(options!=null&&!isObject(options))throw error("Failed to execute 'requestAdapter' on 'GPU': The provided value is not of type 'GPURequestAdapterOptions'.");
        // Web IDL dictionary members are read in name order, including when
        // adapter discovery ultimately has no device to return. Author getter
        // and conversion exceptions preserve their identity.
        const level=options?.featureLevel;if(level!==undefined)string(level);
        Boolean(options?.forceFallbackAdapter);
        const rawPreference=options?.powerPreference;
        if(rawPreference!==undefined){
          const preference=string(rawPreference);
          if(!['low-power','high-performance'].includes(preference))
            throw error("Failed to execute 'requestAdapter' on 'GPU': Failed to read the 'powerPreference' property from 'GPURequestAdapterOptions': The provided value '"+preference+"' is not a valid enum value of type GPUPowerPreference.");
        }
        return own.owner.request();
      }catch(e){return(own?.owner??state).reject(e);}
    },
  };
  const setMembers={
    get size(){return check(featureSets,this).values.size;},
    entries(){const own=check(featureSets,this);return own.owner.iterator(own.values,'entries');},
    forEach(callback) {
      const own=check(featureSets,this);
      if(typeof callback!=='function')throw error('The callback must be a function');
      for(const value of own.values)Reflect.apply(callback,arguments[1],[value,value,this]);
    },
    has(value){const own=check(featureSets,this);if(!arguments.length)throw error('Not enough arguments');return own.values.has(string(value));},
    keys(){const own=check(featureSets,this);return own.owner.iterator(own.values,'keys');},
    values(){const own=check(featureSets,this);return own.owner.iterator(own.values,'values');},
  };
  const iteratorPrototype={next(){const own=check(iterators,this);return own.owner.next(own);}};
  Object.defineProperty(iteratorPrototype,Symbol.toStringTag,{value:'WGSLLanguageFeatures Iterator',configurable:true});
  for(const [C,source]of [[GPU,members],[WGSLLanguageFeatures,setMembers]]) {
    delete C.prototype.constructor;
    Object.defineProperties(C.prototype,Object.getOwnPropertyDescriptors(source));
    Object.defineProperty(C.prototype,'constructor',{value:C,writable:true,configurable:true});
    Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
    Object.defineProperty(C,'prototype',{writable:false});
  }
  Object.defineProperty(WGSLLanguageFeatures.prototype,Symbol.iterator,{value:setMembers.values,writable:true,configurable:true});
  const gpu=uncloneableFacade(Object.create(GPU.prototype));gpus.set(gpu,{owner:state,features});
  return {
    interfaces:{GPU,WGSLLanguageFeatures},
    attachNavigator(navigator) {
      navigators.set(navigator,gpu);
      const get=Object.getOwnPropertyDescriptor({get gpu(){return check(navigators,this);}},'gpu').get;
      Object.defineProperty(Object.getPrototypeOf(navigator),'gpu',{get,enumerable:true,configurable:true});navigatorGetters.push(get);
    },
    initialize(page) {
      intrinsics={TypeError:page.TypeError,Promise:page.Promise,ObjectPrototype:page.Object.prototype,ArrayPrototype:page.Array.prototype};
      for(const C of [GPU,WGSLLanguageFeatures]){
        Object.setPrototypeOf(C,page.Function.prototype);Object.setPrototypeOf(C.prototype,page.Object.prototype);markNative(C,C.name);
      }
      Object.setPrototypeOf(iteratorPrototype,Object.getPrototypeOf(new page.Set().values()));
      for(const prototype of [GPU.prototype,WGSLLanguageFeatures.prototype,iteratorPrototype])for(const key of Reflect.ownKeys(prototype)) {
        const d=Object.getOwnPropertyDescriptor(prototype,key);
        for(const fn of [d.get,d.value])if(typeof fn==='function'){Object.setPrototypeOf(fn,page.Function.prototype);markNative(fn,fn.name);}
      }
      for(const get of navigatorGetters){Object.setPrototypeOf(get,page.Function.prototype);markNative(get,'get gpu');}
    },
  };
}

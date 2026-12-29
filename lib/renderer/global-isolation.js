import {isWindow,registerWindow,windowTarget} from './window-brand.js';
import {markNative} from './native-functions.js';

const workers=new WeakMap();
const windows=new WeakMap();
const SharedBuffer=globalThis.SharedArrayBuffer;

// Keep the capability off the author-mutable global. A borrowed getter
// observes the receiver's policy, including the indexed frames alias.
export function installGlobalIsolation(global,workerPrototype=undefined,isolated=false,policy=undefined) {
  const TypeError=global.TypeError,DOMException=global.DOMException;
  const state={isolated,policy};
  if(workerPrototype)workers.set(global,state);
  else {registerWindow(global);windows.set(global,state);}
  if(isolated && global!==globalThis && SharedBuffer){
    harden(SharedBuffer);
    Object.defineProperty(global,'SharedArrayBuffer',{value:SharedBuffer,writable:true,configurable:true});
  }
  function stateOf(value){
    // Web IDL substitutes this getter's global for null/undefined receivers.
    const receiver=value??global;
    if(workerPrototype?!workers.has(receiver):!isWindow(receiver))
      throw new TypeError('Illegal invocation');
    if(!workerPrototype&&!windows.has(windowTarget(receiver)))
      throw new DOMException('Blocked access to a cross-origin Window','SecurityError');
    return workerPrototype?workers.get(receiver):windows.get(windowTarget(receiver));
  }
  const attributes={
    get crossOriginIsolated(){return stateOf(this).isolated},
    get crossOriginEmbedderPolicy(){return stateOf(this).policy?.embedder||'unsafe-none'},
  };
  for(const key of Object.keys(attributes)){
    const {get}=Object.getOwnPropertyDescriptor(attributes,key);
    Object.setPrototypeOf(get,global.Function.prototype);
    markNative(get,'get '+key);
    Object.defineProperty(workerPrototype??global,key,{get,enumerable:true,configurable:true});
  }
}

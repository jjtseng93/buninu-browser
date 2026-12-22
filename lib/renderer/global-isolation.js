import {isWindow,registerWindow,windowTarget} from './window-brand.js';
import {markNative} from './native-functions.js';

const workers=new WeakMap();
const windows=new WeakMap();
const SharedBuffer=globalThis.SharedArrayBuffer;

// Keep the capability off the author-mutable global. A borrowed getter
// observes the receiver's policy, including the indexed frames alias.
export function installGlobalIsolation(global,workerPrototype=undefined,isolated=false) {
  const TypeError=global.TypeError,DOMException=global.DOMException;
  if(workerPrototype)workers.set(global,isolated);
  else {registerWindow(global);windows.set(global,isolated);}
  if(isolated && global!==globalThis && SharedBuffer){
    harden(SharedBuffer);
    Object.defineProperty(global,'SharedArrayBuffer',{value:SharedBuffer,writable:true,configurable:true});
  }
  const get=Object.getOwnPropertyDescriptor({get crossOriginIsolated(){
    // Web IDL substitutes this getter's global for null/undefined receivers.
    const receiver=this??global;
    if(workerPrototype?!workers.has(receiver):!isWindow(receiver))
      throw new TypeError('Illegal invocation');
    if(!workerPrototype&&!windows.has(windowTarget(receiver)))
      throw new DOMException('Blocked access to a cross-origin Window','SecurityError');
    return workerPrototype?workers.get(receiver):windows.get(windowTarget(receiver));
  }},'crossOriginIsolated').get;
  Object.setPrototypeOf(get,global.Function.prototype);
  markNative(get,'get crossOriginIsolated');
  Object.defineProperty(workerPrototype??global,'crossOriginIsolated',{
    get,enumerable:true,configurable:true,
  });
}

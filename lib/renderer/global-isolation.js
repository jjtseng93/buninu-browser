import {isWindow,registerWindow,windowTarget} from './window-brand.js';
import {markNative} from './native-functions.js';

const workers=new WeakSet();
const windows=new WeakSet();

// The browser does not yet create cross-origin-isolated agent clusters. Expose
// that actual capability on both globals; do not infer isolation from an HTTPS
// URL or from the presence of WebAssembly shared memory.
export function installGlobalIsolation(global,workerPrototype=undefined) {
  const TypeError=global.TypeError,DOMException=global.DOMException;
  if(workerPrototype)workers.add(global);else {registerWindow(global);windows.add(global);}
  const get=Object.getOwnPropertyDescriptor({get crossOriginIsolated(){
    // Web IDL substitutes this getter's global for null/undefined receivers.
    const receiver=this??global;
    if(workerPrototype?!workers.has(receiver):!isWindow(receiver))
      throw new TypeError('Illegal invocation');
    if(!workerPrototype&&!windows.has(windowTarget(receiver)))
      throw new DOMException('Blocked access to a cross-origin Window','SecurityError');
    return false;
  }},'crossOriginIsolated').get;
  Object.setPrototypeOf(get,global.Function.prototype);
  markNative(get,'get crossOriginIsolated');
  Object.defineProperty(workerPrototype??global,'crossOriginIsolated',{
    get,enumerable:true,configurable:true,
  });
}

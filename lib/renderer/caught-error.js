import {types} from 'node:util';

// A compartment shares the engine's bytecode and hence its implicit
// exceptions (e.g. strict assignment to a getter or a Wasm call conversion).
// At catch entry only those pristine native prototypes need adoption.
// Author errors already have their own realm. Never inspect a thrown proxy.
const intrinsicErrors=[TypeError,RangeError,SyntaxError,ReferenceError,URIError,EvalError]
  .map(C=>[C.prototype,C.name]);

const realmErrors=new WeakMap();
const nativeException=WebAssembly.Exception?.prototype;
const exceptionIs=nativeException?.is;
const probeTag=nativeException?new WebAssembly.Tag({parameters:[]}):null;

export function caughtErrorAdopter(global){
  let prototypes=realmErrors.get(global);
  if(!prototypes){
    prototypes=new Map(intrinsicErrors.map(([proto,name])=>[proto,global[name].prototype]));
    realmErrors.set(global,prototypes);
  }
  return error=>{
    if(!error||typeof error!=='object'||types.isProxy(error))return;
    const current=Object.getPrototypeOf(error);
    const prototype=prototypes.get(current);
    if(!prototype)return;
    if(current===nativeException){
      // Wasm exceptions have their own slots, not [[ErrorData]].
      try{Reflect.apply(exceptionIs,error,[probeTag])}catch{return}
    }else if(!types.isNativeError(error))return;
    if(Object.isExtensible(error))Object.setPrototypeOf(error,prototype);
  };
}

export function registerIntrinsicError(global,base,prototype){
  realmErrors.get(global).set(base,prototype);
}

import {types} from 'node:util';

// A compartment shares the engine's bytecode and hence its implicit
// exceptions (e.g. strict assignment to a getter or a Wasm call conversion).
// At catch entry only those pristine native prototypes need adoption.
// Author errors already have their own realm. Never inspect a thrown proxy.
const intrinsicErrors=[TypeError,RangeError,SyntaxError,ReferenceError,URIError,EvalError]
  .map(C=>[C.prototype,C.name]);

export function caughtErrorAdopter(global){
  const prototypes=new Map(intrinsicErrors.map(([proto,name])=>[proto,global[name].prototype]));
  return error=>{
    if(!types.isProxy(error)&&types.isNativeError(error)){
      const prototype=prototypes.get(Object.getPrototypeOf(error));
      if(prototype&&Object.isExtensible(error))Object.setPrototypeOf(error,prototype);
    }
  };
}

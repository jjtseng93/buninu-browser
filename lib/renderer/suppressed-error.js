// Use Bun's native error slots and argument conversion, with the document's
// Error hierarchy rather than exposing a shared host constructor/prototype.
const NativeSuppressedError=globalThis.SuppressedError;
export function suppressedErrorInterface(PageError,expose=value=>value) {
  function SuppressedError(error,suppressed,message) {
    return expose(Reflect.construct(NativeSuppressedError,arguments,new.target??SuppressedError));
  }
  Object.setPrototypeOf(SuppressedError,PageError);
  const prototype=Object.create(PageError.prototype);
  for(const [name,value] of Object.entries({constructor:SuppressedError,name:'SuppressedError',message:''}))
    Object.defineProperty(prototype,name,{value,writable:true,configurable:true});
  Object.defineProperty(SuppressedError,'prototype',{value:prototype,writable:false});
  return SuppressedError;
}

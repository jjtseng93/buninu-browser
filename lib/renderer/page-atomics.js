const descriptors=Object.getOwnPropertyDescriptors(Atomics);
const errorPrototypes=[TypeError,RangeError,SyntaxError].map(C=>[C.name,C.prototype]);
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

export function primitive(value,hint,TypeError) {
  const exotic=value[Symbol.toPrimitive];
  if(exotic!=null){
    if(typeof exotic!=='function')throw new TypeError('Symbol.toPrimitive is not callable');
    const result=Reflect.apply(exotic,value,[hint]);
    if(!object(result))return result;
    throw new TypeError('Cannot convert object to primitive');
  }
  for(const key of hint==='string'?['toString','valueOf']:['valueOf','toString']){
    const method=value[key];
    if(typeof method==='function'){
      const result=Reflect.apply(method,value,[]);
      if(!object(result))return result;
    }
  }
  throw new TypeError('Cannot convert object to primitive');
}

export function installPageAtomics(page) {
  const TypeError=page.TypeError,objectPrototype=page.Object.prototype;
  const promisePrototype=page.Promise.prototype;
  const errors=new Map(errorPrototypes.map(([name,prototype])=>[prototype,page[name].prototype]));
  const local=Object.create(objectPrototype);
  for(const key of Reflect.ownKeys(descriptors)){
    const descriptor=descriptors[key],operation=descriptor.value;
    if(typeof operation!=='function'){Object.defineProperty(local,key,descriptor);continue;}
    const method={[key](...args){
      // Native operations perform all validation and atomic memory access.
      // Track only exceptions escaping author coercion callbacks so those
      // exact exceptions are never mistaken for fresh intrinsic failures.
      let authorError=false;
      const protect=value=>object(value)?{[Symbol.toPrimitive](hint){
        try{return primitive(value,hint,TypeError);}catch(error){authorError=true;throw error;}
      }}:value;
      const first=key==='isLockFree'||key==='pause'?0:1;
      for(let index=first;index<args.length;index++)args[index]=protect(args[index]);
      if(key==='wait'){
        const timeout=args[3];
        args[3]={[Symbol.toPrimitive](){
          // DoWait checks whether the agent can block immediately after
          // ToNumber(timeout), before comparing memory or adding a waiter.
          // Abort at this boundary; Window agents must never enter the wait.
          +timeout;
          throw new TypeError('Atomics.wait cannot block a Window agent');
        }};
      }
      try {
        const result=Reflect.apply(operation,this,args);
        if(key==='waitAsync'){
          Object.setPrototypeOf(result,objectPrototype);
          if(result.async)Object.setPrototypeOf(result.value,promisePrototype);
        }
        return result;
      } catch(error) {
        if(!authorError&&object(error)){
          const prototype=errors.get(Object.getPrototypeOf(error));
          if(prototype)Object.setPrototypeOf(error,prototype);
        }
        throw error;
      }
    }}[key];
    Object.defineProperty(method,'length',{value:operation.length,configurable:true});
    Object.defineProperty(local,key,{...descriptor,value:method});
  }
  page.Atomics=local;
}

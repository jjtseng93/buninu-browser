// Public operations belong to the document's Function realm. Shared native
// operations stay hardened in the engine; mutable document objects receive
// local, non-constructable forwarding operations with stable alias identity.
export function localizePageApiFunctions(page) {
  const functionPrototype=page.Function.prototype;
  const seen=new Set([Object.prototype,Function.prototype,page]);
  const functions=new Map();
  const local=fn=>{
    if(typeof fn!=='function')return fn;
    if(Object.getPrototypeOf(fn)===functionPrototype&&!Object.hasOwn(fn,'prototype'))return fn;
    let result=functions.get(fn);
    if(result)return result;
    result={[fn.name](...args){return Reflect.apply(fn,this,args);}}[fn.name];
    Object.defineProperty(result,'length',{value:fn.length,configurable:true});
    Object.setPrototypeOf(result,functionPrototype);
    functions.set(fn,result);
    return result;
  };
  const constructor=value=>typeof value==='function'&&Object.getOwnPropertyDescriptor(value,'prototype')?.value;
  function visit(value,depth=3){
    if(value===null||typeof value!=='object'&&typeof value!=='function'||seen.has(value)||!Object.isExtensible(value))return;
    seen.add(value);
    if(typeof value==='function'&&Object.getPrototypeOf(value)===Function.prototype)Object.setPrototypeOf(value,functionPrototype);
    for(const key of Reflect.ownKeys(value)){
      if(key==='constructor'||typeof value==='function'&&(['prototype','name','length'].includes(key)
        ||value!==functionPrototype&&['arguments','caller'].includes(key)))continue;
      const descriptor=Object.getOwnPropertyDescriptor(value,key);
      if(descriptor.get||descriptor.set){
        if(descriptor.configurable)Object.defineProperty(value,key,{...descriptor,get:local(descriptor.get),set:local(descriptor.set)});
      }else if(typeof descriptor.value==='function'){
        // Namespace members such as Intl.NumberFormat are constructors too.
        // Keep their construct operation while localizing their public APIs.
        if(/^[A-Z]/.test(String(key))&&constructor(descriptor.value))visit(descriptor.value,depth);
        else if(descriptor.configurable||descriptor.writable)Object.defineProperty(value,key,{...descriptor,value:local(descriptor.value)});
      }else if(depth>0&&descriptor.value&&typeof descriptor.value==='object')visit(descriptor.value,depth-1);
    }
    const prototype=Object.getOwnPropertyDescriptor(value,'prototype')?.value;
    if(prototype)visit(prototype,depth);
    const parent=Object.getPrototypeOf(value);
    if(parent!==functionPrototype&&parent!==page.Object.prototype)visit(parent,depth);
  }
  for(const key of Reflect.ownKeys(page)){
    if(typeof key==='string'&&key.startsWith('$buninu$'))continue;
    const descriptor=Object.getOwnPropertyDescriptor(page,key),value=descriptor?.value;
    if(typeof value==='function'){
      if((/^[A-Z]/.test(String(key))||/^webkit[A-Z]/.test(String(key)))&&constructor(value))visit(value);
      else if(key==='eval'){
        // Direct eval's identity was captured when its lexical bridge was
        // installed. Keep that same operation while assigning its prototype.
        Object.setPrototypeOf(value,functionPrototype);
      }else if(descriptor.configurable||descriptor.writable)
        Object.defineProperty(page,key,{...descriptor,value:local(value)});
    }else visit(value);
  }
}

import {types} from 'node:util';

// Ordinary object literals and Object() share a mutable prototype belonging
// to this document. Existing objects and explicit literal __proto__ values
// retain their identity; shared host prototypes are never modified.
export function installPageObject(page,functions) {
  const Base=page.Object, shared=Base.prototype;
  const prototype=Object.create(null);
  for(const key of Reflect.ownKeys(shared)) {
    if(key==='constructor')continue;
    let descriptor={...Object.getOwnPropertyDescriptor(shared,key),configurable:true};
    // SES override-tames shared Object methods into accessors. Restore the
    // original data property before localizing its callable in this document.
    const original=descriptor.get&&Object.getOwnPropertyDescriptor(descriptor.get,'originalValue');
    if(original&&'value' in original)descriptor={value:original.value,enumerable:descriptor.enumerable,configurable:true};
    if('value' in descriptor)descriptor.writable=true;
    Object.defineProperty(prototype,key,descriptor);
  }
  const boxed={number:page.Number.prototype,string:page.String.prototype,boolean:page.Boolean.prototype,
    bigint:page.BigInt.prototype,symbol:page.Symbol.prototype};
  const arrayPrototype=page.Array.prototype;
  const isObject=value=>value!==null&&(typeof value==='object'||typeof value==='function');
  const methodPlans=new Map();
  const adopt=(value,methodPlan='')=>{
    if(Object.getPrototypeOf(value)===shared)Object.setPrototypeOf(value,prototype);
    const inferNames=methodPlan[0]==='!';
    if(inferNames)methodPlan=methodPlan.slice(1);
    if(methodPlan){
      let methods=methodPlans.get(methodPlan);
      if(!methods){methods=JSON.parse(decodeURIComponent(methodPlan));methodPlans.set(methodPlan,methods);}
      for(const [key,kind] of methods){
        const descriptor=Object.getOwnPropertyDescriptor(value,key);
        if(descriptor)functions().adopt(kind==='get'?descriptor.get:kind==='set'?descriptor.set:descriptor.value);
      }
    }
    if(inferNames)functions().nameProperties(value);
    return value;
  };
  const convert=value=>{
    if(isObject(value))return value;
    const result=Base(value),parent=boxed[typeof value];
    return parent?Object.setPrototypeOf(result,parent):adopt(result);
  };
  const Local=new Proxy(function Object(value){return convert(value);},{
    construct(_target,args,newTarget){
      if(newTarget===Local)return convert(args[0]);
      const parent=newTarget.prototype;
      return Base.create(isObject(parent)?parent:prototype);
    },
  });
  Object.defineProperty(Local,'prototype',{value:prototype,writable:false});
  Object.defineProperty(prototype,'constructor',{value:Local,writable:true,configurable:true});
  for(const key of Reflect.ownKeys(Base))if(!['prototype','name','length'].includes(key)) {
    const descriptor={...Object.getOwnPropertyDescriptor(Base,key),configurable:true};
    if('value' in descriptor)descriptor.writable=true;
    Object.defineProperty(Local,key,descriptor);
  }
  const ordinary=Function.prototype[Symbol.hasInstance];
  Object.defineProperty(Local,Symbol.hasInstance,{value(value){
    return Reflect.apply(ordinary,this,[value]) || this===Local && Reflect.apply(ordinary,Base,[value]);
  },configurable:true});
  const array=value=>Object.setPrototypeOf(value,arrayPrototype);
  // Native operations such as a multi-result Wasm export can allocate an
  // array without going through the literal or constructor adapter. Reflect
  // the same local Array prototype used by the member bridge, without
  // modifying the result or overriding a Proxy's getPrototypeOf trap.
  const arrayParent=(value,parent)=>parent===Array.prototype&&!types.isProxy(value)&&Array.isArray(value)
    ? arrayPrototype : parent;
  page.Reflect.getPrototypeOf={getPrototypeOf(value){
    return arrayParent(value,Reflect.getPrototypeOf(value));
  }}.getPrototypeOf;
  const operations={
    fromEntries:value=>adopt(Base.fromEntries(value)),
    getOwnPropertyDescriptor(value, key){const result=Base.getOwnPropertyDescriptor(value, key);return result===undefined?result:adopt(result);},
    getOwnPropertyDescriptors(value){
      const result=Base.getOwnPropertyDescriptors(value);
      for(const key of Reflect.ownKeys(result))adopt(result[key]);
      return adopt(result);
    },
    getPrototypeOf(value){return boxed[typeof value]??arrayParent(value,Base.getPrototypeOf(value));},
    assign(target,...sources){return Base.assign(target==null?target:convert(target),...sources);},
    keys:value=>array(Base.keys(value)),
    values:value=>array(Base.values(value)),
    entries(value){const result=Base.entries(value);for(const entry of result)array(entry);return array(result);},
    getOwnPropertyNames:value=>array(Base.getOwnPropertyNames(value)),
    getOwnPropertySymbols:value=>array(Base.getOwnPropertySymbols(value)),
  };
  if(Base.groupBy)operations.groupBy=(value, callback)=>{
    const result=Base.groupBy(value, callback);for(const key of Reflect.ownKeys(result))array(result[key]);return result;
  };
  for(const [name,method] of Object.entries(operations)){
    Object.defineProperty(method,'name',{value:name});
    Object.defineProperty(method,'length',{value:Base[name].length});
    Object.defineProperty(Local,name,{value:method,writable:true,configurable:true});
  }
  for(const C of [page.Array,page.Number,page.String,page.Boolean,page.BigInt,page.Symbol,page.Error])
    if(Object.isExtensible(C.prototype)&&Object.getPrototypeOf(C.prototype)===shared)
      Object.setPrototypeOf(C.prototype,prototype);
  for(const name of ['Math','JSON','Reflect'])Object.setPrototypeOf(page[name],prototype);
  page.Object=Local;
  const parse=page.JSON.parse;
  const exposeJSON=value=>{
    if(!isObject(value))return value;
    if(Object.getPrototypeOf(value)===Array.prototype)return array(value);
    return adopt(value);
  };
  page.JSON.parse={parse(text,reviver){
    // Native parsing produces a tree of own data properties. Without a
    // reviver, localize each container once, without allocating a context
    // and invoking a callback for every primitive. Avoid recursion on deep JSON.
    if(typeof reviver!=='function'){
      const root=parse(text);
      if(!isObject(root))return root;
      const stack=[root];
      while(stack.length){
        const value=stack.pop();
        if(Array.isArray(value)){
          // Without a reviver, parsed arrays are dense and cannot have
          // named elements. Avoid allocating a list of index strings.
          for(let i=0;i<value.length;i++){
            const child=value[i];
            if(isObject(child))stack.push(child);
          }
          array(value);
        }else{
          for(const key of Object.keys(value)){
            const child=value[key];
            if(isObject(child))stack.push(child);
          }
          adopt(value);
        }
      }
      return root;
    }
    const returned=new WeakSet();
    return parse(text,function(key,value,context){
      exposeJSON(this);
      if(context&&typeof context==='object')adopt(context);
      if(!isObject(value)||!returned.has(value))exposeJSON(value);
      const result=Reflect.apply(reviver,this,arguments);
      if(isObject(result))returned.add(result);
      return result;
    });
  }}.parse;
  return adopt;
}

// Only mutable interface prototypes are document-owned. Host intrinsics and
// imported shared APIs were hardened before entering the document.
export function rebasePageObjectInterfaces(page) {
  for(const key of Reflect.ownKeys(page)) {
    const C=Object.getOwnPropertyDescriptor(page,key)?.value;
    if(typeof C!=='function')continue;
    const prototype=Object.getOwnPropertyDescriptor(C,'prototype')?.value;
    if(prototype&&Object.getPrototypeOf(prototype)===Object.prototype&&Object.isExtensible(prototype))
      Object.setPrototypeOf(prototype,page.Object.prototype);
  }
}

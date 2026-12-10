import {evalBindingOwner} from './eval-environment.js';

const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
export const EVAL_RESOLVE='$buninu$evalResolve';

// References retain their binding object across argument evaluation and
// compound assignments. Looking the name up again at the eventual call/write
// would observe intervening unscopables/property changes a second time.
export function createWithEvalBindings(page){
  const {Object:PageObject,TypeError,ReferenceError}=page,scopes=new WeakMap();
  const hasBinding=(value,name)=>{
    if(!Reflect.has(value,name))return false;
    const excluded=value[Symbol.unscopables];
    return !object(excluded)||!excluded[name];
  };
  function reference(base,name,{receiver,lexical=false,missing=false,strict=false}={}){
    const read=()=>{
      if(missing)throw new ReferenceError(`${name} is not defined`);
      return Reflect.get(base,name,base);
    };
    return Object.defineProperties(Object.create(null),{
      value:{get:read,set(value){
        if(missing&&strict)throw new ReferenceError(`${name} is not defined`);
        if(!Reflect.set(base,name,value,base)&&strict)throw new TypeError(`Cannot assign to ${name}`);
      }},
      optional:{get:()=>missing?undefined:read()},
      evaluation:{get:()=>({value:read(),receiver})},
      callable:{get(){
        const value=read();
        return typeof value==='function'?function(...args){return Reflect.apply(value,receiver,args);}:value;
      }},
      remove:{get:()=>lexical?false:missing?true:Reflect.deleteProperty(base,name)},
    });
  }
  const globalReference=(name,strict)=>reference(page,name,{missing:!Reflect.has(page,name),strict});
  function resolveWith(record,name,environment,fallback,strict){
    const owner=evalBindingOwner(environment,name,record.boundary);
    if(owner)return reference(owner,name,{strict});
    if(hasBinding(record.object,name))return reference(record.object,name,{receiver:record.object,strict});
    if(Object.hasOwn(record.bindings,name))return reference(record.bindings,name,{lexical:true,strict});
    if(record.parentContext)return resolveWith(record.parentContext,name,record.boundary,fallback,strict);
    const outerOwner=evalBindingOwner(record.boundary,name);
    if(outerOwner)return reference(outerOwner,name,{strict});
    const outer=scopes.get(record.parentScope)??fallback;
    return outer?outer(name,null,strict):globalReference(name,strict);
  }
  return {
    make(value,fallback,boundary,descriptors={},parentContext=null,parentScope=null){
      if(value===null||value===undefined)throw new TypeError('Cannot convert undefined or null to object');
      return {object:PageObject(value),fallback,boundary,
        bindings:Object.defineProperties(Object.create(null),descriptors),parentContext,parentScope};
    },
    callee(record,environment){
      const owner=evalBindingOwner(environment,'eval',record.boundary);
      if(owner)return {value:owner.eval,receiver:undefined};
      if(hasBinding(record.object,'eval'))return {value:Reflect.get(record.object,'eval'),receiver:record.object};
      return record.fallback();
    },
    install(scope,{context,locals=[],environment,parentScope,dynamicBindings,strict}){
      const localNames=new Set(locals),parent=scopes.get(parentScope);
      const resolve=(name,within,referenceStrict=strict,innerEnvironment,lexicalEnvironment)=>{
        if(within)return resolveWith(within,name,innerEnvironment,resolve,referenceStrict);
        const innerOwner=evalBindingOwner(innerEnvironment,name);
        if(innerOwner)return reference(innerOwner,name,{strict:referenceStrict});
        if(lexicalEnvironment)return reference(lexicalEnvironment,name,{lexical:true,strict:referenceStrict});
        if(localNames.has(name)&&Object.hasOwn(scope,name))return reference(scope,name,{lexical:!dynamicBindings.has(name),strict:referenceStrict});
        if(context)return resolveWith(context,name,environment,parent,referenceStrict);
        const owner=evalBindingOwner(environment,name);
        if(owner)return reference(owner,name,{strict:referenceStrict});
        if(parent)return parent(name,null,referenceStrict);
        if(Object.hasOwn(scope,name))return reference(scope,name,{lexical:true,strict:referenceStrict});
        return globalReference(name,referenceStrict);
      };
      scopes.set(scope,resolve);
      Object.defineProperty(scope,EVAL_RESOLVE,{value:resolve});
      return scope;
    },
  };
}

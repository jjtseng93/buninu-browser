import {creationRealmOf} from './callback-realm.js';
import {types} from 'node:util';

// Capture the engine's legacy accessors before SES removes them. Never
// expose host call frames: only registered page functions may be inspected,
// and an unregistered (engine) caller is reported as null.
const nativeAccessors=new Map(['caller','arguments'].map(name=>[name,Object.getOwnPropertyDescriptor(Function.prototype,name)]));
export function installFunctionRestrictions(prototype,page) {
  const PageTypeError=page.TypeError;
  const check=value=>{
    const owner=typeof value==='function'&&!types.isProxy(value)?creationRealmOf(value):null;
    if(!owner)throw new PageTypeError('Restricted function property');
    return owner;
  };
  for(const [name,native] of nativeAccessors){
    const accessors={
      get [name](){
        const owner=check(this);
        let value;
        try{value=Reflect.apply(native.get,this,[]);}catch{throw new PageTypeError('Restricted function property');}
        if(name==='caller')return typeof value==='function'&&!creationRealmOf(value)?null:value;
        if(value&&owner.ObjectPrototype&&Object.getPrototypeOf(value)===Object.prototype)Object.setPrototypeOf(value,owner.ObjectPrototype);
        return value;
      },
      set [name](value){
        check(this);
        try{return Reflect.apply(native.set,this,[value]);}catch{throw new PageTypeError('Restricted function property');}
      },
    };
    Object.defineProperty(prototype,name,{...Object.getOwnPropertyDescriptor(accessors,name),enumerable:false,configurable:true});
  }
}

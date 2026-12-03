import {encodingString} from '../renderer/encoding-string.js';
// IndexedDB returns snapshots: a previously obtained list must not change when
// a later schema edit or abort changes the database's current names.
export function createDOMStringLists({global=()=>globalThis}={}){
 const slots=new WeakMap();
 const fail=message=>new (global().TypeError)(message);
 function DOMStringList(){throw fail('Illegal constructor');}
 const values=self=>{const list=slots.get(self);if(!list)throw fail('Illegal invocation');return list;};
 const index=key=>typeof key==='string'&&/^(0|[1-9][0-9]*)$/.test(key)&&Number(key)<4294967295;
 Object.defineProperties(DOMStringList.prototype,{
  length:{get(){return values(this).length;},enumerable:true,configurable:true},
  item:{value:function item(position){
   const list=values(this);if(!arguments.length)throw fail('Missing index');
   // Unary + supplies Web IDL's ToNumber (BigInt and Symbol are invalid).
   // Do not catch author valueOf exceptions.
   if(typeof position==='bigint'||typeof position==='symbol')throw fail('Invalid index');
   return list[(+position)>>>0]??null;
  },writable:true,enumerable:true,configurable:true},
  contains:{value:function contains(value){
   const list=values(this);if(!arguments.length)throw fail('Missing string');
   return list.includes(encodingString(value,(_name,message)=>fail(message)));
  },writable:true,enumerable:true,configurable:true},
  [Symbol.toStringTag]:{value:'DOMStringList',configurable:true},
  [Symbol.iterator]:{value:Array.prototype.values,writable:true,configurable:true},
 });
 function create(names){
  const list=[...names].sort(),target=Object.create(DOMStringList.prototype);
  for(let i=0;i<list.length;i++)Object.defineProperty(target,i,{value:list[i],writable:false,enumerable:true,configurable:true});
  const object=new Proxy(target,{
   set:(target,key,value,receiver)=>index(key)?false:Reflect.set(target,key,value,receiver),
   defineProperty:(target,key,descriptor)=>index(key)?false:Reflect.defineProperty(target,key,descriptor),
   deleteProperty:(target,key)=>index(key)&&Number(key)<list.length?false:Reflect.deleteProperty(target,key),
   preventExtensions:()=>false,
  });
  slots.set(object,list);return object;
 }
 return {DOMStringList,create};
}

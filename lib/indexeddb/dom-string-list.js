import {encodingString} from '../renderer/encoding-string.js';
import {geometryNumber} from '../renderer/geometry-number.js';
// The brand is shared across documents; interface prototypes and conversion
// errors still belong to the document that created each operation.
const slots = new WeakMap();
// IndexedDB names are sorted snapshots. Location uses the same interface but
// must preserve ancestor order and repeated origins.
export function createDOMStringLists({global=()=>globalThis}={}){
 let TypeErrorCtor;
 const fail=message=>new (TypeErrorCtor??global().TypeError)(message);
 const failNumber=message=>{throw fail(message);};
 function DOMStringList(){throw fail('Illegal constructor');}
 const values=self=>{const list=slots.get(self);if(!list)throw fail('Illegal invocation');return list;};
 const index=key=>typeof key==='string'&&/^(0|[1-9][0-9]*)$/.test(key)&&Number(key)<4294967295;
 Object.defineProperties(DOMStringList.prototype,{
  length:{get(){return values(this).length;},enumerable:true,configurable:true},
  item:{value:function item(position){
   const list=values(this);if(!arguments.length)throw fail('Missing index');
   // ToNumber errors belong to this interface; author hooks propagate unchanged.
   return list[(typeof position==='number'?position:geometryNumber(position,failNumber))>>>0]??null;
  },writable:true,enumerable:true,configurable:true},
  contains:{value:function contains(value){
   const list=values(this);if(!arguments.length)throw fail('Missing string');
   return list.includes(encodingString(value,(_name,message)=>fail(message)));
  },writable:true,enumerable:true,configurable:true},
  [Symbol.toStringTag]:{value:'DOMStringList',configurable:true},
  [Symbol.iterator]:{value:Array.prototype.values,writable:true,configurable:true},
 });
 function create(names, {sort=true}={}){
  const list=[...names],target=Object.create(DOMStringList.prototype);
  if(sort)list.sort();
  for(let i=0;i<list.length;i++)Object.defineProperty(target,i,{value:list[i],writable:false,enumerable:true,configurable:true});
  const object=new Proxy(target,{
   set:(target,key,value,receiver)=>index(key)?false:Reflect.set(target,key,value,receiver),
   defineProperty:(target,key,descriptor)=>index(key)?false:Reflect.defineProperty(target,key,descriptor),
   deleteProperty:(target,key)=>index(key)&&Number(key)<list.length?false:Reflect.deleteProperty(target,key),
   preventExtensions:()=>false,
  });
  slots.set(object,list);return object;
 }
 return {DOMStringList,create,initialize(page){TypeErrorCtor??=page.TypeError;}};
}

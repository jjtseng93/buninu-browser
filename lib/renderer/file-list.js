import {geometryNumber} from './geometry-number.js';

// Private slots are shared across realms. A borrowed getter accepts a genuine
// foreign FileList, never a prototype/tag imitation or a Proxy around one.
const lists=new WeakMap();
const isIndex=key=>typeof key==='string'&&/^(0|[1-9][0-9]*)$/.test(key)&&Number(key)<0xffffffff;
export const fileListFiles=value=>lists.get(value);

export function fileListInterface({global=()=>globalThis,exposeFile=value=>value}={}) {
 let intrinsics;
 const fail=message=>{throw new (intrinsics?.TypeError??global().TypeError)(message);};
 const targets=new WeakMap();
 const values=self=>lists.get(self)??fail('Illegal invocation');
 function FileList(){fail('Illegal constructor');}
 Object.defineProperties(FileList.prototype,{
  length:{get(){return values(this).length;},enumerable:true,configurable:true},
  item:{value:function item(index){
   const files=values(this);if(!arguments.length)fail('item requires an index');
   return files[geometryNumber(index,fail)>>>0]??null;
  },writable:true,enumerable:true,configurable:true},
  [Symbol.toStringTag]:{value:'FileList',configurable:true},
  [Symbol.iterator]:{value:Array.prototype.values,writable:true,configurable:true},
 });
 Object.defineProperty(FileList,'prototype',{writable:false});
 function create(files=[]) {
  const contents=Object.freeze(Array.from(files,exposeFile)),target=Object.create(FileList.prototype);
  for(let i=0;i<contents.length;i++)Object.defineProperty(target,i,{value:contents[i],writable:false,enumerable:true,configurable:true});
  // Legacy indexed getters reject writes to *all* array indices. Ordinary
  // expandos remain possible; freezing the entire list would be incorrect.
  let view;
  view=new Proxy(target,{
   set:(target,key,value,receiver)=>receiver===view&&isIndex(key)?false:Reflect.set(target,key,value,receiver),
   defineProperty:(target,key,descriptor)=>isIndex(key)?false:Reflect.defineProperty(target,key,descriptor),
   deleteProperty:(target,key)=>isIndex(key)&&Number(key)<values(view).length?false:Reflect.deleteProperty(target,key),
   preventExtensions:()=>false,
  });
  targets.set(view,target);lists.set(view,contents);return view;
 }
 function replace(view,files) {
  const target=targets.get(view),before=values(view),after=Object.freeze(Array.from(files,exposeFile));
  for(let i=after.length;i<before.length;i++)delete target[i];
  for(let i=0;i<after.length;i++)Object.defineProperty(target,i,{value:after[i],writable:false,enumerable:true,configurable:true});
  lists.set(view,after);
 }
 return {FileList,create,replace,initialize(value){
  intrinsics={TypeError:value.TypeError};
  Object.setPrototypeOf(FileList.prototype,value.Object.prototype);
  Object.defineProperty(FileList.prototype,Symbol.iterator,{value:value.Array.prototype.values,writable:true,configurable:true});
 }};
}
export const defaultFileLists=fileListInterface();

import {types} from 'node:util';

// Bun can clone a Module between threads but its process serializer cannot
// encode one. Keep the exact BufferSource slice private for permitted
// same-agent-cluster messages. Never read shadowed fields from a page view.
const modules=new WeakMap(),NativeModule=WebAssembly.Module;
const accessors=prototype=>['buffer','byteOffset','byteLength'].map(key=>Object.getOwnPropertyDescriptor(prototype,key).get);
const data=accessors(DataView.prototype),typed=accessors(Object.getPrototypeOf(Uint8Array.prototype));

export function wasmBytes(input,copy=true){
  try{
    if(types.isAnyArrayBuffer(input))return copy?new Uint8Array(new Uint8Array(input)):new Uint8Array(input);
    if(!ArrayBuffer.isView(input))return null;
    const [buffer,offset,length]=types.isDataView(input)?data:typed;
    const view=new Uint8Array(buffer.call(input),offset.call(input),length.call(input));
    return copy?new Uint8Array(view):view;
  }catch{return null}
}

// Only replay options we can snapshot without a second observable dictionary
// conversion. An unknown option source must never change the module's meaning.
export function wasmOptions(input){
  if(input==null)return {};
  if(typeof input!=='object'||types.isProxy(input))return null;
  const result={};
  for(const key of ['builtins','importedStringConstants']){
    let d;
    for(let object=input;object;object=Object.getPrototypeOf(object)){
      if(types.isProxy(object))return null;
      d=Object.getOwnPropertyDescriptor(object,key);
      if(d)break;
    }
    if(!d)continue;
    if(!('value' in d))return null;
    if(d.value===undefined)continue;
    if(key==='builtins'){
      if(!Array.isArray(d.value)||types.isProxy(d.value))return null;
      result.builtins=[];
      for(let i=0;i<d.value.length;i++){
        const value=Object.getOwnPropertyDescriptor(d.value,i)?.value;
        if(typeof value!=='string')return null;
        result.builtins.push(value);
      }
    }else if(typeof d.value==='string')result[key]=d.value;
    else return null;
  }
  return result;
}

export function rememberModule(value,bytes,options){
  if(bytes&&options)modules.set(value,{bytes,options});
}
export const moduleSource=value=>modules.get(value);
export function inheritModuleSources(from,to){
  if(!from)return;
  for(let i=0;i<from.length;i++){
    const source=modules.get(from[i][1]);
    if(source)modules.set(to[i][1],source);
  }
}
export function restoreModule({bytes,options}){
  if(!types.isUint8Array(bytes))throw new TypeError('Missing Wasm module bytes');
  const module=new NativeModule(bytes,options);
  rememberModule(module,bytes,options);
  return module;
}

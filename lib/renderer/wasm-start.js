import {functionRealmOf} from './callback-realm.js';
import {asIncumbent,incumbentWindow} from './script-settings.js';
import {moduleSource} from './wasm-source.js';

const {compile,compileStreaming,instantiate,Module:{imports}}=WebAssembly;
const then=Promise.prototype.then;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// Skip whole sections, including large code and data sections. Validation
// and decoding remain the native compiler's job.
function hasStart(bytes){
  if(!bytes)return false;
  for(let pos=8;pos<bytes.length;){
    const id=bytes[pos++];
    if(id===8)return true;
    let size=0,shift=0,b;
    do{
      if(shift>28||pos>=bytes.length)return false;
      b=bytes[pos++];
      size+=(b&127)*2**shift;
      shift+=7;
    }while(b&128);
    pos+=size;
  }
  return false;
}

// JSC calls Wasm start imports outside Bun's async context. Preserve the
// imported JS function's entry realm and the backup incumbent for a bound
// platform method. Keep the normal instantiate path for modules without
// starts. Descriptors distinguish callable externrefs from host functions.
export function instantiateWithSettings(args,bytes,streaming,source,isWasmFunction){
  const backup=incumbentWindow();
  if(!backup||!object(args[1]))return;
  if(!streaming&&!hasStart(bytes??moduleSource(args[0])?.bytes))return;
  const link=module=>{
    if(streaming&&!hasStart(source()))return instantiate(module,args[1]);
    const descriptors=imports(module);
    let index=0;
    const values=args[1];
    const env=new Proxy(Object.create(null),{
      get(_,key){
        const ns=Reflect.get(values,key);
        if(!object(ns))return ns;
        return new Proxy(Object.create(null),{
          get(_,name){
            const value=Reflect.get(ns,name);
            const descriptor=descriptors[index++];
            if(descriptor?.kind!=='function'||descriptor.module!==key||descriptor.name!==name||
                typeof value!=='function'||isWasmFunction(value))return value;
            return new Proxy(value,{
              apply(fn,self,params){
                if(incumbentWindow())return Reflect.apply(fn,self,params);
                const window=functionRealmOf(fn)?.window??backup;
                return asIncumbent(window,()=>Reflect.apply(fn,self,params));
              },
            });
          },
        });
      },
    });
    return instantiate(module,env);
  };
  if(!bytes&&!streaming)return link(args[0]);
  const compiled=(streaming?compileStreaming:compile)(args[0],args[2]);
  return Reflect.apply(then,compiled,[module=>Reflect.apply(then,link(module),[instance=>({module,instance})])]);
}

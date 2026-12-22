import {markNative} from './native-functions.js';

// The module map belongs to one script realm. Only the engine sees the
// original constructors and the underlying instance of each namespace.
const environments=new WeakMap();
const instances=new WeakMap();
const exportsOf=Object.getOwnPropertyDescriptor(WebAssembly.Instance.prototype,'exports').get;
const valueOf=Object.getOwnPropertyDescriptor(WebAssembly.Global.prototype,'value').get;
const importsOf=WebAssembly.Module.imports,descriptorsOf=WebAssembly.Module.exports;
const reserved=name=>name.startsWith('wasm:')||name.startsWith('wasm-js:');

export function wasmEnvironment(global){return environments.get(global)}

export function installWasmModules(global,wasm){
  const {TypeError,ReferenceError,SyntaxError}=global;
  const {compile,Instance,LinkError}=wasm;
  const method={namespaceInstance(namespace){
    const instance=instances.get(namespace);
    if(!instance)throw new TypeError('Expected a WebAssembly module namespace');
    return instance;
  }}.namespaceInstance;
  Object.setPrototypeOf(method,global.Function.prototype);
  Object.defineProperty(wasm,'namespaceInstance',{value:markNative(method,'namespaceInstance'),
    enumerable:true,writable:true,configurable:true});

  function prepare(module,namespace){
    const imports=importsOf(module),exports=descriptorsOf(module);
    if(imports.some(entry=>reserved(entry.name)||entry.module.startsWith('wasm-js:'))
        ||exports.some(entry=>reserved(entry.name)))
      throw new LinkError('Reserved WebAssembly module binding');
    const specifiers=[...new Set(imports.map(entry=>entry.module))];
    let raw;
    for(const {name,kind} of exports){
      Object.defineProperty(namespace,name,{enumerable:true,get(){
        if(!raw)throw new ReferenceError('Uninitialized WebAssembly export');
        if(kind!=='global')return raw[name];
        // JS observes live, unboxed globals. Other Wasm instances must
        // receive the actual global slot, including for non-JS value types.
        try{return valueOf.call(raw[name])}
        catch{throw new ReferenceError('WebAssembly global has no JavaScript value')}
      }});
    }
    Object.defineProperty(namespace,Symbol.toStringTag,{value:'Module'});
    Object.preventExtensions(namespace);
    return {
      requests:specifiers.map(specifier=>({specifier,type:null})),
      evaluate(dependencies){
        const bindings=Object.create(null);
        for(let i=0;i<specifiers.length;i++){
          const dep=dependencies[i],instance=instances.get(dep);
          bindings[specifiers[i]]=instance?exportsOf.call(instance):dep;
        }
        let instance;
        try{instance=new Instance(module,bindings)}
        catch(error){
          if(error instanceof ReferenceError)throw new LinkError('Uninitialized WebAssembly import');
          throw error;
        }
        raw=exportsOf.call(instance);
        instances.set(namespace,instance);
      },
    };
  }
  environments.set(global,{
    compile:bytes=>compile(bytes,{builtins:['js-string'],importedStringConstants:'wasm:js/string-constants'}),
    prepare,SyntaxError,
  });
}

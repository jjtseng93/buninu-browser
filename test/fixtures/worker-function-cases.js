export async function workerFunctionCases(){
 async function inside(){
  const output={},cases={
   shape:()=>[Function.name,Function.length,Object.getPrototypeOf(Function)===Function.prototype,typeof Function.prototype,Function.prototype.name,Function.prototype.length,Object.hasOwn(Function.prototype,'prototype')],
   thisValue:()=>[Function('return this')()===globalThis,Function('"use strict";return this')()===undefined],
   globalBindings:()=>{Function('workerFunctionMarker=7')();const result=globalThis.workerFunctionMarker;delete globalThis.workerFunctionMarker;return result},
   readonly:()=>{Function('crossOriginIsolated=true')();return crossOriginIsolated},
   duplicateParameters:()=>Function('x','x','return x')(1,2),
   strictDuplicate:()=>{try{Function('x','x','"use strict";return x')}catch(e){return e.name}},
   arguments:()=>[Function('x','arguments[0]=7;return x')(1),Function('x','"use strict";arguments[0]=7;return x')(1)],
   globalScope:()=>{let hidden=5;return Function('return typeof hidden')()},
   syntax:()=>{try{Function('x','return )')}catch(e){return e.name}},
   conversionOrder:()=>{const log=[],value=(name,text)=>({toString(){log.push(name);return text}}),Target=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});const f=Reflect.construct(Function,[value('parameter','x'),value('body','return x')],Target);return [log,f(3),Object.getPrototypeOf(f)===Target.prototype]},
   conversionThrow:()=>{const marker={};try{Function({toString(){throw marker}})}catch(e){return e===marker}},
   primitiveNewTarget:()=>{const target=new Proxy(function(){},{get(t,k,r){return k==='prototype'?null:Reflect.get(t,k,r)}}),f=Reflect.construct(Function,['return 9'],target);return [Object.getPrototypeOf(f)===Function.prototype,f()]},
   constructorIdentity:()=>{const f=Function('return 9');return [f.constructor===Function,Object.getPrototypeOf(f)===Function.prototype,f instanceof Function,f.name,f.length]},
   strictModuleUnchanged:()=>{let value;try{workerUndeclared=1;value='created';delete globalThis.workerUndeclared}catch(e){value=e.name}return value},
  };
  for(const [name,fn] of Object.entries(cases))try{output[name]=await fn()}catch(e){output[name]={error:e.name}};
  return output;
 }
 const results={};
 for(const type of ['classic','module']){
  const url=URL.createObjectURL(new Blob(['('+inside.toString()+')().then(result=>postMessage(result))'],{type:'text/javascript'})),worker=new Worker(url,{type});
  try{results[type]=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message))})}finally{worker.terminate();URL.revokeObjectURL(url)}
 }
 return results;
}

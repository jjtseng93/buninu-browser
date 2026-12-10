export async function aggregateCases() {
const cases={
 all:async()=>{const input=[1],value=await Promise.all([input,2]);return [Object.getPrototypeOf(value)===Array.prototype,value[0]===input,Object.getPrototypeOf(input)===Array.prototype]},
 settled:async()=>{const value={},reason={},result=await Promise.allSettled([value,Promise.reject(reason)]);return [Object.getPrototypeOf(result)===Array.prototype,result.every(r=>Object.getPrototypeOf(r)===Object.prototype),result[0].value===value,result[1].reason===reason]},
 custom:()=>{const log=[];let output;function C(executor){log.push(['constructor',new.target===C,executor.length,Object.getPrototypeOf(executor)===Function.prototype]);executor(value=>{log.push(['result',Object.getPrototypeOf(value)===Array.prototype]);output=value},e=>log.push(['reject',e.name]))}
 Object.defineProperty(C,'resolve',{get(){log.push(['get-resolve',this===C]);return function(v){log.push(['resolve',this===C,v]);return {then(resolve,reject){log.push(['then',arguments.length]);resolve(v)}}}}});
 const input={[Symbol.iterator](){log.push(['iterator']);let n=0;return {next(){log.push(['next',n]);return n++?{done:true}:{value:7,done:false}}}}};
 const result=Promise.all.call(C,input);return [log,output,result instanceof C]},
 readonlyResolve:async()=>{class C extends Promise{};let receiver;Object.defineProperty(C,'resolve',{value:function(value){receiver=this;return Promise.resolve(value)},writable:false,configurable:false});const p=Promise.all.call(C,[7]);return [p instanceof C,receiver===C,await p]},
 customSettled:()=>{let result;function C(executor){executor(value=>{result=value},()=>{})}C.resolve=value=>({then(resolve,reject){value?resolve(value):reject('no')}});Promise.allSettled.call(C,[7,0]);return [result,Object.getPrototypeOf(result)===Array.prototype,result.every(x=>Object.getPrototypeOf(x)===Object.prototype)]},
 newTarget:()=>{const log=[];let C;const target=function(executor){log.push(new.target===C);executor(()=>{},()=>{})};C=new Proxy(target,{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});C.resolve=v=>({then(resolve){resolve(v)}});Promise.all.call(C,[]);return log},
 invalidConstructor:()=>{const log=[],C=()=>{};Object.defineProperty(C,'resolve',{get(){log.push('resolve');return ()=>{}}});try{Promise.all.call(C,[])}catch(e){log.push(e.name)}return log},
 missingCapability:()=>{let iterated=false;function C(){};try{Promise.all.call(C,{[Symbol.iterator](){iterated=true;return [][Symbol.iterator]()}})}catch(e){return [e.name,iterated]}},
 invalidCapability:()=>{function C(executor){executor(null,()=>{})}try{Promise.allSettled.call(C,[])}catch(e){return e.name}},
 duplicateExecutor:()=>{const log=[];function C(executor){executor(()=>{},()=>{});try{executor(()=>{},()=>{})}catch(e){log.push(e.name)}}C.resolve=()=>{};Promise.all.call(C,[]);return log},
 getterThrow:async()=>{const marker={};class C extends Promise{};Object.defineProperty(C,'resolve',{get(){throw marker}});try{await Promise.all.call(C,[])}catch(e){return e===marker}},
 iteratorThrow:async()=>{const marker={};try{await Promise.all({get [Symbol.iterator](){throw marker}})}catch(e){return e===marker}},
 iteratorClose:async()=>{const log=[],marker={};class C extends Promise{};C.resolve=()=>{throw marker};const input={[Symbol.iterator](){return {next(){log.push('next');return {done:false,value:1}},return(){log.push('return');return {done:true}}}}};try{await Promise.all.call(C,input)}catch(e){return [log,e===marker]}},
 jobs:async()=>{const log=[];Promise.resolve().then(()=>log.push('tick'));const result=Promise.all([1,Promise.resolve(2)]).then(()=>log.push('all'));queueMicrotask(()=>log.push('micro'));await result;return log},
 empty:()=>{const log=[];function C(executor){executor(value=>log.push(['resolve',value.length,Object.getPrototypeOf(value)===Array.prototype]),()=>{})}C.resolve=()=>{};Promise.all.call(C,[]);log.push('returned');return log},
};
const output={};
for(const [name,fn] of Object.entries(cases)){
  try{output[name]=await fn()}catch(e){output[name]={error:e.name,message:e.message}}
}
return output;
}

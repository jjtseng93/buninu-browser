(async()=>{
 const rows=[],shape=(error,realm=globalThis)=>({errorName:error.name,prototype:Object.getPrototypeOf(error)===realm.RangeError.prototype,constructor:error.constructor===realm.RangeError,stackPresent:typeof error.stack==='string'&&error.stack.length>0});
 const run=(name,fn,realm=globalThis)=>{try{rows.push({name,value:fn()})}catch(error){rows.push({name,...shape(error,realm)})}};
 for(const [name,value]of [['negative',-1],['fraction',1.5],['nan',NaN],['infinite',Infinity],['negativeInfinity',-Infinity],['overflow',2**32]]){
  run('call-'+name,()=>Array(value));run('construct-'+name,()=>new Array(value));
 }
 for(const [name,value]of [['zero',0],['negativeZero',-0],['length',2],['maximum',2**32-1]])run(name,()=>{const a=new Array(value);return [a.length,Object.getPrototypeOf(a)===Array.prototype,Object.hasOwn(a,0)]});
 for(const [name,value]of [['string','2'],['bigint',2n],['boolean',true],['undefined',undefined],['symbol',Symbol()]])run(name,()=>{const a=Array(value);return [a.length,a[0]===value,Object.getPrototypeOf(a)===Array.prototype]});
 let conversions=0;const value={[Symbol.toPrimitive](){conversions++;throw 12}};run('objectNoConversion',()=>{const a=Array(value);return [a[0]===value,conversions]});
 run('multipleArguments',()=>{const a=Array(-1,2);return [a.length,a[0],a[1]]});
 const order=[],target=new Proxy(function Target(){},{get(target,key,receiver){if(key==='prototype')order.push('prototype');return Reflect.get(target,key,receiver)}});
 run('prototypeBeforeRange',()=>Reflect.construct(Array,[-1],target));rows.push({name:'prototypeReads',value:order});
 for(const reason of [new RangeError('author'),new TypeError('author'),null,undefined,23]){
  let count=0;const target=new Proxy(function(){},{get(_target,key){if(key==='prototype'){count++;throw reason}return undefined}});
  try{Reflect.construct(Array,[-1],target)}catch(error){rows.push({name:'authorException',same:error===reason,count})}
 }
 class Derived extends Array{}run('subclassError',()=>new Derived(-1));run('subclassValid',()=>{const a=new Derived(2);return [a.length,Object.getPrototypeOf(a)===Derived.prototype]});
 const saved=RangeError;try{globalThis.RangeError=function(){throw 'overridden'};try{new Array(-1)}catch(error){rows.push({name:'capturedConstructor',value:Object.getPrototypeOf(error)===saved.prototype})}}finally{globalThis.RangeError=saved}
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;const other=frame.contentWindow;
 run('foreignConstructor',()=>new other.Array(-1),other);
 run('foreignNewTarget',()=>Reflect.construct(Array,[-1],other.Array));
 run('foreignMethodLocalNewTarget',()=>Reflect.construct(other.Array,[-1],Array),other);
 const foreignError=new other.RangeError('author');const foreignThrow=new Proxy(other.Array,{get(){throw foreignError}});try{Reflect.construct(Array,[-1],foreignThrow)}catch(error){rows.push({name:'foreignAuthorException',value:error===foreignError})}
 const method=Array;rows.push({name:'shape',value:[method.name,method.length,Object.getPrototypeOf(method)===Function.prototype,method.toString()]});
 run('proxyNativeText',()=>[Object,Function,Array,Map,Set,Date,ArrayBuffer,WeakRef,FinalizationRegistry].map(C=>C.toString()));
 const originalName=Object.getOwnPropertyDescriptor(Array,'name');try{
  Object.defineProperty(Array,'name',{configurable:true,get(){throw 'name getter'}});
  run('proxyNameNotRead',()=>Function.prototype.toString.call(Array));
 }finally{Object.defineProperty(Array,'name',originalName)}
 let proxyTraps=0;const authorProxy=new Proxy(function author(){},{get(){proxyTraps++;throw 'trap'}});
 run('authorProxy',()=>[typeof Function.prototype.toString.call(authorProxy)==='string',proxyTraps]);
 frame.remove();window.probeResult=rows;
})()

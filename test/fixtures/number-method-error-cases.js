(async()=>{
 const rows=[],record=(name,error,realm=globalThis)=>({name,errorName:error.name,prototype:Object.getPrototypeOf(error)===realm[error.name]?.prototype,constructor:error.constructor===realm[error.name],stackPresent:typeof error.stack==='string'&&error.stack.length>0});
 const run=(name,fn,realm=globalThis)=>{try{rows.push({name,value:fn()})}catch(error){rows.push(record(name,error,realm))}};
 const names=['valueOf','toString','toFixed','toExponential','toPrecision'];
 for(const method of names){
  for(const [name,value]of [['null',null],['undefined',undefined],['object',{}],['string','1'],['boolean',true],['bigint',1n],['symbol',Symbol()],['boxedProxy',new Proxy(new Number(1),{})]])run(method+'-'+name,()=>Number.prototype[method].call(value));
  run(method+'-shape',()=>{const fn=Number.prototype[method],d=Object.getOwnPropertyDescriptor(Number.prototype,method);return [fn.name,fn.length,d.writable,d.enumerable,d.configurable,Object.getPrototypeOf(fn)===Function.prototype,Object.hasOwn(fn,'prototype'),fn.toString()]});
 }
 for(const method of names.slice(1))for(const value of [undefined,0,1,2,10,100,101,-1,NaN,Infinity,1.9,1n,Symbol()])run(method+'-argument-'+String(value),()=>Number.prototype[method].call(1.25,value));
 for(const method of names.slice(1))for(const value of [NaN,Infinity,-Infinity])run(method+'-nonfinite-'+String(value),()=>Number.prototype[method].call(value,0));
 let reads=0,conversions=0;const receiver=new Proxy({},{get(){reads++;throw 13}}),argument={[Symbol.toPrimitive](){conversions++;throw 14}};
 for(const method of names.slice(1))run(method+'-brandBeforeCoercion',()=>Number.prototype[method].call(receiver,argument));rows.push({name:'receiverAndArgumentHooks',value:[reads,conversions]});
 for(const method of names.slice(1)){
  const log=[],argument={[Symbol.toPrimitive](hint){log.push(hint);return 2}};
  run(method+'-coercion',()=>Number.prototype[method].call(new Number(10.5),argument));rows.push({name:method+'-coercionOrder',value:log});
  for(const [name,argument]of [['nonCallable',{[Symbol.toPrimitive]:1}],['objectResult',{[Symbol.toPrimitive](){return {}}}],['noPrimitive',{valueOf(){return {}},toString(){return {}}}]])run(method+'-'+name,()=>Number.prototype[method].call(1,argument));
 }
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;const other=frame.contentWindow;
 for(const method of names)run(method+'-foreignReceiverError',()=>other.Number.prototype[method].call(null),other);
 for(const method of names.slice(1))run(method+'-foreignRangeError',()=>other.Number.prototype[method].call(1,-1),other);
 for(const method of names.slice(1))for(const reason of [new other.RangeError('author'),new other.TypeError('author'),null,undefined,23]){
  const argument={[Symbol.toPrimitive](){throw reason}};try{Number.prototype[method].call(1,argument)}catch(error){rows.push({name:method+'-authorError',same:error===reason})}
 }
 const Type=TypeError,Range=RangeError;try{
  globalThis.TypeError=globalThis.RangeError=function(){throw 'overridden'};
  for(const method of names.slice(1))for(const argument of [-1,1n])try{Number.prototype[method].call(1,argument)}catch(error){rows.push({name:method+'-captured',value:Object.getPrototypeOf(error)===(typeof argument==='bigint'?Type:Range).prototype})}
 }finally{globalThis.TypeError=Type;globalThis.RangeError=Range}
 const boxed=new Number(3);Object.defineProperty(boxed,Symbol.toPrimitive,{get(){throw 18}});Object.defineProperty(boxed,'valueOf',{get(){throw 19}});run('boxedInternalSlots',()=>Number.prototype.toString.call(boxed,2));
 frame.remove();window.probeResult=rows;
})()

(async()=>{
 const rows=[];
 const run=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message,localType:e.constructor===TypeError})}};
 const d=(o,k)=>{const x=Object.getOwnPropertyDescriptor(o,k);return x&&[x.enumerable,x.configurable,x.writable??null,typeof x.get,typeof x.set]};
 const shape=e=>[e.name,e.message,e.code,Object.prototype.toString.call(e),e.constructor===DOMException,e instanceof DOMException,e instanceof Error,Object.getPrototypeOf(e)===DOMException.prototype];
 await run('constructor',()=>[DOMException.name,DOMException.length,Object.getPrototypeOf(DOMException)===Function.prototype,d(DOMException,'prototype'),DOMException.toString()]);
 await run('prototype',()=>[Object.getOwnPropertyNames(DOMException.prototype),Object.getOwnPropertySymbols(DOMException.prototype).map(String),Object.getPrototypeOf(DOMException.prototype)===Error.prototype]);
 await run('constants',()=>Object.keys(DOMException).map(k=>[k,DOMException[k],DOMException.prototype[k],d(DOMException,k),d(DOMException.prototype,k)]));
 for(const [name,args]of [['default',[]],['message',['hello']],['null',[null,null]],['undefined',[undefined,undefined]],['unknown',['hello','MadeUp']],['abort',['hello','AbortError']],['clone',['hello','DataCloneError']]])await run(name,()=>shape(new DOMException(...args)));
 await run('without-new',()=>DOMException());
 await run('symbol-message',()=>new DOMException(Symbol('a')));
 await run('symbol-name',()=>new DOMException('a',Symbol('b')));
 await run('convert-order',()=>{const order=[];const a={toString(){order.push('message');return 'hi'}},b={toString(){order.push('name');return 'AbortError'}};const e=new DOMException(a,b);return[order,shape(e)]});
 await run('author-throw',()=>{const marker={};try{new DOMException({toString(){throw marker}})}catch(e){return e===marker}});
 await run('newtarget-order',()=>{const order=[],C=new Proxy(function(){},{get(t,k,r){if(k==='prototype')order.push('prototype');return Reflect.get(t,k,r)}});Reflect.construct(DOMException,[{toString(){order.push('message');return 'a'}},{toString(){order.push('name');return 'Error'}}],C);return order});
 await run('subclass',()=>{class E extends DOMException{};const e=new E('hello','AbortError');return[e instanceof E,e instanceof DOMException,e instanceof Error,Object.getPrototypeOf(e)===E.prototype,e.name,e.message,e.code]});
 const e=new DOMException('hello','AbortError');
 for(const key of ['name','message','code']){
  const getter=Object.getOwnPropertyDescriptor(DOMException.prototype,key).get;
  await run(key+'-descriptor',()=>[d(DOMException.prototype,key),getter.name,getter.length,Object.getPrototypeOf(getter)===Function.prototype,getter.toString()]);
  await run(key+'-brand',()=>getter.call({}));
  await run(key+'-proxy',()=>getter.call(new Proxy(e,{})));
  await run(key+'-proto-replaced',()=>{const x=new DOMException('hello','AbortError');Object.setPrototypeOf(x,null);return getter.call(x)});
 }
 await run('new-own',()=>[Object.getOwnPropertyNames(e),Object.keys(e),d(e,'stack'),Error.isError?.(e)]);
 await run('clone',()=>{let reads=0;Object.defineProperty(e,'extra',{enumerable:true,get(){reads++;throw 99}});const c=structuredClone(e);return[shape(c),c!==e,reads,Object.keys(c)]});
 await run('clone-graph',()=>{const original={e,map:new Map([[e,e]]),set:new Set([e])};original.self=original;const x=structuredClone(original);return[x.self===x,x.map.get(x.e)===x.e,x.set.has(x.e),shape(x.e)]});
 await run('clone-replaced-proto',()=>{const x=new DOMException('hi','DataCloneError');Object.setPrototypeOf(x,null);return shape(structuredClone(x))});
 const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.srcdoc='<!doctype html>';document.body.append(frame);await ready;const w=frame.contentWindow;
 await run('frame-constructors',()=>[DOMException===w.DOMException,DOMException.prototype===w.DOMException.prototype,Object.getPrototypeOf(w.DOMException)===w.Function.prototype,Object.getPrototypeOf(w.DOMException.prototype)===w.Error.prototype]);
 await run('frame-instance',()=>{const x=new w.DOMException('hello','AbortError');return[x.constructor===w.DOMException,x instanceof w.DOMException,x instanceof DOMException,x instanceof w.Error,x instanceof Error]});
 await run('borrowed-getter',()=>Object.getOwnPropertyDescriptor(DOMException.prototype,'name').get.call(new w.DOMException('hello','AbortError')));
 await run('foreign-getter-error',()=>{try{Object.getOwnPropertyDescriptor(w.DOMException.prototype,'name').get.call({})}catch(x){return[x.name,x.constructor===w.TypeError,x.constructor===TypeError]}});
 await run('foreign-conversion-error',()=>{try{new w.DOMException(Symbol())}catch(x){return[x.name,x.constructor===w.TypeError,x.constructor===TypeError]}});
 await run('clone-foreign',()=>{const x=w.structuredClone(e);return[x.constructor===w.DOMException,Object.getPrototypeOf(x)===w.DOMException.prototype,x.name,x.message]});
 for(const [name,fn]of [['abort',()=>AbortSignal.abort().reason],['clone-error',()=>{try{structuredClone(()=>{})}catch(x){return x}}],['keyboard-error',async()=>{try{await navigator.keyboard.lock(['invalid'])}catch(x){return x}}],['foreign-keyboard-error',async()=>{try{await w.navigator.keyboard.lock()}catch(x){return x}}]])await run(name,async()=>{const x=await fn();return[x.name,x.constructor===DOMException,x.constructor===w.DOMException]});
 frame.remove();
 window.probeResult=rows;
})().catch(e=>{window.probeResult={fatal:e.name,message:e.message,stack:e.stack}});

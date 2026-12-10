import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('dynamic function constructors convert arguments in order and reject source boundary escapes',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://dynamic.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const result=[];
   for(const C of [Function,(async function(){}).constructor,(function*(){}).constructor,(async function*(){}).constructor]){
    const seen=[],parameter={toString(){seen.push('parameter');return 'a'}},body={toString(){seen.push('body');return 'return a'}};
    const f=C(parameter,body);const failures=[];
    for(const args of [[Symbol(),''],[Symbol()],['a/*','*/){return 1;}//'],['} ) ; globalThis.dynamicEscaped=true; (function(){']]){
     try{C(...args);failures.push('accepted')}catch(e){failures.push(e.name)}
    }
    const sentinel={},throwOrder=[];let identity;
    try{C({toString(){throwOrder.push('parameter');throw sentinel}},{toString(){throwOrder.push('body');return ''}})}catch(e){identity=e===sentinel}
    result.push([seen,failures,!!globalThis.dynamicEscaped,throwOrder,identity,Object.getPrototypeOf(f)===C.prototype]);
   }
   return [result,Function('a//','return a')(4),Function('return typeof Bun')()];
  })()`)).toEqual([Array.from({length:4},()=>[['parameter','body'],['TypeError','TypeError','SyntaxError','SyntaxError'],false,['parameter'],true,true]),4,'undefined']);
 }finally{host.close();}
},20000);

test('classic worker dynamic functions use worker source preparation and globals',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://dynamic.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
   const code="const f=Function('return {values:[self===globalThis,typeof Bun],value:4}');postMessage(f());";
   const worker=new Worker(URL.createObjectURL(new Blob([code])));
   worker.onerror=event=>{worker.terminate();reject(Error(event.message));};
   worker.onmessage=event=>{worker.terminate();resolve(event.data);};
  })`)).toEqual({values:[true,'undefined'],value:4});
 }finally{host.close();}
},20000);

test('dynamic functions use the requested constructor prototype without running their body',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://dynamic.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   class Derived extends Function{}
   const f=new Derived('return 4');
   function Target(){}Target.prototype={marker:5};
   const g=Reflect.construct(Function,['return 6'],Target);
   const order=[];const proxy=new Proxy(function(){},{get(target,key,receiver){if(key==='prototype')order.push('prototype');return Reflect.get(target,key,receiver)}});
   const h=Reflect.construct(Function,[{toString(){order.push('parameter');return 'a'}},{toString(){order.push('body');return 'return a'}}],proxy);
   const before=order.slice();
   function Primitive(){}Primitive.prototype=1;
   const fallback=Reflect.construct(Function,['return 7'],Primitive);
   return [Object.getPrototypeOf(f)===Derived.prototype,f(),Object.getPrototypeOf(g)===Target.prototype,g.marker,g(),before,h(8),Object.getPrototypeOf(fallback)===Function.prototype,fallback()];
  })()`)).toEqual([true,4,true,5,6,['parameter','body','prototype'],8,true,7]);
 }finally{host.close();}
},20000);

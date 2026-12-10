import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Function.prototype is callable but nonconstructable and restricts strict function introspection',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://functions.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const keys=['length','name',Symbol.hasInstance],descriptors=keys.map(key=>{const d=Object.getOwnPropertyDescriptor(Function.prototype,key);return [d.writable,d.enumerable,d.configurable]});
   let construct;try{new Function.prototype}catch(e){construct=e instanceof TypeError}
   const restricted=[function(){'use strict'},()=>{},function(){}.bind(null),async function(){},function*(){}].map(f=>['caller','arguments'].map(key=>{try{f[key];return false}catch(e){return e instanceof TypeError}}));
   const get=Object.getOwnPropertyDescriptor(Function.prototype,'caller').get;
   const accessorRealms=['caller','arguments'].flatMap(key=>{const d=Object.getOwnPropertyDescriptor(Function.prototype,key);return [d.get,d.set].map(fn=>Object.getPrototypeOf(fn)===Function.prototype)});
   const bad=[null,{},Function.prototype,fetch,Proxy.revocable(function(){},{}).proxy].map(value=>{try{get.call(value);return false}catch(e){return e instanceof TypeError}});
   return [descriptors,construct,restricted,bad,Function.prototype()===undefined,Object.hasOwn(Function.prototype,'prototype'),
    Object.getPrototypeOf(Function.prototype[Symbol.hasInstance])===Function.prototype,accessorRealms];
  })()`)).toEqual([[[false,false,true],[false,false,true],[false,false,false]],true,Array.from({length:5},()=>[true,true]),Array(5).fill(true),true,false,true,Array(4).fill(true)]);
 }finally{host.close();}
},20000);

test('legacy caller and arguments stay within registered page functions and preserve their realm',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://functions.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   function f(value){const args=f.arguments;return [f.caller===g,args[0],args.callee===f,Object.getPrototypeOf(args)===Object.prototype]}
   function g(){return f(7)}
   return g();
  })()`)).toEqual([true,7,true,true]);
  expect(await host.call('evaluate',`new Promise(resolve=>{
   function callback(){
    const caller=callback.caller;
    resolve([caller===null,typeof Bun,typeof process]);
   }
   setTimeout(callback,0);
  })`)).toEqual([true,'undefined','undefined']);
  expect(await host.call('evaluate',`(()=>{function callback(){return callback.caller}return [0].map(callback)[0]})()`)).toBeNull();
 }finally{host.close();}
},20000);

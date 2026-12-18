import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('public operations have mutable document-local Function prototypes and stable aliases',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://operations.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const operations=[parseInt,parseFloat,atob,btoa,fetch,setTimeout,requestIdleCallback,requestAnimationFrame,Object.keys,Object.prototype.toString,
    Number.isInteger,Number.prototype.toString,Function.prototype.bind,Array.prototype.map,Promise.prototype.then,JSON.parse,Math.max,crypto.subtle.digest,
    document.createElement,Object.getOwnPropertyDescriptor(Navigator.prototype,'userAgent').get];
   Function.prototype.probe=13;
   const shape=operations.map(fn=>[Object.getPrototypeOf(fn)===Function.prototype,Object.isExtensible(fn),Object.hasOwn(fn,'prototype'),fn.probe]);
   delete Function.prototype.probe;
   return [shape,Array.prototype.values===Array.prototype[Symbol.iterator],String.prototype.trimLeft===String.prototype.trimStart,
    [parseInt('23'),Number.isInteger(2),Number.prototype.toString.call(15,16),Math.max(1,3),Object.keys({a:1})[0]],
    Function.prototype.toString.call(fetch),Object.keys(fetch)];
  })()`)).toEqual([Array.from({length:20},()=>[true,true,false,13]),true,true,[23,true,'f',3,'a'],'function fetch() { [native code] }',[]]);
  expect(await host.call('evaluate',`(()=>{let n=1;eval('n=3');return n})()`)).toBe(3);
  expect(await host.call('evaluate',`(()=>{const d=Object.getOwnPropertyDescriptor(Object.prototype,'toString');return [typeof d.value,d.get===undefined,d.writable,d.enumerable,d.configurable]})()`))
   .toEqual(['function',true,true,false,true]);
  await host.call('evaluate','parseInt.marker=1;Number.prototype.toString.marker=2');
  await host.call('loadDocument',{url:'https://operations.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','[typeof parseInt.marker,typeof Number.prototype.toString.marker]')).toEqual(['undefined','undefined']);
 }finally{host.close();}
},20000);

test('localized Array operations retain native source without masking page functions',async()=>{
 const host=new RendererHost();
 try {
  await host.call('loadDocument',{url:'https://operations.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   function authored(){ return 42 }
   return [String([].filter),Function.prototype.toString.call([].map),String([][Symbol.iterator]),
    [].filter.constructor===Function,[].filter.constructor('return 418')(),String(authored).includes('return 42')];
  })()`)).toEqual(['function filter() { [native code] }','function map() { [native code] }',
   'function values() { [native code] }',true,418,true]);
 } finally {host.close();}
},20000);

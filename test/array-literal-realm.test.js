import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('array literals use the page prototype and its mutable methods across scripts and eval',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://arrays.test/',contentType:'text/html',source:`<script>
   const saved=Array.prototype.slice;
   Array.prototype.slice=function(){return 'changed'};
   const a=[1,,3],nested=[[4]],spread=[...a];
   window.result=[Object.getPrototypeOf(a)===Array.prototype,a.constructor===Array,
    Object.getPrototypeOf(Array.prototype)===Object.prototype,a.slice(),eval('[2].slice()'),
    new Function('return [3].slice()')(),nested[0].slice(),spread.slice(),[]?.slice(),1 in a,
    Object.getPrototypeOf(a.map(x=>x))===Array.prototype];
   Array.prototype.slice=saved;
   result.push(a.slice().length,1 in a.slice());
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([true,true,true,'changed','changed','changed','changed','changed','changed',false,true,3,false]);
  await host.call('loadDocument',{url:'https://arrays.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','[1,2].slice()')).toEqual([1,2]);
 }finally{host.close();}
},20000);

test('array literal adaptation preserves minified keywords and automatic semicolons',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://arrays.test/',contentType:'text/html',source:`<script>
   function make(){return[1,2]}
   function loop(){let count=0;for(const n of[1,2])count+=n;return count}
   let value=0;value++
   [1,2].map(x=>x)
   window.result=[make(),loop(),value];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([[1,2],3,1]);
 }finally{host.close();}
},20000);

test('copying array methods and Reflect.ownKeys allocate in the method document', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://arrays.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const a = [2, 1], A = Array;
      Object.defineProperty(a, 'constructor', {get(){throw Error('unexpected species lookup')}});
      try {
        window.Array = null;
        const results = [a.toReversed(), a.toSorted(), a.toSpliced(1, 1), a.with(1, 3),
          Reflect.ownKeys({x:1}), A.prototype.toReversed.call({length:1, 0:7})];
        return [results.every(v => Object.getPrototypeOf(v) === A.prototype),
          results.map(v => v.join()), A.prototype.with.length, Reflect.ownKeys.length];
      } finally { window.Array = A; }
    })()`)).toEqual([true, ['1,2','1,2','2','2,3','x','7'], 2, 1]);
  } finally { host.close(); }
}, 20000);

test('Array instanceof follows the prototype chain and distinguishes subclasses from array brands', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://arrays.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      class Derived extends Array {}
      const a = [], inherited = Object.create(Array.prototype);
      const result = [a instanceof Derived, new Derived() instanceof Array,
        inherited instanceof Array, Array.isArray(inherited), Object.hasOwn(Array, Symbol.hasInstance)];
      Object.setPrototypeOf(a, null);
      return [...result, a instanceof Array, Array.isArray(a)];
    })()`)).toEqual([false, true, true, false, false, false, true]);
  } finally { host.close(); }
}, 20000);

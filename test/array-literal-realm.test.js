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

import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Array construction preserves prototype lookup order, local errors and sparse lengths',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/array-constructor-error-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/array-constructor-error-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://array-constructor.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('Array constructor fixture did not finish');
 }finally{host.close();}
},15000);

test('Array.prototype is a fixed binding to a mutable document array',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://array-constructor.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const d=Object.getOwnPropertyDescriptor(Array,'prototype');
   Array.prototype.extension=42;
   return [d.writable,d.enumerable,d.configurable,Reflect.set(Array,'prototype',[]),new Array().extension];
  })()`)).toEqual([false,false,false,false,42]);
 }finally{host.close();}
},15000);

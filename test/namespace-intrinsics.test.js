import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Math, JSON and Reflect have document roots, native constant flags and configurable tags',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://namespaces.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      Object.prototype.marker=7;
      const roots=[Math,JSON,Reflect].map(value=>[Object.getPrototypeOf(value)===Object.prototype,value.marker,Object.isExtensible(value)]);
      delete Object.prototype.marker;
      const constants=['PI','E','LN2','SQRT2'].map(key=>{const d=Object.getOwnPropertyDescriptor(Math,key);return [d.writable,d.enumerable,d.configurable]});
      const tags=[Math,JSON,Reflect].map(value=>{const d=Object.getOwnPropertyDescriptor(value,Symbol.toStringTag);return [d.value,d.writable,d.enumerable,d.configurable]});
      const before=Math.PI;Math.PI=3;const preserved=Math.PI===before;
      let defineFailed=false;try{Object.defineProperty(Math,'PI',{value:3})}catch(e){defineFailed=e instanceof TypeError}
      let strictFailed=false;try{(function(){'use strict';Math.PI=3})()}catch(e){strictFailed=e instanceof TypeError}
      const max=Math.max;Math.max=()=>11;const wrapped=Math.max(1,2);Math.max=max;
      const descriptor=Object.getOwnPropertyDescriptor(JSON,Symbol.toStringTag);delete JSON[Symbol.toStringTag];
      const tagRemoved=Object.prototype.toString.call(JSON);Object.defineProperty(JSON,Symbol.toStringTag,descriptor);
      Math.ownMarker=1;JSON.ownMarker=2;Reflect.ownMarker=3;
      return [roots,constants,tags,preserved,defineFailed,strictFailed,wrapped,tagRemoved,[Math.ownMarker,JSON.ownMarker,Reflect.ownMarker]];
    })()`)).toEqual([
      Array.from({length:3},()=>[true,7,true]),Array.from({length:4},()=>[false,false,false]),
      ['Math','JSON','Reflect'].map(name=>[name,false,false,true]),true,true,true,11,'[object Object]',[1,2,3],
    ]);
    await host.call('loadDocument',{url:'https://namespaces.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','[typeof Math.ownMarker,typeof JSON.ownMarker,typeof Reflect.ownMarker]'))
      .toEqual(['undefined','undefined','undefined']);
  } finally {host.close();}
},20000);

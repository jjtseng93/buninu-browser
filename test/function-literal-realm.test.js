import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

for(const type of ['classic','module'])test(`minified ${type} prologues precede wrappers on their first expression`,async()=>{
 const host=new RendererHost();try{
  const sources=[
   'function run(o){o.record(local);function local(){return 42}};run(window);',
   'const bundle={100(o){o.record(local);function local(){return 42}}};bundle[100](window);',
   'function run(o){o.record(local)\nfunction local(){return 42}};run(window);',
   'function run(o){"use strict";o.record(local);function local(){return 42}};run(window);',
   'function run(o){[local].forEach(o.record);function local(){return 42}};run(window);',
   'function run(o){(()=>o.record(local))();function local(){return 42}};run(window);',
   'function run(o){({run(){o.record(local)}}).run();function local(){return 42}};run(window);',
   'window.record(local);function local(){return 42}',
   '"use strict";window.record(local);function local(){return 42}',
   '[local].forEach(window.record);function local(){return 42}',
  ];
  for(const source of sources){
   await host.call('loadDocument',{url:'https://functions.test/',contentType:'text/html',source:`<!doctype html>
    <script>window.results=[];window.record=fn=>results.push([fn(),Object.getPrototypeOf(fn)===Function.prototype,
     Object.getPrototypeOf(fn.prototype)===Object.prototype,fn.toString()]);</script>
    <script${type==='module'?' type="module"':''}>${source}</script>`});
   await host.call('whenLoaded');
   expect(await host.call('evaluate','results')).toEqual([[42,true,true,'function local(){return 42}']]);
  }
 }finally{host.close();}
},30000);

test('function and class literals initialize document prototypes before their first use',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://functions.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const hoisted=Object.getPrototypeOf(f.prototype)===Object.prototype;
   function f(){}
   const g=function(){};class C{static root=Object.getPrototypeOf(this.prototype)===Object.prototype;method(){return 1}}
   class D extends C{}class N extends null{}
   const roots=[hoisted,Object.getPrototypeOf(f)===Function.prototype,Object.getPrototypeOf(g.prototype)===Object.prototype,
    Object.getPrototypeOf(C.prototype)===Object.prototype,Object.getPrototypeOf(Function('').prototype)===Object.prototype,
    C.root,Object.getPrototypeOf(C.prototype.method)===Function.prototype,Object.getPrototypeOf(D)===C,
    Object.getPrototypeOf(D.prototype)===C.prototype,Object.getPrototypeOf(N.prototype)===null];
   Object.prototype.rootMarker=7;Function.prototype.functionMarker=8;
   const inherited=[f.rootMarker,f.functionMarker,new f().rootMarker,C.rootMarker,C.functionMarker,new C().rootMarker,(()=>{}).functionMarker];
   delete Object.prototype.rootMarker;delete Function.prototype.functionMarker;
   const kinds=[function(){},async function(){},function*(){},async function*(){}].map(fn=>[Object.getPrototypeOf(fn)===fn.constructor.prototype,fn instanceof Function]);
   return [roots,inherited,kinds];
  })()`)).toEqual([Array(10).fill(true),[7,8,7,7,8,7,8],Array.from({length:4},()=>[true,true])]);
 }finally{host.close();}
},20000);

test('function adaptation keeps inferred names, hoisting, source and author-defined prototypes',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://functions.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const a=()=>{},b=function(){},c=class{},key='computed',symbol=Symbol('method');
   const o={[key]:function(){},[symbol]:()=>{},...{extra:1},method(){},get value(){return 1},set value(v){}};
   const foreign=Object.setPrototypeOf(function(){},null);
   const overwritten={method(){},...{method:foreign}};
   function local(){'use strict';return Object.getPrototypeOf(inner)===Function.prototype;function inner(){}}
   const text=function original(){return{value:()=>1}}.toString();
   return [[a.name,b.name,c.name,o.method.name,Object.getOwnPropertyDescriptor(o,'value').get.name,o[key].name,o[symbol].name],
    Object.getPrototypeOf(o.method)===Function.prototype,Object.getPrototypeOf(Object.getOwnPropertyDescriptor(o,'value').get)===Function.prototype,
    Object.getPrototypeOf(Object.getOwnPropertyDescriptor(o,'value').set)===Function.prototype,overwritten.method===foreign,Object.getPrototypeOf(foreign)===null,local(),text];
  })()`)).toEqual([['a','b','c','method','get value','computed','[method]'],true,true,true,true,true,true,'function original(){return{value:()=>1}}']);
 }finally{host.close();}
},20000);

test('literal name decoding and class accessor adoption preserve page identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://functions.test/',source:`<!doctype html><script>
      const plain=()=>0, 測試=()=>1, obj={'a%20b':()=>2};
      class Example {
        static get x(){return 1}
        set y(value){}
        method(){}
      }
      window.result=[plain.name,測試.name,obj['a%20b'].name,
        Object.getOwnPropertyDescriptor(Example,'x').get instanceof Function,
        Object.getOwnPropertyDescriptor(Example.prototype,'y').set instanceof Function,
        Example.prototype.method instanceof Function];
    </script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','result')).toEqual(['plain','測試','a%20b',true,true,true]);
  } finally {host.close();}
});

import {test,expect} from 'bun:test';
import {idbVersionChangeEventInterface} from '../lib/indexeddb/version-change-event.js';

test('version change events have nullable newVersion, unsigned conversions and normal Event inheritance',()=>{
 const V=idbVersionChangeEventInterface(Event),event=new V('versionchange');
 expect(event instanceof Event).toBe(true);expect(event.oldVersion).toBe(0);expect(event.newVersion).toBeNull();
 expect(event.bubbles).toBe(false);expect(event.cancelable).toBe(false);
 const converted=new V('upgrade',{oldVersion:5.9,newVersion:'8',bubbles:true,cancelable:true});
 expect([converted.oldVersion,converted.newVersion,converted.bubbles,converted.cancelable]).toEqual([5,8,true,true]);
 expect(new V('x',{oldVersion:-1}).oldVersion).toBe(Number((1n<<64n)-1n));
 expect(new V('x',{oldVersion:Infinity,newVersion:NaN}).newVersion).toBe(0);
 class Child extends V{};expect(new Child('x') instanceof Child).toBe(true);
 expect(()=>new V()).toThrow(TypeError);expect(()=>V('x')).toThrow(TypeError);
 expect(()=>new V(Symbol())).toThrow(TypeError);expect(()=>new V('x',1)).toThrow(TypeError);
 expect(()=>new V('x',{newVersion:1n})).toThrow(TypeError);
 expect(()=>Object.getOwnPropertyDescriptor(V.prototype,'oldVersion').get.call({})).toThrow(TypeError);
});
test('version event dictionary reads inherited members in order and preserves author exceptions',()=>{
 const V=idbVersionChangeEventInterface(Event),order=[],proto={};
 for(const name of ['bubbles','cancelable','composed','newVersion','oldVersion'])Object.defineProperty(proto,name,{get(){order.push(name);return undefined;}});
 new V('x',Object.create(proto));expect(order).toEqual(['bubbles','cancelable','composed','newVersion','oldVersion']);
 const failure={message:'author conversion'};
 expect(()=>new V('x',{oldVersion:{valueOf(){throw failure;}}})).toThrow(failure);
});

test('version conversion errors use defining realm without replacing author-thrown values',()=>{
 class PageTypeError extends TypeError{};
 const V=idbVersionChangeEventInterface(Event,()=>({TypeError:PageTypeError}));
 for(const value of [1n,Symbol(),Object(1n),{[Symbol.toPrimitive](){return 1n;}},{valueOf(){return {};},toString(){return {};}}])
  expect(()=>new V('x',{oldVersion:value})).toThrow(PageTypeError);
 const author=new TypeError('author');
 expect(()=>new V('x',{oldVersion:{valueOf(){throw author;}}})).toThrow(author);
});

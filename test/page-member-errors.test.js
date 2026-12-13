import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('rewritten member operations throw the page intrinsic TypeError with native evaluation order',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://errors.test/',source:'<p>member error realms</p>'});
  const result=await host.call('evaluate',`(()=>{
   const IntrinsicTypeError=TypeError,errors=[],events=[];
   const capture=operation=>{try{operation();errors.push(false)}catch(error){errors.push(error.constructor===IntrinsicTypeError && Object.getPrototypeOf(error)===IntrinsicTypeError.prototype)}};
   capture(()=>"text".missing());
   capture(()=>({method:3}).method(events.push('argument')));
   capture(()=>({get method(){events.push('get');return null}}).method(...{*[Symbol.iterator](){events.push('spread');yield 1}}));
   capture(()=>null[({[Symbol.toPrimitive](){events.push('unexpected null key coercion');return 'x'}})]);
   capture(()=>undefined[events.push('key expression')]);
   capture(()=>null.method(events.push('unexpected argument')));
   const sentinel=new RangeError('author error');
   let sameGetter=false,sameArgument=false,sameProxy=false,sameSpread=false;
   try{({get method(){throw sentinel}}).method()}catch(error){sameGetter=error===sentinel}
   try{({method:1}).method((()=>{throw sentinel})())}catch(error){sameArgument=error===sentinel}
   try{new Proxy({},{get(){throw sentinel}}).method()}catch(error){sameProxy=error===sentinel}
   try{({method:0}).method(...{[Symbol.iterator](){throw sentinel}})}catch(error){sameSpread=error===sentinel}
   const oldTypeError=TypeError;
   try{globalThis.TypeError=function(){throw sentinel};capture(()=>({method:false}).method());capture(()=>undefined.member)}finally{globalThis.TypeError=oldTypeError}
   return {errors,events,preserved:[sameGetter,sameArgument,sameProxy,sameSpread]};
  })()`);
  expect(result.errors).toEqual(Array(8).fill(true));
  expect(result.events).toEqual(['argument','get','spread','key expression']);
  expect(result.preserved).toEqual([true,true,true,true]);
 }finally{await host.close();}
},30000);

test('optional member calls retain short circuiting, receivers and required-call arguments',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://errors.test/',source:'<p>optional members</p>'});
  const result=await host.call('evaluate',`(()=>{
   const events=[],object={method(){return this===object;}};
   const values=[
    object.missing?.(events.push('unexpected missing argument')),
    object?.missing?.(events.push('unexpected optional argument')),
    null?.missing(events.push('unexpected null argument')),
    undefined?.[events.push('unexpected key')](events.push('unexpected undefined argument')),
    (object.missing)?.(events.push('unexpected grouped argument')),
    null?.missing.next(events.push('unexpected chained argument')),
    object.method?.(),
    object?.method()
   ];
   let requiredError;
   try{object?.missing(events.push('required argument'));}catch(error){requiredError=error.name;}
   let outerError;
   try{(null?.missing).next;}catch(error){outerError=error.constructor===TypeError;}
   return {values:values.map(value=>value===undefined?'undefined':value),events,requiredError,outerError};
  })()`);
  expect(result).toEqual({values:[...Array(6).fill('undefined'),true,true],events:['required argument'],requiredError:'TypeError',outerError:true});
 }finally{await host.close();}
},30000);

test('a successful undefined read survives revocation inside a proxy get trap', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument',{url:'https://errors.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const results = [];
      for (const target of [[], {}, function(){}]) {
        for (const key of ['x', {toString(){return 'x'}}]) {
          const {proxy, revoke} = Proxy.revocable(target, {get(){revoke();return undefined}});
          results.push(proxy[key] === undefined);
        }
      }
      return results;
    })()`);
    expect(result).toEqual(Array(6).fill(true));
  } finally { host.close(); }
});

test('member calls forward exact arity and receiver without reading callable properties',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://errors.test/',source:'<p>calls</p>'});
  const result=await host.call('evaluate',`(()=>{
   const method=new Proxy(function(){return [this.id,arguments.length,...arguments]},{
     get(){throw Error('unexpected function lookup')}
   });
   const a={id:'a',method},b={id:'b',method};
   String.prototype.inspectArgs=new Proxy(function(){'use strict';return [typeof this,this,arguments.length,...arguments]},{
     get(){throw Error('unexpected primitive method lookup')}
   });
   return [a.method(),b.method(1),a.method(2,3),b.method(4,5,6),
     a.method(...[7,8,9,10]),b.method(11,12,13,14,15),
     'x'.inspectArgs(),'y'.inspectArgs(1,2),'z'.inspectArgs(...[3,4,5,6])];
  })()`);
  expect(result).toEqual([['a',0],['b',1,1],['a',2,2,3],['b',3,4,5,6],
    ['a',4,7,8,9,10],['b',5,11,12,13,14,15],
    ['string','x',0],['string','y',2,1,2],['string','z',4,3,4,5,6]]);
 }finally{await host.close();}
});

test('an undefined array proxy read skips local fallback and preserves author getter errors',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://errors.test/',source:'<p>array fallback</p>'});
  const result=await host.call('evaluate',`(()=>{
   const events=[],sentinel={};
   Object.defineProperty(Array.prototype,'missing',{get(){throw sentinel}});
   const proxy=new Proxy([],{
     get(){events.push('get');return undefined},
     getOwnPropertyDescriptor(){events.push('descriptor');return undefined}
   });
   const absent=proxy.missing;
   let caught=false;
   try{[].missing}catch(error){caught=error===sentinel}
   return [absent===undefined,events,caught];
  })()`);
  expect(result).toEqual([true,['get'],true]);
 }finally{await host.close();}
});

test('missing array and function properties never consult replacement global constructors', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://errors.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const a = [], f = () => {}, A = Array, F = Function;
      let reads = 0;
      const fake = {get prototype() { reads++; return {absent:123}; }};
      const key = {toString() { return 'absent'; }};
      try {
        window.Array = window.Function = fake;
        return [a.absent, f.absent, a[key], f[key]].every(x => x === undefined) && reads === 0;
      } finally {
        window.Array = A;
        window.Function = F;
      }
    })()`)).toBe(true);
  } finally { host.close(); }
}, 20000);

test('method forwarding captures each receiver before nested arguments and spread', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://errors.test/', source:'<p>methods</p>'});
    const result = await host.call('evaluate', `(() => {
      function collect(...args) { return [this.id, ...args]; }
      Object.defineProperty(collect, 'call', {get(){throw Error('unexpected call lookup')}});
      const outer = {id:1, collect}, inner = {id:2, collect};
      return outer.collect(inner.collect(), (outer.collect = null), ...[3,4,5]);
    })()`);
    expect(result).toEqual([1,[2],null,3,4,5]);
  } finally { await host.close(); }
});

test('primitive string reads distinguish own indices from document prototype keys', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://errors.test/', source:'<p>indices</p>'});
    const result = await host.call('evaluate', `(() => {
      const text = 'abcdefghijk', symbol = Symbol(), events = [];
      for (const key of ['01','11','-0',symbol]) {
        Object.defineProperty(String.prototype, key, {get() {
          'use strict';
          return this === text;
        }});
      }
      const key = {[Symbol.toPrimitive](hint) { events.push(hint); return '10'; }};
      try { text[0](events.push('argument')); } catch (e) { events.push(e instanceof TypeError); }
      return [text.length,text[-0],text['1'],text[key],text['01'],text[11],text['-0'],text[symbol],events];
    })()`);
    expect(result).toEqual([11,'a','b','k',true,true,true,true,['argument',true,'string']]);
  } finally { await host.close(); }
});

test('an undefined inherited getter runs once and detached prototypes stay detached', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://errors.test/', source:'<!doctype html>'});
    const result = await host.call('evaluate', `(() => {
      const events = [];
      for (const [proto, obj] of [[Array.prototype, []], [Function.prototype, () => 0]]) {
        Object.defineProperty(proto, 'probe', {configurable:true, get() {
          events.push(this === obj ? 'get' : 'wrong receiver');
          return undefined;
        }});
        const key = {toString() { events.push('key'); return 'probe'; }};
        obj.probe;
        obj[key];
        Object.setPrototypeOf(obj, Object.create(proto));
        obj.probe;
        Object.setPrototypeOf(obj, null);
        obj.probe;
        delete proto.probe;
      }
      return events;
    })()`);
    expect(result).toEqual(['get','key','get','get','get','key','get','get']);
  } finally { host.close(); }
});

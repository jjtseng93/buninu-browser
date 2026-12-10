import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('page Error constructors and subclasses have the same realm hierarchy and native brands',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://errors.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const names=['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','AggregateError','SuppressedError'];
   return names.map(name=>{
    const C=globalThis[name],args=name==='AggregateError'?[[],name]:name==='SuppressedError'?[1,2,name]:[name];
    const value=new C(...args);class Derived extends C{}const derived=new Derived(...args);
    return [Object.getPrototypeOf(C)===(name==='Error'?Function.prototype:Error),
     Object.getPrototypeOf(C.prototype)===(name==='Error'?Object.prototype:Error.prototype),
     value instanceof C,value instanceof Error,derived instanceof Derived,derived instanceof C,derived instanceof Error,
     Error.isError(value),Error.isError(derived),value.constructor===C,Object.hasOwn(C,'isError'),
     Object.getOwnPropertyDescriptor(C,'prototype').writable,C.length];
   });
  })()`)).toEqual(['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','AggregateError','SuppressedError'].map(name=>
   [true,true,true,true,true,true,true,true,true,true,name==='Error',false,name==='AggregateError'?2:name==='SuppressedError'?3:1]));
  expect(await host.call('evaluate',`(()=>{
   const native=[];for(const action of [()=>JSON.parse('{'),()=>new Array(-1),()=>Number.prototype.toString.call(null)]){
    try{action()}catch(e){native.push(e instanceof Error,Error.isError(e));}
   }
   Error.prototype.marker=17;
   const aggregate=new AggregateError([1,2],'aggregate',{cause:3});
   const type=new TypeError('type',{cause:4});
   return [native,[aggregate.errors[0],aggregate.errors[1]],aggregate.cause,type.cause,type.marker,aggregate.marker,TypeError.isError===Error.isError,new TypeError() instanceof RangeError];
  })()`)).toEqual([Array(6).fill(true),[1,2],3,4,17,17,true,false]);
  await host.call('loadDocument',{url:'https://errors.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','typeof new TypeError().marker')).toBe('undefined');
 }finally{host.close();}
},20000);

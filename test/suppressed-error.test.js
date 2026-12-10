import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('SuppressedError retains native branding, payload identity and the page Error hierarchy',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://errors.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const error={},suppressed={},message={toString(){return 'both failed';}};
   const value=SuppressedError(error,suppressed,message,{cause:'ignored'});
   const blank=new SuppressedError();
   class Derived extends SuppressedError{}
   const derived=new Derived(error,suppressed,'derived');
   let symbol;try{new SuppressedError(1,2,Symbol());}catch(e){symbol=e instanceof TypeError;}
   const descriptor=Object.getOwnPropertyDescriptor(value,'error');
   return [SuppressedError.length,value instanceof SuppressedError,value instanceof Error,
    Object.getPrototypeOf(SuppressedError)===Error,Object.getPrototypeOf(SuppressedError.prototype)===Error.prototype,
    Error.isError(value),value.error===error,value.suppressed===suppressed,value.message,value.name,
    value.toString(),Object.hasOwn(value,'cause'),Object.keys(value).length,
    descriptor.writable,descriptor.enumerable,descriptor.configurable,
    Object.hasOwn(blank,'message'),blank.error===undefined,blank.suppressed===undefined,
    derived instanceof Derived,derived instanceof SuppressedError,symbol,
    Object.prototype.toString.call(value),Object.getOwnPropertyDescriptor(SuppressedError,'prototype').writable,
    Object.hasOwn(SuppressedError.prototype,Symbol.toStringTag)];
  })()`)).toEqual([3,true,true,true,true,true,true,true,'both failed','SuppressedError',
    'SuppressedError: both failed',false,0,true,false,true,false,true,true,true,true,true,'[object Error]',false,false]);
  await host.call('evaluate',"SuppressedError.prototype.marker=1");
  await host.call('loadDocument',{url:'https://errors.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','typeof SuppressedError.prototype.marker')).toBe('undefined');
 }finally{host.close();}
},20000);

test('workers have their own SuppressedError interface',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://errors.test/',contentType:'text/html',source:'<!doctype html>'});
  await host.call('evaluate','SuppressedError.prototype.marker=1');
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
   const worker=new Worker(URL.createObjectURL(new Blob(["const e=new SuppressedError(1,2,'test');postMessage([e instanceof Error,e instanceof SuppressedError,e.error,e.suppressed,typeof e.marker]);"])));
   worker.onerror=reject;worker.onmessage=e=>{resolve(e.data);worker.terminate();};
  })`)).toEqual([true,true,1,2,'undefined']);
 }finally{host.close();}
},20000);

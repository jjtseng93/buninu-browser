import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {promiseAnyCases} from './fixtures/promise-any-cases.js';
import expected from './fixtures/promise-any-results.json' with {type:'json'};

test('Promise.any exposes document intrinsics while preserving constructor, iterator and job order',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promise-any.test/',source:'<!doctype html>'});
    const actual=await host.call('evaluate',`(${promiseAnyCases})()`);
    const {retained,emptyRejectThrows,synchronousRejectThrows,...chromium}=expected;
    const {retained:callbackResult,emptyRejectThrows:empty,synchronousRejectThrows:sync,...result}=actual;
    expect(result).toEqual(chromium);
    // ECMA-262 PerformPromiseAny returns the capability reject's result from
    // an element callback. Chromium and Bun currently discard that value.
    expect(callbackResult).toEqual([true,true,['one'],true]);
    // The current PerformPromiseAny algorithm calls reject at exhaustion. A
    // throw then reaches the outer rejection path (as in native Bun); Chromium
    // still uses the earlier ThrowCompletion(aggregateError) algorithm.
    // https://tc39.es/ecma262/multipage/control-abstraction-objects.html#sec-performpromiseany
    expect(empty).toEqual(['AggregateError','marker',true]);
    expect(sync).toEqual(['AggregateError','marker',true]);
  } finally {host.close();}
},20000);

test('Promise.any rejection events belong to its original output promise and error',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://promise-any.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const events=[],reason={};let result,error;
      addEventListener('unhandledrejection',event=>{
        event.preventDefault();error=event.reason;
        events.push([event.type,event.promise===result,Object.getPrototypeOf(error)===AggregateError.prototype,
          Object.getPrototypeOf(error.errors)===Array.prototype,error.errors[0]===reason]);
        setTimeout(()=>result.catch(()=>{}),0);
      });
      addEventListener('rejectionhandled',event=>{
        events.push([event.type,event.promise===result,event.reason===error]);resolve(events);
      });
      result=Promise.any([Promise.reject(reason)]);
    })`)).toEqual([['unhandledrejection',true,true,true,true],['rejectionhandled',true,true]]);
  } finally {host.close();}
},20000);

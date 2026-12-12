import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {aggregateCases} from './fixtures/promise-aggregate-cases.js';
import expected from './fixtures/promise-aggregate-results.json' with {type:'json'};

test('Promise aggregation matches Chromium constructor, iterator, error and job observations',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://aggregates.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${aggregateCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('borrowed aggregation exposes results in the operation realm while preserving input identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://aggregates.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
      frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
      const other=frame.contentWindow,input=[];
      const all=other.Promise.all.call(Promise,[input]);
      const result=await all;
      const settled=await other.Promise.allSettled.call(Promise,[input]);
      return [Object.getPrototypeOf(all)===Promise.prototype,
        Object.getPrototypeOf(result)===other.Array.prototype,result[0]===input,
        Object.getPrototypeOf(input)===Array.prototype,Object.getPrototypeOf(settled)===other.Array.prototype,
        Object.getPrototypeOf(settled[0])===other.Object.prototype,settled[0].value===input];
    })()`)).toEqual(Array(7).fill(true));
  } finally {host.close();}
},20000);

test('aggregation rejection events retain the original output promise without an extra reaction',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://aggregates.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const events=[],reason={};let result;
      addEventListener('unhandledrejection',event=>{
        event.preventDefault();events.push([event.type,event.promise===result,event.reason===reason]);
        setTimeout(()=>result.catch(()=>{}),0);
      });
      addEventListener('rejectionhandled',event=>{
        events.push([event.type,event.promise===result,event.reason===reason]);resolve(events);
      });
      result=Promise.all([Promise.reject(reason)]);
    })`)).toEqual([['unhandledrejection',true,true],['rejectionhandled',true,true]]);
  } finally {host.close();}
},20000);

test('intrinsic aggregation snapshots resolve once per call and keeps reentrant results separate', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://aggregates.test/',source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async () => {
      const original = Object.getOwnPropertyDescriptor(Promise, 'resolve');
      let reads = 0, nested;
      const log = [];
      try {
        Object.defineProperty(Promise, 'resolve', {configurable:true, get() {
          const id = ++reads;
          log.push(this === Promise);
          return function(value) {
            log.push([id, this === Promise, arguments.length, value]);
            if (value === 1) nested = Promise.allSettled([3]);
            return original.value.call(this, value);
          };
        }});
        const values = await Promise.all([1,2]);
        return [values, (await nested)[0].value, log];
      } finally { Object.defineProperty(Promise, 'resolve', original); }
    })()`);
    expect(result).toEqual([[1,2],3,[true,[1,true,1,1],true,[2,true,1,3],[1,true,1,2]]]);
  } finally { host.close(); }
});

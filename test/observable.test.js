import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function inDocument(source) {
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://observable.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    return await host.call('evaluate',`(async()=>{${source}})()`);
  }finally{host.close();}
}

test('Observable multicasts to a snapshot and cancels only its last producer',async()=>{
  expect(await inDocument(`
    const trace=[],a=new AbortController(),b=new AbortController();
    let subscriber;
    const stream=new Observable(s=>{
      subscriber=s;
      trace.push('start',s instanceof Subscriber,s.signal instanceof AbortSignal);
      s.signal.onabort=()=>trace.push('abort',s.signal.reason);
      s.addTeardown(()=>trace.push('oldest'));
      s.addTeardown(()=>trace.push('newest'));
    });
    stream.subscribe(v=>{
      trace.push('a'+v);
      stream.subscribe(v=>trace.push('b'+v),{signal:b.signal});
    },{signal:a.signal});
    subscriber.next(1);
    a.abort('first');
    subscriber.next(2);
    b.abort('last');
    subscriber.next(3);
    subscriber.addTeardown(()=>trace.push('closed'));
    return trace;
  `)).toEqual(['start',true,true,'a1','b2','abort','last','newest','oldest','closed']);
},30000);

test('EventTarget.when respects cancellation, capture, detached frames and source locations',async()=>{
  expect(await inDocument(`
    const trace=[],controller=new AbortController();
    document.when('note',{capture:true}).subscribe(e=>trace.push(e.eventPhase),{signal:controller.signal});
    document.body.dispatchEvent(new Event('note'));
    controller.abort();
    document.body.dispatchEvent(new Event('note'));
    const child=document.createElement('iframe');
    const loaded=new Promise(resolve=>child.onload=resolve);
    document.body.append(child);
    await loaded;
    const win=child.contentWindow;
    win.eval('globalThis.sink = []; globalThis.oldTarget = new EventTarget(); oldTarget.addEventListener("ping",()=>sink.push(1)); oldTarget.when("ping").subscribe(()=>sink.push(2))');
    const old=win.oldTarget,sink=win.sink,ev=new win.Event('ping');
    child.remove();
    old.dispatchEvent(ev);
    trace.push(sink.length);
    const error=new Error('failure');
    Object.defineProperty(error,'stack',{get(){trace.push('unexpected read')}});
    addEventListener('error',e=>{
      trace.push(e.error===error,e.lineno>0,e.colno>0);
      e.preventDefault();
    },{once:true});
    new Observable(s=>s.error(error)).subscribe();
    return trace;
  `)).toEqual([1,0,true,true,true]);
},30000);

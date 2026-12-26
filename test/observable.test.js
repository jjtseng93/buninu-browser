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

for(const isolated of [false,true])test(`Worker rejection events stay local (isolated=${isolated})`,async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://observable.test/',source:'<!doctype html>',
      isolation:isolated?{isolated:true,embedder:'require-corp'}:undefined});
    const script=`
      const late=Promise.reject('worker reason');
      onunhandledrejection=e=>{
        e.preventDefault();
        postMessage([e.type,e.promise===late,e.reason,e.isTrusted,e instanceof PromiseRejectionEvent]);
        setTimeout(()=>late.catch(()=>{}),0);
      };
      onrejectionhandled=e=>postMessage([e.type,e.promise===late,e.reason,e.isTrusted]);
    `;
    const result=await host.call('evaluate',`(async()=>{
      const seen=[];
      addEventListener('unhandledrejection',e=>{e.preventDefault();seen.push('window');});
      const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}],{type:'text/javascript'}));
      const worker=new Worker(url);
      URL.revokeObjectURL(url);
      await new Promise(resolve=>{
        const timeout=setTimeout(()=>{seen.push('timeout');resolve()},5000);
        worker.onmessage=e=>{
          seen.push(e.data);
          if(e.data[0]==='rejectionhandled'){clearTimeout(timeout);resolve()}
        };
        worker.onerror=e=>seen.push(e.message);
      });
      worker.terminate();
      return seen;
    })()`);
    expect(result).toEqual([
      ['unhandledrejection',true,'worker reason',true,true],
      ['rejectionhandled',true,'worker reason',true]
    ]);
  }finally{host.close();}
},30000);

test('Observable iterators close synchronously and abort failures stay catchable',async()=>{
  expect(await inDocument(`
    const trace=[],c=new AbortController(),err=new Error('close failed');
    const it={ [Symbol.iterator](){return {next:()=>({value:1}),return(){throw err}}}};
    Observable.from(it).subscribe(v=>{
      trace.push(v);
      try{c.abort('stop')}catch(e){trace.push(e===err)}
    },{signal:c.signal});
    trace.push(c.signal.aborted);
    return trace.concat(await Observable.from([2,3,4]).map(v=>v*2).drop(1).take(1).toArray());
  `)).toEqual([1,true,true,6]);
},30000);

test('Observable operators serialize flatMap, switch upstream and await the final inner source',async()=>{
  expect(await inDocument(`
    const trace=[];
    let outer,inner;
    const stream=new Observable(s=>{outer=s});
    const done=stream.switchMap(id=>new Observable(s=>{
      inner=s;
      s.addTeardown(()=>trace.push('end'+id));
    })).inspect(item=>trace.push('value'+item)).finally(()=>trace.push('closed')).toArray();
    outer.next(1);
    const stale=inner;
    outer.next(2);
    outer.complete();
    stale.next(10);
    inner.next(20);
    inner.complete();
    const list=await done;
    const flat=await Observable.from([1,2]).flatMap(n=>Promise.resolve(n*2)).reduce((a,b)=>a+b);
    return [trace,list,flat];
  `)).toEqual([['end1','value20','end2','closed'],[20],6]);
},30000);

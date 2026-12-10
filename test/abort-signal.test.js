import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {abortSignalCases} from './fixtures/abort-signal-cases.js';
import expected from './fixtures/abort-signal-results.json' with {type:'json'};

const load=host=>host.call('loadDocument',{url:'https://abort.test/',source:'<!doctype html>'});
test('AbortController and AbortSignal match Chromium events, native slots, realms and conversion',async()=>{
  const host=new RendererHost();
  try {await load(host);expect(await host.call('evaluate',`(${abortSignalCases})()`)).toEqual(expected);}
  finally {host.close();}
},20000);

test('abort algorithms ignore synthetic events, stopped propagation and overridden public accessors',async()=>{
  const host=new RendererHost();
  try {
    await load(host);
    expect(await host.call('evaluate',`(async()=>{
      const controller=new AbortController(),signal=controller.signal,target=new EventTarget(),reason={};
      let count=0,conversions=0;signal.addEventListener('abort',event=>event.stopImmediatePropagation());
      Object.defineProperties(signal,{aborted:{get(){throw 'public aborted';}},reason:{get(){throw 'public reason';}},
        addEventListener:{value(){throw 'public add';}},removeEventListener:{value(){throw 'public remove';}}});
      target.addEventListener({toString(){conversions++;if(conversions>1)throw 'converted twice';return 'x';}},()=>count++,{signal});
      EventTarget.prototype.dispatchEvent.call(signal,new Event('abort'));
      target.dispatchEvent(new Event('x'));
      controller.abort(reason);target.dispatchEvent(new Event('x'));
      const rejected=await fetch('data:text/plain,blocked',{signal}).then(()=>false,e=>e===reason);
      return [count,rejected,conversions];
    })()`)).toEqual([1,true,1]);
  } finally {host.close();}
},20000);

test('fetch cancellation keeps a null reason and reaches the transport despite stopped propagation',async()=>{
  let started,transportCanceled=false;
  const requestStarted=new Promise(resolve=>started=resolve);
  const host=new RendererHost({fetch:async(_url,init)=>{
    started();return new Promise((resolve,reject)=>{
      init.signal.addEventListener('abort',()=>{transportCanceled=true;reject(init.signal.reason);},{once:true});
    });
  }});
  try {
    await load(host);
    await host.call('evaluate',`globalThis.controller=new AbortController();
      controller.signal.addEventListener('abort',event=>event.stopImmediatePropagation());
      globalThis.result=fetch('/pending',{signal:controller.signal}).then(()=>false,e=>e===null);'started'`);
    await requestStarted;
    await host.call('evaluate',`controller.abort(null);'aborted'`);
    expect(await host.call('evaluate','result')).toBe(true);
    for(let i=0;i<50&&!transportCanceled;i++)await Bun.sleep(10);
    expect(transportCanceled).toBe(true);
  } finally {host.close();}
},20000);

test('classic and module workers expose their own signals and page EventTarget semantics',async()=>{
  const host=new RendererHost();
  try {
    await load(host);
    expect(await host.call('evaluate',`(async()=>{
      const results=[];
      for(const type of ['classic','module']){
        const source=\`const c=new AbortController(),seen=[];
          c.signal.onabort=e=>seen.push([e instanceof Event,e.target===c.signal,e.isTrusted]);
          c.signal.dispatchEvent(new Event('abort'));c.abort('reason');
          const r=new Request(location.href,{signal:c.signal});
          postMessage([c.signal instanceof EventTarget,Object.getPrototypeOf(AbortSignal)===EventTarget,
            c.signal.reason,r.signal!==c.signal,r.signal instanceof AbortSignal,seen]);\`;
        const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        const worker=new Worker(url,{type});
        results.push(await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);}));
        worker.terminate();URL.revokeObjectURL(url);
      }
      return results;
    })()`)).toEqual(Array.from({length:2},()=>[true,true,'reason',true,true,[[true,true,false],[true,true,true]]]));
  } finally {host.close();}
},20000);

test('native stream cancellation accepts the exposed signal and observes the original reason',async()=>{
  const host=new RendererHost();
  try {
    await load(host);
    expect(await host.call('evaluate',`(async()=>{
      const controller=new AbortController(),reason={};let canceled,aborted;
      const source=new ReadableStream({cancel(value){canceled=value;}});
      const sink=new WritableStream({abort(value){aborted=value;}});
      const pipe=source.pipeTo(sink,{signal:controller.signal}).then(()=>false,e=>e===reason);
      controller.abort(reason);
      return [await pipe,canceled===reason,aborted===reason];
    })()`)).toEqual([true,true,true]);
  } finally {host.close();}
},20000);

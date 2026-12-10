import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {workerEventCases} from './fixtures/worker-event-cases.js';
import expected from './fixtures/worker-event-results.json' with {type:'json'};

test('Dedicated Worker and WorkerGlobalScope events match Chromium for classic and module workers',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://worker-events.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${workerEventCases})()`)).toEqual(expected);
  }finally{host.close();}
},20000);

test('Worker event operations use native state after author overrides and remain available after terminate',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://worker-events.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const source=\`const dispatch=EventTarget.prototype.dispatchEvent;self.dispatchEvent=()=>{throw 'public dispatch';};
        addEventListener('message',e=>postMessage([e.isTrusted,e.target===self,e.composedPath()[0]===self]));\`;
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      class Child extends Worker{}
      const worker=new Child(url);worker.dispatchEvent=()=>{throw 'public dispatch';};
      try{
        const received=new Promise((resolve,reject)=>{worker.onmessage=e=>resolve([e.isTrusted,e.target===worker,e.data]);worker.onerror=e=>reject(e.message);});
        worker.postMessage('ping');const value=await received;worker.terminate();
        let calls=0;EventTarget.prototype.addEventListener.call(worker,'after',()=>calls++);
        const dispatched=EventTarget.prototype.dispatchEvent.call(worker,new Event('after'));
        return [worker instanceof Child,worker instanceof Worker,worker instanceof EventTarget,value,dispatched,calls];
      }finally{worker.terminate();URL.revokeObjectURL(url);}
    })()`)).toEqual([true,true,true,[true,true,[true,true,true]],true,1]);
  }finally{host.close();}
},20000);

test('unhandled worker errors are logged only after both environments can cancel them',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://worker-events.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const errors=[];
      for(const cancel of [true,false]){
        const url=URL.createObjectURL(new Blob(['setTimeout(()=>{throw new Error("forwarded-worker-error");},0);'],{type:'text/javascript'}));
        const worker=new Worker(url);
        try{await new Promise(resolve=>{worker.addEventListener('error',e=>{errors.push(e.message.includes('forwarded-worker-error'));if(cancel)e.preventDefault();setTimeout(resolve,0);});});}
        finally{worker.terminate();URL.revokeObjectURL(url);}
      }
      return errors;
    })()`)).toEqual([true,true]);
    const entries=await host.call('consoleMessages');
    expect(entries.filter(entry=>entry.text.includes('forwarded-worker-error'))).toHaveLength(1);
  }finally{host.close();}
},20000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {workerBroadcastCase} from './fixtures/worker-broadcast-cases.js';
import expected from './fixtures/worker-broadcast-results.json';

test('BroadcastChannel interfaces, received realms and native task checkpoints match Chromium in Window and workers',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://worker-broadcast.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const out={};for(const type of ['window','classic','module'])out[type]=await (${workerBroadcastCase})(type);return out;
  })()`)).toEqual(expected);
 }finally{host.close();}
},20000);

test('Worker channels stop receiving after channel.close, self.close and terminate',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://worker-broadcast.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const results=[];
   for(const action of ['channel','self','terminate']){
    const name='lifetime-'+Math.random(),channel=new BroadcastChannel(name);
    function workerCode(name,action){
     const channel=new BroadcastChannel(name);
     channel.onmessage=e=>channel.postMessage('reply');
     onmessage=e=>{if(action==='channel')channel.close();postMessage('stopped');if(action==='self')close()};
     postMessage('ready');
    }
    const url=URL.createObjectURL(new Blob(['('+workerCode+')('+JSON.stringify(name)+','+JSON.stringify(action)+')'],{type:'text/javascript'})),worker=new Worker(url);
    try{
     await new Promise(resolve=>worker.onmessage=resolve);
     const first=new Promise(resolve=>channel.onmessage=e=>resolve(e.data));channel.postMessage('ping');
     const reply=await first;
     const stopped=new Promise(resolve=>worker.onmessage=e=>resolve(e.data));worker.postMessage('stop');
     const ack=await stopped;if(action==='terminate')worker.terminate();
     let late=0;channel.onmessage=()=>late++;channel.postMessage('late');await new Promise(resolve=>setTimeout(resolve,50));
     results.push([reply,ack,late]);
    }finally{worker.terminate();URL.revokeObjectURL(url);channel.close()}
   }
   return results;
  })()`)).toEqual(Array.from({length:3},()=>['reply','stopped',0]));
 }finally{host.close();}
},20000);

test('data Worker opaque origins do not join their creator or one another on BroadcastChannel',async()=>{
 const host=new RendererHost();
 try{
  await host.call('loadDocument',{url:'https://worker-broadcast.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(async()=>{
   const name='opaque-'+Math.random(),channel=new BroadcastChannel(name),workers=[];let received=0;
   channel.onmessage=()=>received++;
   function workerCode(name){
    const channel=new BroadcastChannel(name);let received=0;channel.onmessage=()=>received++;
    onmessage=()=>{channel.postMessage('opaque');setTimeout(()=>{channel.close();postMessage({origin:location.origin,received})},50)};
    postMessage('ready');
   }
   try{
    for(let i=0;i<2;i++){
     const worker=new Worker('data:text/javascript,'+encodeURIComponent('('+workerCode+')('+JSON.stringify(name)+')'));
     workers.push(worker);await new Promise(resolve=>worker.onmessage=resolve);
    }
    const results=workers.map(worker=>new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage('go')}));
    channel.postMessage('creator');return [await Promise.all(results),received];
   }finally{workers.forEach(worker=>worker.terminate());channel.close()}
  })()`)).toEqual([[{origin:'null',received:0},{origin:'null',received:0}],0]);
 }finally{host.close();}
},20000);

test('isolated worker-only BroadcastChannel mirrors reach other renderers once and drain the last post',async()=>{
  const sharedWorkerPartition={};
  const a=new RendererHost({sharedWorkerPartition,timeout:18000});
  const b=new RendererHost({sharedWorkerPartition,timeout:18000});
  try{
    const info={url:'https://channels.test/',source:'<!doctype html>'};
    await a.call('loadDocument',{...info,isolation:{isolated:true,embedder:'require-corp'}});
    await b.call('loadDocument',info);
    await b.call('evaluate',`
      globalThis.inbox=[];
      globalThis.channel=new BroadcastChannel('isolated');
      globalThis.finished=new Promise(r=>{
        channel.onmessage=e=>{
          inbox.push(e.data);
          if(e.data==='first')channel.postMessage('reply');
          if(e.data==='last')r(inbox);
        };
      });true`);
    const source=`const a=new BroadcastChannel('isolated'),b=new BroadcastChannel('isolated');
      a.onmessage=e=>{
        if(e.data!=='reply')return;
        b.close();
        a.postMessage('last');
        a.close();
        postMessage(e.data);
      };
      a.postMessage('first');`;
    const result=await a.call('evaluate',`new Promise(resolve=>{
      const u=URL.createObjectURL(new Blob([${JSON.stringify(source)}]));
      const w=new Worker(u);
      URL.revokeObjectURL(u);
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.onerror=e=>resolve(e.message);
    })`);
    expect(result).toBe('reply');
    expect(await b.call('evaluate','finished')).toEqual(['first','last']);
  }finally{await a.close();await b.close()}
},30000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

// These run through the real SES renderer and controller, both before and
// after extraction. No new-module-import failure is treated as a baseline.
const origin='https://worker-runtime.test';
async function withPage(fetch,run,network=undefined){
 const host=new RendererHost({timeout:15000,fetch,network});
 try{
  await host.call('loadDocument',{url:origin+'/page.html',contentType:'text/html',source:'<!doctype html><title>worker lifecycle</title>'});
  return await run(host);
 }finally{await host.close();}
}
async function until(read,label){
 const end=Date.now()+5000;
 while(Date.now()<end){const value=await read();if(value)return value;await Bun.sleep(10);}
 throw Error('Timed out: '+label);
}
const script=source=>new Response(source,{headers:{'content-type':'text/javascript'}});

test('DedicatedWorker keeps startup FIFO, imports, transfer ownership and its own environment',async()=>{
 let release,started=false;
 const source=`importScripts('/imported.js');
  onmessage=e=>{
   if(e.ports.length)e.ports[0].postMessage('port:'+e.data.id);
   postMessage({id:e.data.id,bytes:e.data.bytes?[...new Uint8Array(e.data.bytes)]:null,
    value:e.data.value??null,marker:importedMarker,url:location.href,
    globals:[typeof document,typeof Bun,typeof process,typeof SharedWorker],
    selfCheck:self===globalThis&&self instanceof DedicatedWorkerGlobalScope});
  };`;
 await withPage(async url=>{
  const path=new URL(String(url)).pathname;
  if(path==='/delayed.js')return new Promise(resolve=>{started=true;release=()=>resolve(script(source));});
  if(path==='/imported.js')return script('globalThis.importedMarker=37;');
  return new Response('missing',{status:404});
 },async host=>{
  expect(await host.call('evaluate',`(()=>{
   globalThis.messages=[];globalThis.portResult=null;
   const w=globalThis.worker=new Worker('/delayed.js');
   w.onmessage=e=>messages.push(e.data);w.onerror=e=>messages.push({error:e.message});
   const channel=new MessageChannel();channel.port1.onmessage=e=>portResult=e.data;
   const bytes=new Uint8Array([1,7,255]),value={n:2};
   w.postMessage({id:1,bytes:bytes.buffer},[bytes.buffer,channel.port2]);
   w.postMessage({id:2,value});value.n=999;
   document.head.innerHTML='<base href="https://worker-runtime.test/changed/">';
   return bytes.byteLength;
  })()`)).toBe(0);
  await until(()=>started,'initial script request');
  expect(await host.call('evaluate','messages.length')).toBe(0);
  release();
  await until(()=>host.call('evaluate','messages.length===2&&portResult!==null'),'queued messages and port');
  expect(await host.call('evaluate','({messages,portResult})')).toEqual({messages:[
   {id:1,bytes:[1,7,255],value:null,marker:37,url:origin+'/delayed.js',globals:['undefined','undefined','undefined','undefined'],selfCheck:true},
   {id:2,bytes:null,value:{n:2},marker:37,url:origin+'/delayed.js',globals:['undefined','undefined','undefined','undefined'],selfCheck:true},
  ],portResult:'port:1'});
  await host.call('evaluate','worker.terminate()');
 });
},20000);

test('terminating one pending DedicatedWorker preserves the other consumer of a coalesced script',async()=>{
 const pending=[],consumers=[];
 const fetchScript=async(url,init)=>{
  if(new URL(String(url)).pathname!=='/same.js')return new Response('missing',{status:404});
  return new Promise((resolve,reject)=>{
   const entry={aborted:false,release:()=>resolve(script('onmessage=e=>postMessage(e.data);'))};
   pending.push(entry);
   init.signal.addEventListener('abort',()=>{entry.aborted=true;reject(init.signal.reason);},{once:true});
  });
 };
 // Observe real controller consumers without changing NetworkService's
 // coalescing, cancellation or response delivery. The two requests must keep
 // distinct signals while sharing the one identical network transfer.
 const network=new class extends NetworkService {
  pageFetch(request,documentUrl,options){
   if(new URL(request.url).pathname==='/same.js'&&options.destination==='worker')
     consumers.push(options.signal);
   return super.pageFetch(request,documentUrl,options);
  }
 }({fetch:fetchScript});
 await withPage(fetchScript,async host=>{
  await host.call('evaluate',`globalThis.messages=[];
   globalThis.first=new Worker('/same.js');first.onmessage=e=>messages.push(['first',e.data]);
   first.postMessage(1);`);
  await until(()=>pending.length===1&&consumers.length===1,'first script consumer');
  await host.call('evaluate',`globalThis.second=new Worker('/same.js');second.onmessage=e=>messages.push(['second',e.data]);second.postMessage(2);`);
  await until(()=>consumers.length===2,'second script consumer');
  expect(pending).toHaveLength(1);expect(consumers[0]).not.toBe(consumers[1]);
  await host.call('evaluate','first.terminate();first.terminate();');
  await until(()=>consumers[0].aborted,'first consumer cancellation');
  expect(consumers[1].aborted).toBe(false);expect(pending[0].aborted).toBe(false);
  pending[0].release();
  await until(()=>host.call('evaluate','messages.length===1'),'remaining worker delivery');
  expect(await host.call('evaluate','messages')).toEqual([['second',2]]);
  await host.call('evaluate','second.postMessage(3)');
  await until(()=>host.call('evaluate','messages.length===2'),'remaining worker still alive');
  expect(await host.call('evaluate','messages')).toEqual([['second',2],['second',3]]);
  expect(pending).toHaveLength(1);
  await host.call('evaluate','second.terminate()');
 },network);
},20000);

test('DedicatedWorker self.close and external terminate release only its IDB connection and unblock upgrades',async()=>{
 await withPage(async url=>{
  const action=new URL(String(url)).searchParams.get('action');
  return script(`const request=indexedDB.open('worker-owner-${action}',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('original');
   request.onsuccess=()=>postMessage('opened');
   request.onerror=()=>postMessage({error:request.error.name});
   onmessage=()=>close();`);
 },async host=>{
  for(const action of ['close','terminate']){
   const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
    const action=${JSON.stringify(action)},name='worker-owner-'+action;
    const events=[],worker=new Worker('/idb-worker.js?action='+action);
    worker.onerror=e=>reject(Error(e.message));
    worker.onmessage=e=>{
     if(e.data!=='opened'){reject(Error(JSON.stringify(e.data)));return;}
     const request=indexedDB.open(name,2);
     request.onerror=()=>reject(request.error);
     request.onblocked=()=>{
      events.push('blocked');
      if(action==='close')worker.postMessage('close');else worker.terminate();
     };
     request.onupgradeneeded=()=>{events.push('upgrade');request.result.createObjectStore('next');};
     request.onsuccess=()=>{
      const db=request.result;events.push('success');
      const result={events,version:db.version,stores:[...db.objectStoreNames]};
      db.close();worker.terminate();resolve(result);
     };
    };
   })`);
   expect(value).toEqual({events:['blocked','upgrade','success'],version:2,stores:['next','original']});
  }
 });
},25000);

test('worker transfers are partitioned and stop only when their last consumer aborts',async()=>{
 const pending=[],ready=Promise.withResolvers();
 const network=new NetworkService({fetch:async(url,{signal})=>new Promise((resolve,reject)=>{
   pending.push({signal,resolve});
   if(pending.length===4)ready.resolve();
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 })});
 const request={url:origin+'/worker.js',mode:'same-origin'};
 const read=options=>network.pageFetch(request,origin+'/index',{destination:'worker',signal:new AbortController().signal,...options});
 const a=new AbortController(),b=new AbortController();
 const results=Promise.allSettled([
   read({signal:a.signal}),read({signal:b.signal}),read({topLevelURL:'https://other.test/'}),
   read({destination:'sharedworker'}),read({checkRedirect:()=>true})
 ]);
 await ready.promise;
 expect(pending.length).toBe(4);
 a.abort();
 expect(pending.some(x=>x.signal.aborted)).toBe(false);
 b.abort();
 expect(pending.filter(x=>x.signal.aborted)).toHaveLength(1);
 for(const entry of pending)entry.resolve(script(''));
 expect((await results).map(r=>r.status)).toEqual(['rejected','rejected','fulfilled','fulfilled','fulfilled']);
});

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {closeMessagesSource,closeMessagesPage} from './fixtures/worker-close-outgoing.js';
async function withPage(sources,run){
 const host=new RendererHost({timeout:15000,fetch:async url=>new Response(sources.get(new URL(String(url)).pathname)??'',{headers:{'content-type':'text/javascript'}})});
 try{
  await host.call('loadDocument',{url:'https://worker-close.test/page',contentType:'text/html',source:'<!doctype html><title>Worker close</title>'});
  return await run(host);
 }finally{await host.close();}
}

test('self.close keeps already queued owner messages in FIFO order',async()=>{
 await withPage(new Map([['/close.js',closeMessagesSource]]),async host=>{
  expect(await host.call('evaluate',closeMessagesPage)).toEqual({witness:true,messages:['first','second']});
 });
},20000);

test('self.close preserves messages from the remainder of its task and microtask checkpoint',async()=>{
 const source=`onmessage=e=>{
  postMessage('before-close');e.ports[0].postMessage('witness');close();
  postMessage('after-close');Promise.resolve().then(()=>postMessage('microtask-after-close'));
 };`;
 await withPage(new Map([['/close.js',source]]),async host=>{
  expect(await host.call('evaluate',closeMessagesPage)).toEqual({witness:true,messages:['before-close','after-close','microtask-after-close']});
 });
},20000);

test('a port forwarded before self.close remains owned by the message receiver',async()=>{
 await withPage(new Map([['/forward.js',`onmessage=e=>{postMessage('forwarded',[e.ports[0]]);close();};`]]),async host=>{
  const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
   const channel=new MessageChannel(),worker=new Worker('/forward.js');
   const timeout=setTimeout(()=>reject(Error('forwarded port missing')),5000);
   worker.onerror=e=>reject(Error(e.message));
   channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();worker.terminate();resolve(e.data);};
   worker.onmessage=e=>{
    if(e.data!=='forwarded'||e.ports.length!==1){reject(Error('invalid port transfer'));return;}
    e.ports[0].postMessage('receiver can still use it');
   };
   worker.postMessage('forward',[channel.port2]);
  })`);
  expect(value).toBe('receiver can still use it');
 });
},20000);

test('owner message listeners can immediately transfer a received port again',async()=>{
 await withPage(new Map([
  ['/first.js',`onmessage=e=>{postMessage('forwarded',[e.ports[0]]);close();};`],
  ['/second.js',`onmessage=e=>{e.ports[0].postMessage('forwarded twice');close();};`],
 ]),async host=>{
  const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
   const channel=new MessageChannel(),first=new Worker('/first.js'),second=new Worker('/second.js');
   const timeout=setTimeout(()=>reject(Error('second transfer was discarded')),5000);
   first.onerror=second.onerror=e=>reject(Error(e.message));
   first.onmessage=e=>second.postMessage('forward again',[e.ports[0]]);
   channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();first.terminate();second.terminate();resolve(e.data);};
   first.postMessage('start',[channel.port2]);
  })`);
  expect(value).toBe('forwarded twice');
 });
},20000);

test('external terminate still cancels later queued messages including after self.close',async()=>{
 for(const selfClose of [false,true])await withPage(new Map([['/cancel.js',`postMessage('first');postMessage('must-not-deliver');${selfClose?'close();':''}`]]),async host=>{
  const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
   const messages=[],worker=new Worker('/cancel.js');
   const timeout=setTimeout(()=>reject(Error('first message missing')),5000);
   worker.onerror=e=>reject(Error(e.message));
   worker.onmessage=e=>{
    messages.push(e.data);
    if(messages.length===1){worker.terminate();setTimeout(()=>{clearTimeout(timeout);resolve(messages);},0);}
   };
  })`);
  expect(value).toEqual(['first']);
 });
},30000);

test('disposing the creator iframe cancels remaining self-closed worker owner tasks',async()=>{
 await withPage(new Map([['/dispose.js',`postMessage('first');postMessage('must-not-deliver');close();`]]),async host=>{
  const child=`const owner=parent,worker=new Worker('https://worker-close.test/dispose.js');
   worker.onerror=e=>owner.failed(e.message);
   worker.onmessage=e=>{owner.messages.push(e.data);if(owner.messages.length===1)owner.disposeCreator();};`;
  const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
   globalThis.messages=[];
   const frame=document.createElement('iframe'),timeout=setTimeout(()=>reject(Error('iframe worker did not respond')),5000);
   globalThis.failed=message=>reject(Error(message));
   globalThis.disposeCreator=()=>{frame.remove();setTimeout(()=>{clearTimeout(timeout);resolve(messages);},0);};
   frame.srcdoc=${JSON.stringify('<script>'+child+'</script>')};document.body.appendChild(frame);
  })`);
  expect(value).toEqual(['first']);
 });
},20000);

test('self.close still aborts pending worker IndexedDB startup before the page reopens it',async()=>{
 const name='close-upgrade-'+crypto.randomUUID();
 const source=`const request=indexedDB.open(${JSON.stringify(name)},1);request.onupgradeneeded=()=>request.result.createObjectStore('must-not-exist');postMessage('ran');close();`;
 await withPage(new Map([['/upgrade.js',source]]),async host=>{
  const value=await host.call('evaluate',`new Promise((resolve,reject)=>{
   const worker=new Worker('/upgrade.js'),timeout=setTimeout(()=>reject(Error('worker close or page reopen missing')),5000);
   worker.onerror=e=>reject(Error(e.message));
   worker.onmessage=e=>{
    if(e.data!=='ran'){reject(Error('invalid close message'));return;}
    const request=indexedDB.open(${JSON.stringify(name)},1);let oldVersion=null,storesBefore=null;
    request.onupgradeneeded=e=>{oldVersion=e.oldVersion;storesBefore=[...request.result.objectStoreNames];request.result.createObjectStore('page-store');};
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{const db=request.result;clearTimeout(timeout);const value={oldVersion,storesBefore,stores:[...db.objectStoreNames]};db.close();worker.terminate();resolve(value);};
   };
  })`);
  expect(value).toEqual({oldVersion:0,storesBefore:[],stores:['page-store']});
 });
},20000);

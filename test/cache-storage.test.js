import {afterAll, beforeAll, expect, test} from 'bun:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RendererHost} from '../lib/renderer/host.js';
import {CacheStorageStore} from '../lib/cache-storage/store.js';

let renderer;
const directory=mkdtempSync(join(tmpdir(),'buninu-cache-test-'));
beforeAll(async () => {
  renderer=new RendererHost({indexedDBDirectory:directory,timeout:20000,fetch:async url => {
    const pathname=new URL(url).pathname;
    return new Response(pathname,{status:pathname==='/failed'?500:200,headers:{'content-type':'text/plain'}});
  }});
  await renderer.start();
});
afterAll(async()=>{
  renderer?.close();
  // Host storage channels close in a promise continuation after renderer.close().
  await Promise.resolve();
  rmSync(directory,{recursive:true,force:true});
});
const evaluate=source=>renderer.call('evaluate',source);
const load=(url='https://cache.test/')=>renderer.call('loadDocument',{url,status:200,contentType:'text/html',source:'<!doctype html><title>CacheStorage</title>'});

test('CacheStorage stores responses, consumes their bodies and returns independent immutable matches',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('roundtrip');
    const response=new Response('payload',{status:201,statusText:'Created',headers:{'content-type':'text/plain','x-test':'value'}});
    await cache.put('/resource#fragment',response);
    const first=await cache.match('/resource'),second=await caches.match('/resource',{cacheName:'roundtrip'});
    let immutable;try{first.headers.set('x-test','changed');}catch(e){immutable=e instanceof TypeError;}
    const requests=await cache.keys();
    return [cache instanceof Cache,caches instanceof CacheStorage,response.bodyUsed,
      first instanceof Response,first.status,first.statusText,first.headers.get('x-test'),immutable,
      await first.text(),await second.text(),requests[0] instanceof Request,requests[0].url];
  })()`)).toEqual([true,true,true,true,201,'Created','value',true,'payload','payload',true,'https://cache.test/resource#fragment']);
});

test('Cache queries honor Vary, search and method options',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('vary');
    const request=language=>new Request('/resource?q=1',{headers:{'accept-language':language}});
    await cache.put(request('en'),new Response('english',{headers:{vary:'Accept-Language'}}));
    await cache.put(request('zh'),new Response('chinese',{headers:{vary:'Accept-Language'}}));
    return [(await cache.keys()).length,await (await cache.match(request('zh'))).text(),
      (await cache.match('/resource?q=2'))===undefined,
      await (await cache.match('/resource?q=2',{ignoreSearch:true,ignoreVary:true})).text(),
      (await cache.match(new Request('/resource?q=1',{method:'POST'}),{ignoreVary:true}))===undefined,
      await (await cache.match(new Request('/resource?q=1',{method:'POST'}),{ignoreMethod:true,ignoreVary:true})).text(),
      await cache.delete(request('en')),(await cache.matchAll('/resource?q=1',{ignoreVary:true})).length];
  })()`)).toEqual([2,'chinese',true,'english',true,'english',true,1]);
});

test('addAll is atomic on failed fetches and duplicate requests',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('atomic'),errors=[];
    for(const urls of [['/ok','/failed'],['/same','/same#fragment']]){
      try{await cache.addAll(urls);errors.push('allowed');}catch(error){errors.push(error.name);}
    }
    const before=(await cache.keys()).length;
    await cache.addAll(['/one','/two']);
    return [errors,before,await (await cache.match('/one')).text(),await (await cache.match('/two')).text()];
  })()`)).toEqual([['TypeError','InvalidStateError'],0,'/one','/two']);
});

test('Cache rejects invalid writes and keeps old data when a body stream fails',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('validation'),errors=[];
    const cases=[
      [new Request('/bad',{method:'POST'}),new Response('bad')],
      ['data:text/plain,bad',new Response('bad')],
      ['/bad',new Response('bad',{status:206})],
      ['/bad',new Response('bad',{headers:{vary:'*'}})],
    ];
    for(const args of cases){try{await cache.put(...args);errors.push('allowed');}catch(error){errors.push(error.name);}}
    const used=new Response('used');await used.text();
    try{await cache.put('/bad',used);}catch(error){errors.push(error.name);}
    await cache.put('/keep',new Response('old'));
    const broken=new Response(new ReadableStream({start(c){c.error(new Error('broken'));}}));
    try{await cache.put('/keep',broken);}catch(error){errors.push(error.message);}
    await cache.put('/empty',new Response(null));
    const empty=await cache.match('/empty');
    return [errors,await (await cache.match('/keep')).text(),empty.body===null,await empty.text(),await empty.text()];
  })()`)).toEqual([['TypeError','TypeError','TypeError','TypeError','TypeError','broken'],'old',true,'','']);
});

test('deleted cache names can be reopened while old Cache objects retain their entries',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const old=await caches.open('deleted');
    await old.put('/value',new Response('old'));
    const deleted=await caches.delete('deleted'),absent=!(await caches.has('deleted'));
    const fresh=await caches.open('deleted');
    await fresh.put('/value',new Response('new'));
    return [deleted,absent,await (await old.match('/value')).text(),await (await fresh.match('/value')).text()];
  })()`)).toEqual([true,true,'old','new']);
});

test('cache data survives navigation and is shared with same-origin workers',async()=>{
  await load();
  await evaluate("(async()=>{const cache=await caches.open('shared');await cache.put('/worker',new Response('shared'));})()");
  await load();
  expect(await evaluate(`new Promise((resolve,reject)=>{
    const source="(async()=>{const cache=await caches.open('shared');const response=await cache.match('https://cache.test/worker');postMessage([cache instanceof Cache,caches instanceof CacheStorage,await response.text()]);})().catch(e=>postMessage(e.name+':'+e.message));";
    const worker=new Worker(URL.createObjectURL(new Blob([source])));
    worker.onerror=reject;worker.onmessage=e=>{resolve(e.data);worker.terminate();};
  })`)).toEqual([true,true,'shared']);
  await load('https://other-cache.test/');
  expect(await evaluate("caches.keys()")).toEqual([]);
});

test('cache interfaces enforce secure context and argument/receiver validation',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const outcomes=[];
    for(const fn of [()=>caches.open(),()=>caches.open(Symbol()),()=>CacheStorage.prototype.open.call({},'x')]){
      try{const promise=fn();outcomes.push(await promise.then(()=>false,e=>e instanceof TypeError));}
      catch{outcomes.push('synchronous');}
    }
    return outcomes;
  })()`)).toEqual([true,true,true]);
  await load('http://insecure-cache.test/');
  expect(await evaluate("[typeof caches,typeof Cache,typeof CacheStorage]")).toEqual(['undefined','undefined','undefined']);
});


test('controller cache storage persists and isolates capabilities between clients',()=>{
  const path=mkdtempSync(join(tmpdir(),'cache-store-'));
  const entry={request:{url:'https://cache.test/a',method:'GET',headers:[]},
    response:{type:'default',status:200,statusText:'',url:'',redirected:false,headers:[],body:Uint8Array.of(1,2)}};
  let store=new CacheStorageStore(path);
  try {
    let a=store.bind('https://cache.test'),b=store.bind('https://other.test');
    const handle=a.handle({action:'open',name:'persist'});
    a.handle({action:'put',cache:handle,entries:[entry]});
    expect(()=>b.handle({action:'keys',cache:handle})).toThrow('Unknown Cache handle');
    expect(b.handle({action:'storage-keys'})).toEqual([]);
    expect(()=>a.handle({action:'put',cache:handle,entries:[entry,entry]})).toThrow('Duplicate request');
    a.close();b.close();store.close();
    store=new CacheStorageStore(path);a=store.bind('https://cache.test');
    const copy=a.handle({action:'open',name:'persist'});
    expect([...a.handle({action:'match-all',cache:copy})[0].body]).toEqual([1,2]);
    a.close();
  } finally {store.close();rmSync(path,{recursive:true,force:true});}
});

test('cache query results retain immutable request guards and queries leave input bodies alone', async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('query-contract');
    await cache.put('/get',new Response('body'));
    const keys=await cache.keys(),matches=await cache.matchAll();
    const errors=[];
    for(const key of [keys[0],keys[0].clone()]){
      try{key.headers.set('x','y');errors.push(false);}catch(e){errors.push(e instanceof TypeError);}
    }
    const post=new Request('/get',{method:'POST',body:'original'});
    await cache.match(post);await cache.keys(post);await cache.delete(post);
    return [Object.isFrozen(keys),Object.isFrozen(matches),errors,post.bodyUsed,await post.text()];
  })()`)).toEqual([true,true,[true,true],false,'original']);
});

test('separate controller connections retain deleted Cache handles until both clients close',()=>{
  const path=mkdtempSync(join(tmpdir(),'cache-concurrent-'));
  const first=new CacheStorageStore(path),second=new CacheStorageStore(path);
  const a=first.bind('https://shared.test'),b=second.bind('https://shared.test');
  try {
    const oldA=a.handle({action:'open',name:'cache'}),oldB=b.handle({action:'open',name:'cache'});
    const entry={request:{url:'https://shared.test/a',method:'GET',headers:[]},
      response:{type:'default',status:200,statusText:'',url:'',redirected:false,headers:[],body:Uint8Array.of(7)}};
    a.handle({action:'put',cache:oldA,entries:[entry]});
    expect(a.handle({action:'storage-delete',name:'cache'})).toBe(true);
    a.close();
    const fresh=b.handle({action:'open',name:'cache'});
    expect(b.handle({action:'keys',cache:fresh})).toEqual([]);
    expect([...b.handle({action:'match-all',cache:oldB})[0].body]).toEqual([7]);
    b.handle({action:'put',cache:oldB,entries:[{...entry,response:{...entry.response,body:Uint8Array.of(8)}}]});
    expect([...b.handle({action:'match-all',cache:oldB})[0].body]).toEqual([8]);
  } finally {
    a.close();b.close();first.close();second.close();rmSync(path,{recursive:true,force:true});
  }
});

test('Cache additions follow live request aborts and never store a failed batch',async()=>{
  await load();
  expect(await evaluate(`(async()=>{
    const cache=await caches.open('abort'),out=[];
    for (const early of [true,false]) {
      const controller=new AbortController();
      const source=new Request('/aborted',{signal:controller.signal});
      if(early)controller.abort();
      const pending=early?cache.add(source):cache.addAll(['/batch',source]);
      if(!early)controller.abort();
      try{await pending;out.push('stored')}catch(error){out.push(error.name,error.constructor===DOMException)}
    }
    const invalid=new Request('/post',{method:'POST',body:'untouched'});
    try{await cache.addAll(['/ok',invalid])}catch(error){out.push(error.name,invalid.bodyUsed)}
    const controller=new AbortController();
    await cache.add(new Request('/success',{signal:controller.signal}));
    controller.abort();
    const keys=await cache.keys();
    out.push(keys.length,keys[0].url,keys[0].signal.aborted);
    return out;
  })()`)).toEqual(['AbortError',true,'AbortError',true,'TypeError',false,1,'https://cache.test/success',false]);
});

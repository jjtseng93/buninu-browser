import {afterAll,beforeAll,expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

let renderer;
beforeAll(async()=>{
  const network=new NetworkService({fetch:async(_url,init)=>Response.json({
    cookie:new Headers(init.headers).get('cookie'),method:init.method,
    type:new Headers(init.headers).get('content-type'),
  },{headers:{'access-control-allow-origin':'https://page.test','access-control-allow-credentials':'true'}})});
  renderer=new RendererHost({network,timeout:15000});
  await renderer.start();
  await renderer.call('loadDocument',{url:'https://page.test/',status:200,contentType:'text/html',
    source:'<!doctype html><iframe></iframe><p>Test</p>'});
});
afterAll(()=>renderer?.close());
const evaluate=script=>renderer.call('evaluate',`(async()=>{${script}})()`);

test('Headers iteration is live and separate Set-Cookie values use the calling realm',async()=>{
  expect(await evaluate(`
    const h=new Headers([['X-End','z'],['Set-Cookie','a=1'],['Set-Cookie','b=2']]);
    const it=h.entries(),a=it.next();
    h.append('T','c');
    const values=h.getSetCookie();
    values.pop();
    return [Object.getPrototypeOf(a)===Object.prototype,a.value instanceof Array,a.value,
      [...it],values instanceof Array,h.getSetCookie(),'getAll' in h,h[Symbol.iterator]===h.entries];
  `)).toEqual([true,true,['set-cookie','a=1'],[['set-cookie','b=2'],['t','c'],['x-end','z']],
    true,['a=1','b=2'],false,true]);
});

test('Request and Response header guards survive other realms and mode changes',async()=>{
  expect(await evaluate(`
    const req=new Request('/x',{headers:{'Cookie':'bad','x-ok':'yes','X-HTTP-Method':'abc, TrAce'}});
    const copy=new Request(req,{mode:'no-cors'}).clone();
    const h=copy.headers,proto=frames[0].Headers.prototype;
    proto.set.call(h,'X-Bad','x');
    h.set('accept','a'.repeat(126));
    proto.append.call(h,'accept','a');
    h.set('Range','bytes=0-4');
    const res=new Response('',{headers:{'set-cookie':'a'}}).clone();
    proto.set.call(res.headers,'set-cookie2','b');
    return [[...req.headers],[...h],res.headers.getSetCookie(),res.headers.has('set-cookie2')];
  `)).toEqual([[['x-ok','yes']],[['accept','a'.repeat(126)]],[],false]);
});

test('Request copies retain Fetch metadata and consume inherited bodies only on success',async()=>{
  expect(await evaluate(`
    let reads=0;
    const r=new Request('/x',{method:'patch',body:'ok',credentials:'omit',integrity:'example',keepalive:true,
      get mode(){reads++;return 'cors'}});
    const original=r.body;
    let failed=false;
    try{new Request(r,{method:'GET'});}catch(e){failed=e instanceof TypeError;}
    const before=[r.bodyUsed,original.locked];
    const copy=new Request(r);
    const c=copy.clone();
    return [reads,failed,before,r.bodyUsed,r.body===original,original.locked,c.method,c.credentials,c.integrity,
      c.keepalive,c.duplex,await c.text(),await copy.text()];
  `)).toEqual([1,true,[false,false],true,true,true,'patch','omit','example',true,'half','ok','ok']);
});

test('Fetch uses credential and header slots even when the page shadows the getters',async()=>{
  const result=await evaluate(`
    document.cookie='sample=ok; Domain=page.test; Path=/';
    const r=new Request('/echo',{credentials:'omit',method:'POST',body:'x'});
    Object.defineProperty(r,'credentials',{value:'include'});
    r.headers[Symbol.iterator]=()=>{throw Error('exposed iterator');};
    const first=await (await fetch(r)).json();
    const same=await (await fetch(new Request('/echo'))).json();
    const cross=await (await fetch(new Request('https://sub.page.test/echo'))).json();
    const allowed=await (await fetch(new Request('https://sub.page.test/echo',{credentials:'include'}))).json();
    return [first.cookie,first.type,same.cookie,cross.cookie,allowed.cookie];
  `);
  expect(result).toEqual([null,'text/plain;charset=UTF-8','sample=ok',null,'sample=ok']);
});

test('Response init and json check the status and infer MIME only when absent',async()=>{
  expect(await evaluate(`
    const errors=[];
    for(const fn of [()=>new Response(null,{status:199}),()=>Response.json(null,{status:205}),
      ()=>new Response(null,{statusText:'a\\nb'}),()=>Response.json(undefined)]){
      try{fn()}catch(e){errors.push(e instanceof TypeError?'type':e instanceof RangeError?'range':'wrong realm');}
    }
    const res=Response.json({a:1},{headers:{'set-cookie':'no'}});
    return [errors,[...res.headers],await res.text(),(await new Response('text',{headers:{'content-type':''}}).blob()).type,
      Response.redirect('/next').headers.get('location')];
  `)).toEqual([['range','type','type','type'],[['content-type','application/json']],'{"a":1}','','https://page.test/next']);
});

test('Response clone copies stream chunks and form parsing preserves the stream error',async()=>{
  expect(await evaluate(`
    const chunk=new Uint16Array(new ArrayBuffer(12),4,3);
    chunk[0]=42;
    const r=new Response(new ReadableStream({start(c){c.enqueue(chunk);c.close()}}),{status:201});
    const copy=r.clone();
    const a=(await r.body.getReader().read()).value;
    const b=(await copy.body.getReader().read()).value;
    const reason=new Error('read');
    const bad=new Response(new ReadableStream({start(c){c.error(reason)}}));
    return [copy.status,a===chunk,b!==chunk,b instanceof Uint16Array,b.byteOffset,b[0],
      await bad.formData().then(()=>false,e=>e===reason)];
  `)).toEqual([201,true,true,true,4,42,true]);
});

test('Blob, Request and Response byte streams support BYOB without losing the cloned bytes',async()=>{
  expect(await evaluate(`
    const bytes=Uint8Array.of(1,2,3);
    const blob=new Blob([bytes]);
    const request=new Request('/api',{method:'POST',body:bytes});
    const response=new Response(bytes);
    bytes.fill(9);
    const copy=response.clone();
    const values=[];
    for(const stream of [blob.stream(),request.body,response.body,copy.body]){
      const reader=stream.getReader({mode:'byob'});
      const first=await reader.read(new Uint8Array(2));
      const second=await reader.read(new Uint8Array(4));
      values.push([...first.value,...second.value,(await reader.read(new Uint8Array(1))).done]);
    }
    const empty=new Response('');
    const reader=empty.body.getReader({mode:'byob'});
    return [values,request.bodyUsed,response.bodyUsed,copy.bodyUsed,(await reader.read(new Uint8Array(1))).done];
  `)).toEqual([Array.from({length:4},()=>[1,2,3,true]),true,true,true,true]);
});

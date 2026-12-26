import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function run(code,fetch,options={}){
  const host=new RendererHost({network:new NetworkService({fetch}),timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://sync.test/doc',source:'<!doctype html><body>',...options});
    return await host.call('evaluate',`(async()=>{${code}})()`);
  }finally{await host.close()}
}

test('Window sync XHR returns filtered headers, cookies and body before send returns',async()=>{
  const sent=[];
  const result=await run(`
    const x=new XMLHttpRequest(),events=[];
    for(const name of ['readystatechange','loadstart','progress','load','loadend','error'])
      x.addEventListener(name,e=>events.push([name,x.readyState,e.loaded??null,e.isTrusted]));
    x.open('POST','/echo#ignored',false);
    x.setRequestHeader('X-Test','true');
    x.send('文');
    return {events,status:x.status,url:x.responseURL,value:x.responseText,headers:x.getAllResponseHeaders(),
      secret:x.getResponseHeader('Set-Cookie'),cookie:document.cookie};
  `,async(url,init)=>{
    sent.push([String(url),init.method,new Headers(init.headers).get('x-test'),new TextDecoder().decode(init.body)]);
    return new Response('reply',{status:201,headers:{'set-cookie':'key=value; Secure; Path=/','content-length':'5','x-test':'response'}});
  });
  expect(sent).toEqual([['https://sync.test/echo','POST','true','文']]);
  expect(result.events).toEqual([['readystatechange',1,null,true],['readystatechange',4,null,true],
    ['load',4,5,true],['loadend',4,5,true]]);
  expect(result).toMatchObject({url:'https://sync.test/echo',value:'reply',status:201,secret:null,cookie:'key=value'});
  expect(result.headers).toContain('x-test: response');
  expect(result.headers).not.toContain('key=value');
});

test('Window sync XHR rejects invalid options and blocked transfers without dispatching completion',async()=>{
  const requests=[];
  const result=await run(`
    const x=new XMLHttpRequest(),events=[],errors=[];
    function failure(fn){try{fn()}catch(e){errors.push([e.name,e instanceof DOMException])}}
    x.timeout=5;
    failure(()=>x.open('GET','/',false));
    x.timeout=0;
    x.responseType='text';
    failure(()=>x.open('GET','/',false));
    x.responseType='';
    for(const name of ['readystatechange','loadstart','progress','load','loadend','error'])
      x.addEventListener(name,e=>events.push(name+':'+x.readyState));
    x.open('GET','/redirect',false);
    failure(()=>x.timeout=0);
    failure(()=>x.responseType='text');
    failure(()=>x.send());
    return {errors,events,status:x.status,state:x.readyState};
  `,async url=>{
    requests.push(String(url));
    return Response.redirect('https://elsewhere.test/private');
  },{contentPolicies:["connect-src 'self'"]});
  expect(requests).toEqual(['https://sync.test/redirect']);
  expect(result).toEqual({events:['readystatechange:1'],status:0,state:4,
    errors:[...Array(4).fill(['InvalidAccessError',true]),['NetworkError',true]]});
});

test('synchronous Worker XHR supports typed responses, opaque origins, CORS and timeout in both runtimes',async()=>{
  for(const isolated of [false,true]){
    const code=`
      function read(url){
        const x=new XMLHttpRequest();
        x.open('GET',url,false);
        x.responseType='arraybuffer';
        if(url.endsWith('slow'))x.timeout=40;
        try{x.send();return [x.status,...new Uint8Array(x.response)]}
        catch(e){return [e instanceof DOMException,e.name,x.readyState,x.status]}
      }
      postMessage([read('https://sync.test/body'),read('https://cross.test/body'),read('https://sync.test/slow')]);
    `;
    const values=await run(`
      function spawn(url){
        const w=new Worker(url);
        return new Promise(resolve=>{w.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message)});
      }
      return Promise.all([
        spawn(URL.createObjectURL(new Blob([${JSON.stringify(code)}],{type:'text/javascript'}))),
        spawn('data:text/javascript,'+encodeURIComponent(${JSON.stringify(code)})),
      ]);
    `,async(url,init)=>{
      if(String(url).endsWith('slow'))await Bun.sleep(150);
      return new Response(new Uint8Array([0,255]));
    },isolated?{isolation:{isolated:true,embedder:'require-corp'}}:{});
    const denied=[true,'NetworkError',4,0],timedOut=[true,'TimeoutError',4,0];
    expect(values).toEqual([[[200,0,255],denied,timedOut],[denied,denied,timedOut]]);
  }
});

test('Blob ranges are byte-based and share Fetch and synchronous XHR header behavior',async()=>{
  const value=await run(`
    const blob=new Blob(['文abc'],{type:'text/plain'});
    const url=URL.createObjectURL(blob)+'#anchor';
    const response=await fetch(url,{headers:{Range:'bytes=3-99'}});
    function read(range){
      const x=new XMLHttpRequest();
      x.open('GET',url,false);
      x.setRequestHeader('Range',range);
      try{x.send()}catch(e){return e.name}
      return [x.status,x.responseText,x.getResponseHeader('Content-Range'),x.getResponseHeader('Content-Length')];
    }
    return [[response.status,await response.text(),response.headers.get('content-range'),response.headers.get('content-length')],
      read('bytes = 3 - 5'),read('bytes=-3'),read('bytes=6-'),read('bytes=0-1,3-4')];
  `,()=>{throw Error('Local Blob reached network')});
  const ok=[206,'abc','bytes 3-5/6','3'];
  expect(value).toEqual([ok,ok,ok,'NetworkError','NetworkError']);
});

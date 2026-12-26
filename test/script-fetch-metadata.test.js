import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('module scripts, explicit CORS and worker entry requests use Fetch modes through redirects',async()=>{
  const requests=new Map();
  const host=new RendererHost({timeout:16000,fetch:async(url,init)=>{
    const {pathname}=new URL(url);
    const headers=new Headers(init.headers);
    requests.set(pathname,[headers.get('sec-fetch-mode'),headers.get('sec-fetch-dest')]);
    if(pathname==='/redirect.js'||pathname==='/worker-redirect.js'){
      return new Response(null,{status:302,headers:{location:'https://cdn.test'+pathname.replace('redirect','target')}});
    }
    const worker=pathname.startsWith('/worker-');
    return new Response(worker?'postMessage(1)':'globalThis.ran=(globalThis.ran||0)+1',{
      headers:{'content-type':'text/javascript',...(pathname==='/public.js'?{'access-control-allow-origin':'*'}:{})}});
  }});
  try{
    await host.call('loadDocument',{url:'https://site.test/',source:'<!doctype html><body>'});
    const result=await host.call('evaluate',`(async()=>{
      const add=(src,type='',crossOrigin=null)=>new Promise(resolve=>{
        const el=document.createElement('script');
        el.src=src;
        el.type=type;
        if(crossOrigin!==null)el.crossOrigin=crossOrigin;
        el.onerror=()=>resolve(false);
        el.onload=()=>resolve(true);
        document.body.appendChild(el);
      });
      const worker=(src,type)=>new Promise(resolve=>{
        const w=new Worker(src,{type});
        w.onmessage=e=>{w.terminate();resolve(e.data)};
        w.onerror=e=>{e.preventDefault();w.terminate();resolve('blocked')};
      });
      return [await add('https://cdn.test/plain.js'),
        await add('https://cdn.test/missing.js','','anonymous'),
        await add('https://cdn.test/public.js','module'),
        await add('/redirect.js','module'),globalThis.ran,
        await worker('/worker-classic.js','classic'),await worker('/worker-module.js','module'),
        await worker('/worker-redirect.js','classic')];
    })()`);
    expect(result).toEqual([true,false,true,false,2,1,1,'blocked']);
    expect(requests.get('/plain.js')).toEqual(['no-cors','script']);
    for(const path of ['/missing.js','/public.js','/redirect.js','/target.js'])
      expect(requests.get(path)).toEqual(['cors','script']);
    for(const path of ['/worker-classic.js','/worker-module.js','/worker-redirect.js'])
      expect(requests.get(path)).toEqual(['same-origin','worker']);
    expect(requests.has('/worker-target.js')).toBe(false);
  }finally{await host.close()}
},22000);

test('static module dependencies inherit credentials and referrer policy',async()=>{
  const seen=[];
  const host=new RendererHost({timeout:16000,fetch:async(url,init)=>{
    const headers=new Headers(init.headers);
    seen.push([String(url),headers.get('referer'),headers.get('sec-fetch-mode')]);
    if(url.endsWith('/root.js'))return new Response('import "https://cdn.test/child.js";',{headers:{'content-type':'text/javascript'}});
    // Wildcard CORS cannot authorize a credentialed request.
    return new Response('globalThis.childRan=true',{headers:{'content-type':'text/javascript','access-control-allow-origin':'*'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://site.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const s=document.createElement('script');
      s.type='module';s.src='/root.js';s.crossOrigin='use-credentials';s.referrerPolicy='no-referrer';
      s.onload=()=>resolve("loaded");s.onerror=()=>resolve(globalThis.childRan?"ran":"blocked");
      document.body.appendChild(s);
    })`)).toBe('blocked');
    expect(seen).toEqual([['https://site.test/root.js',null,'cors'],['https://cdn.test/child.js',null,'cors']]);
  }finally{await host.close()}
},22000);

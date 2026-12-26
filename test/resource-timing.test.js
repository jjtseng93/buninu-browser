import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('resource timing buffers preloads, protects cross-origin responses and isolates navigations', async()=>{
  const host=new RendererHost({fetch: async url=>{
    const css=String(url).endsWith('.css');
    return new Response(css?'body{color:red}':'void 0;', {headers:{'content-type':css?'text/css':'application/javascript'}});
  }});
  const load=async source=>{
    await host.call('loadDocument',{url:'https://page.test/',contentType:'text/html',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
  };
  const evaluate=source=>host.call('evaluate',source);
  try {
    await load('<link rel="stylesheet" href="/a.css"><script src="/a.js"></script><script src="https://other.test/b.js"></script><body>hello');
    expect(await evaluate("PerformanceObserver.supportedEntryTypes.includes('resource')")).toBe(true);
    expect(await evaluate(`performance.getEntriesByType('resource').map(e=>[e.name,e.initiatorType,
      e instanceof PerformanceResourceTiming,e instanceof PerformanceNavigationTiming,
      e.duration===e.responseEnd-e.startTime,e.responseEnd<=performance.now(),e.responseStatus,
      e.toJSON().decodedBodySize]).sort()`)).toEqual([
      ['https://other.test/b.js','script',true,false,true,true,0,0],
      ['https://page.test/a.css','link',true,false,true,true,200,15],
      ['https://page.test/a.js','script',true,false,true,true,200,7],
    ]);
    expect(await evaluate(`(()=>{const e=performance.getEntriesByName('https://other.test/b.js')[0];
      return [e.domainLookupStart,e.requestStart,e.responseStart,e.transferSize,e.contentType]})()`)).toEqual([0,0,0,0,'']);
    expect(await evaluate(`(()=>{
      const [n]=performance.getEntriesByType('navigation'),[a,b]=performance.getEntriesByType('resource');
      const metrics=a.serverTiming, json=a.toJSON().serverTiming;
      for (const entry of [a,b]) {
        const snapshot = entry.toJSON();
        for (const field of ['workerStart','redirectStart','redirectEnd','secureConnectionStart','firstInterimResponseStart'])
          if (entry[field] !== 0 || snapshot[field] !== 0) throw Error(field);
      }
      return [metrics===a.serverTiming,metrics===b.serverTiming,metrics===n.serverTiming,
        metrics===json,Object.isFrozen(metrics),Object.isFrozen(json),
        Object.getPrototypeOf(metrics)===Array.prototype,n.serverTiming===n.serverTiming];
    })()`)).toEqual([false,false,false,false,true,true,true,false]);
    await evaluate(`window.full=0;performance.onresourcetimingbufferfull=()=>full++;window.seen=[];new PerformanceObserver(list=>seen.push(...list.getEntries())).observe({type:'resource',buffered:true});
      performance.clearResourceTimings();performance.setResourceTimingBufferSize(1);
      for(const name of ['c','d']){const s=document.createElement('script');s.src='/'+name+'.js';document.body.appendChild(s)};void 0`);
    for(let i=0;i<60&&await evaluate('seen.length + full')<6;i++)await Bun.sleep(20);
    expect(await evaluate("[full,seen.length,performance.getEntriesByType('resource').length,performance.getEntriesByType('navigation').length]")).toEqual([1,5,1,1]);
    await load('<body>next');
    expect(await evaluate("performance.getEntriesByType('resource').length")).toBe(0);
  } finally {host.close();}
});

test('same-origin image timings distinguish a fresh transfer from a cached response', async()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
  let requests=0;
  const host=new RendererHost({fetch:async()=>{
    requests++;
    return new Response(png,{headers:{'content-type':'image/png','cache-control':'public, max-age=300'}});
  }});
  try {
    for (const cached of [false,true]) {
      await host.call('loadDocument',{url:'https://page.test/',contentType:'text/html',source:'<img src="/test.png">'});
      await host.call('whenLoaded');
      expect(await host.call('evaluate',`performance.getEntriesByType('resource').map(e=>[
        e.initiatorType,e.deliveryType,e.transferSize,e.decodedBodySize,e.startTime<=e.requestStart,
        e.requestStart<=e.responseStart,e.responseStart<=e.responseEnd])`))
        .toEqual([['img',cached?'cache':'',cached?0:png.length+300,png.length,true,true,true]]);
    }
    expect(requests).toBe(1);
  }finally{host.close();}
});

test('timing permission does not reveal no-cors bodies or a redirect destination', async()=>{
  const host=new RendererHost({fetch:async url=> String(url).endsWith('/redirect')
    ? new Response(null,{status:302,headers:{location:'https://other.test/private.js'}})
    : new Response('void 0;', {headers:{'content-type':'application/javascript','timing-allow-origin':'https://page.test'}})});
  try {
    await host.call('loadDocument',{url:'https://page.test/',contentType:'text/html',
      source:'<!doctype html><head><script src="https://other.test/ok.js"></script><script src="/redirect"></script></head>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`performance.getEntriesByType('resource').map(e=>[
      e.name,e.renderBlockingStatus,e.transferSize>0,e.decodedBodySize,e.responseStatus]).sort()`))
      .toEqual([['https://other.test/ok.js','blocking',true,0,0],['https://page.test/redirect','blocking',false,0,0]]);
  } finally {host.close();}
});

test('fetch and XMLHttpRequest record one entry at stream completion, not header delivery', async()=>{
  let controller;
  const host=new RendererHost({fetch: async url=>new Response(String(url).endsWith('/slow')?
    new ReadableStream({start(value){controller=value;value.enqueue(new Uint8Array([1,2]));}}):'yes',
    {headers:{'content-type':'text/plain'}})});
  try {
    await host.call('loadDocument',{url:'https://page.test/',contentType:'text/html',source:'<body>hello'});
    await host.call('whenLoaded');
    const evaluate=source=>host.call('evaluate',source);
    await evaluate(`fetch('/slow').then(r=>{window.headersArrived=true;return r.text()}).then(()=>window.done=true);void 0`);
    for(let i=0;i<50&&!await evaluate('window.headersArrived');i++)await Bun.sleep(20);
    expect(await evaluate('[window.headersArrived,performance.getEntriesByType("resource").length]')).toEqual([true,0]);
    controller.enqueue(new Uint8Array([3,4]));
    controller.close();
    await evaluate(`const x=new XMLHttpRequest();x.open('GET','/xhr');x.onload=()=>window.xhrDone=true;x.send();void 0`);
    for(let i=0;i<60&&!await evaluate('window.done&&window.xhrDone');i++)await Bun.sleep(20);
    expect(await evaluate(`performance.getEntriesByType('resource').map(e=>[e.initiatorType,e.name,e.decodedBodySize,e.responseStatus,e.responseStart<=e.responseEnd])`))
      .toEqual([['fetch','https://page.test/slow',4,200,true],['xmlhttprequest','https://page.test/xhr',3,200,true]]);
  }finally{host.close();}
});

test('resource timing minimizes MIME types without rewriting response headers', async()=>{
  const types=['application/javascript','text/json','application/ld+json','application/rss+xml',
    'image/svg+xml','application/octet-stream','text/css','video/mp4'];
  const host=new RendererHost({fetch:async url=>new Response('data',{
    headers:{'content-type':types[Number(new URL(url).pathname.slice(1))]},
  })});
  try {
    await host.call('loadDocument',{url:'https://page.test/',contentType:'text/html',source:'<body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`Promise.all(Array.from({length:${types.length}},async (_,i)=>{
      const response=await fetch('/'+i);
      await response.text();
      return response.headers.get('content-type');
    }))`)).toEqual(types);
    const expected=['text/javascript','application/json','application/json','application/xml',
      'image/svg+xml','','text/css','video/mp4'];
    expect(await host.call('evaluate',`performance.getEntriesByType('resource').map(e=>
      [e.name,e.contentType,e.toJSON().contentType]).sort()`))
      .toEqual(expected.map((type,i)=>['https://page.test/'+i,type,type]));
  } finally {host.close()}
});

test('compressed fetch timing separates encoded bytes from decoded stream chunks', async () => {
  const host = new RendererHost({fetch: async url => new Response('abcd'.repeat(100), {headers:{
    'content-type':'text/plain', 'content-encoding':'gzip',
    ...(String(url).endsWith('/known') ? {'content-length':'30'} : {}),
  }})});
  try {
    await host.call('loadDocument',{url:'https://page.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      for (const path of ['/known','/stream']) await (await fetch(path)).text();
      return performance.getEntriesByType('resource').map(e=>[e.contentEncoding,e.decodedBodySize,e.encodedBodySize,e.transferSize]);
    })()`)).toEqual([['gzip',400,30,330],['gzip',400,0,0]]);
  } finally {host.close();}
});

test('resource and navigation timing minimize Content-Encoding independently of response headers', async () => {
  const encodings = ['GZIP','br','dcb','dcz','deflate','zstd','identity','x-private','br, gzip'];
  const host = new RendererHost({fetch: async url => new Response('abcd', {headers:{
    'content-encoding':encodings[Number(new URL(url).pathname.slice(1))],
  }})});
  try {
    await host.call('loadDocument',{url:'https://page.test/',source:'<!doctype html><body>',
      navigationTiming:{contentEncoding:'x-private'}});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const out = [performance.getEntriesByType('navigation')[0].contentEncoding];
      for (let i=0;i<${encodings.length};i++) {
        const r = await fetch('/'+i);
        await r.text();
        const entry = performance.getEntriesByName(r.url)[0];
        out.push([r.headers.get('content-encoding'),entry.contentEncoding,entry.toJSON().contentEncoding]);
      }
      return out;
    })()`)).toEqual(['@unknown',...['gzip','br','dcb','dcz','deflate','zstd','@unknown','@unknown','multiple']
      .map((value,i)=>[encodings[i],value,value])]);
  } finally {host.close();}
});

test('CORS fetch exposes response details separately from Timing-Allow-Origin', async () => {
  const host = new RendererHost({fetch: async url => {
    const path = new URL(url).pathname;
    const permission = {'/exact':'https://page.test','/wild':'*','/list':'https://a.test, https://page.test',
      '/other':'https://page.test.invalid'}[path];
    return new Response('text',{headers:{'access-control-allow-origin':'*','content-type':'text/plain',
      'content-encoding':'gzip','content-length':'27',...(permission && {'timing-allow-origin':permission})}});
  }});
  try {
    await host.call('loadDocument',{url:'https://page.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const row = allowed => [null,null,200,'text/plain','gzip',allowed,allowed,allowed?4:0,allowed?27:0,allowed?327:0];
    expect(await host.call('evaluate',`(async()=>{
      const out = [];
      for (const name of ['none','exact','wild','list','other']) {
        const r = await fetch('https://other.test/'+name);
        await r.text();
        const e = performance.getEntriesByName(r.url)[0];
        out.push([r.headers.get('timing-allow-origin'),r.headers.get('content-encoding'),
          e.responseStatus,e.contentType,e.contentEncoding,e.requestStart>0,e.responseStart>0,
          e.decodedBodySize,e.encodedBodySize,e.transferSize]);
      }
      return out;
    })()`)).toEqual([false,true,true,true,false].map(row));
  } finally {host.close();}
});

test('streamed redirects time the final same-origin hop and keep cross-origin chains private', async () => {
  const host = new RendererHost({fetch: async url => {
    await Bun.sleep(8);
    const {pathname} = new URL(url);
    const next = {'/first':'/second','/second':'/final','/out':'https://other.test/back','/back':'https://page.test/final'}[pathname];
    const headers = {'access-control-allow-origin':'*'};
    if (next) return new Response(null,{status:302,headers:{...headers,location:next}});
    return new Response('done',{headers:{...headers,'timing-allow-origin':'*'}});
  }});
  try {
    await host.call('loadDocument',{url:'https://page.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      for (const path of ['/first','/out']) await (await fetch(path)).text();
      const [a,b] = performance.getEntriesByType('resource');
      return [a.name,a.responseStatus,a.decodedBodySize,a.redirectStart===a.startTime,
        a.redirectEnd>a.redirectStart,a.fetchStart>=a.redirectEnd,a.requestStart>=a.fetchStart,
        a.responseStart>a.requestStart,a.responseEnd>=a.responseStart,
        b.name,b.redirectStart,b.redirectEnd,b.requestStart,b.responseStart,b.transferSize];
    })()`)).toEqual(['https://page.test/first',200,4,true,true,true,true,true,true,'https://page.test/out',0,0,0,0,0]);
  } finally {host.close();}
});

test('CORS redirect timing requires permission at each hop for its current request origin', async () => {
  const page = 'https://page.test', other = 'https://other.test';
  const host = new RendererHost({fetch: async url => {
    const [route,first,last] = new URL(url).pathname.slice(1);
    const headers = {'access-control-allow-origin':'*','content-type':'text/plain'};
    const permission = {a:'*',p:page,n:'null'}[route === 'd' ? last : first];
    if (permission) headers['timing-allow-origin'] = permission;
    if (route === 'd') return new Response('done',{headers});
    await Bun.sleep(5);
    headers.location = (route === 'r' ? page : other) + '/d' + first + last;
    return new Response(null,{status:302,headers});
  }});
  try {
    await host.call('loadDocument',{url:page+'/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate',`(async()=>{
      const out = [];
      for (const route of ['l--','l-a','l-p','c--','c-a','ca-','caa','cpp','raa','rap','ran','r-a']) {
        const url = (route[0] === 'l' ? 'https://page.test/' : 'https://other.test/') + route;
        const response = await fetch(url);
        await response.text();
        const e = performance.getEntriesByName(url)[0];
        out.push([e.name===url,response.type,e.responseStatus,e.contentType,e.decodedBodySize,
          e.transferSize,e.requestStart>0,e.redirectEnd>0,e.fetchStart>e.startTime]);
      }
      return out;
    })()`);
    expect(result).toEqual([false,true,true,false,false,false,true,true,true,false,true,false].map(allowed =>
      [true,'cors',200,'text/plain',allowed?4:0,allowed?304:0,allowed,allowed,allowed]));
  } finally {host.close();}
});

for(const isolated of [false,true])test('Worker observes its own fetch timings and reports buffer saturation '+(isolated?'on a dedicated thread':'in cooperative mode'),async()=>{
  const host=new RendererHost({timeout:20000,fetch:async url=>{
    const worker=String(url).endsWith('entry.js');
    return new Response(worker?`
      importScripts('lib.js');
      const [script]=performance.getEntriesByType('resource');
      performance.clearResourceTimings();
      performance.setResourceTimingBufferSize(0);
      let observed,full;
      function done(){
        if(!observed||!full)return;
        postMessage([script.name,script.initiatorUrl,observed.name,observed.initiatorUrl,
          observed instanceof PerformanceResourceTiming,observed.decodedBodySize,
          observed.responseStatus,observed.responseEnd>=observed.startTime,
          performance.getEntriesByType('resource').length,full,performance instanceof EventTarget]);
      }
      performance.onresourcetimingbufferfull=e=>{full=e.isTrusted&&e.target===performance;done()};
      new PerformanceObserver(list=>{observed=list.getEntries()[0];done()}).observe({type:'resource'});
      fetch('body').then(r=>r.text());
    `:'1234',{headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body>',
      ...(isolated&&{isolation:{isolated:true,embedder:'require-corp'}})});
    const result=await host.call('evaluate',`new Promise((resolve,reject)=>{
      const w=new Worker('entry.js');
      w.onerror=e=>reject(Error(e.message));
      w.onmessage=e=>{w.terminate();resolve([e.data,performance.getEntriesByType('resource').map(r=>r.name)])};
    })`);
    expect(result).toEqual([['https://timing.test/lib.js','https://timing.test/entry.js',
      'https://timing.test/body','https://timing.test/entry.js',true,4,200,true,0,true,true],['https://timing.test/entry.js']]);
  }finally{await host.close()}
},25000);

test('worker module graph timing separates creator loads from later dynamic imports',async()=>{
  const host=new RendererHost({timeout:20000,fetch:async url=>{
    const source=String(url).endsWith('/entry.js')?`
      import './static.js';
      self.onmessage=async()=>{
        await import('./dynamic.js');
        postMessage(performance.getEntriesByType('resource').map(r=>[r.name,r.initiatorUrl]));
      };`:'export const value=1;';
    return new Response(source,{headers:{'content-type':'text/javascript'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://timing.test/page',source:'<!doctype html><body>'});
    const result=await host.call('evaluate',`new Promise((resolve,reject)=>{
      const w=new Worker('entry.js',{type:'module'});
      w.onerror=e=>reject(Error(e.message));
      w.onmessage=e=>{w.terminate();resolve([e.data,performance.getEntriesByType('resource').map(r=>[r.name,r.initiatorUrl]).sort()])};
      w.postMessage('');
    })`);
    expect(result).toEqual([[['https://timing.test/dynamic.js','https://timing.test/entry.js']],[
      ['https://timing.test/entry.js','https://timing.test/page'],
      ['https://timing.test/static.js','https://timing.test/entry.js']]]);
  }finally{await host.close()}
},25000);

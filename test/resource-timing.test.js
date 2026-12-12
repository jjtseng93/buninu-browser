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

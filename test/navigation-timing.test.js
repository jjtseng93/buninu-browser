import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';
import {readFileSync} from 'node:fs';

test('navigation entry lifecycle, interfaces, iframe realms and private state match Chromium',async()=>{
  const source=readFileSync(new URL('./fixtures/navigation-timing-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/navigation-timing-results.json',import.meta.url),'utf8'));
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'http://127.0.0.1:18643/',contentType:'text/html',source:'<!doctype html><body><script>'+source+'</script>'});
    let result;
    for(let i=0;i<100;i++){
      result=await host.call('evaluate','window.probeResult||null');
      if(result)break;await Bun.sleep(20);
    }
    expect(result?.error).toBeUndefined();
    for(const key of ['early','types','supported','shape','phases','brands','resourceBrand','entryBrand','retained','historyName','blank','frame','foreign','clone','private'])
      expect(result[key]).toEqual(expected[key]);
    const delivered=result.deliveries.flat();
    expect(delivered).toHaveLength(2);
    expect(delivered.every(([same,type])=>same&&type==='navigation')).toBeTrue();
    expect(result.json.entryType).toBe('navigation');
    expect(result.json.loadEventEnd).toBeGreaterThan(0);
    expect(result.json.duration).toBe(result.json.loadEventEnd);
    expect(result.json.responseStatus).toBe(200);
  }finally{host.close();}
},15000);

test('load handlers see an unfinished navigation and observers receive its completed live record',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://navigation.test/',source:`<!doctype html><script>
      window.nav=performance.getEntriesByType('navigation')[0];window.observed=[];
      new PerformanceObserver(list=>observed.push(...list.getEntries().map(e=>[e===nav,e.loadEventEnd>0])))
        .observe({type:'navigation'});
      addEventListener('load',()=>{
        window.inside=[nav.duration,nav.loadEventEnd,nav.loadEventStart>0];
        const until=performance.now()+15;while(performance.now()<until){}
      });
    </script>`});
    await host.call('whenLoaded');
    for(let i=0;i<50&&!await host.call('evaluate','observed.length');i++)await Bun.sleep(10);
    expect(await host.call('evaluate','[inside,observed,nav.loadEventEnd-nav.loadEventStart>=15]'))
      .toEqual([[0,0,true],[[true,true]],true]);
    expect(await host.call('evaluate',`(()=>{
      const ctor=TypeError;window.TypeError=function(){throw Error('replaced')};
      const get=Object.getOwnPropertyDescriptor(PerformanceNavigationTiming.prototype,'type').get;
      let branded=false;try{get.call({})}catch(e){branded=e instanceof ctor}
      PerformanceEntry.prototype.toJSON=()=>{throw Error('public override')};
      PerformanceResourceTiming.prototype.toJSON=()=>{throw Error('public override')};
      const json=nav.toJSON();return [branded,json.entryType,json.type,Object.getPrototypeOf(json)===Object.prototype];
    })()`)).toEqual([true,'navigation','navigate',true]);
  }finally{host.close();}
},15000);

test('controller navigation timing preserves actual response boundaries, redirects, reload and history',async()=>{
  const body='<!doctype html><title>Navigation</title><p>loaded</p>',bytes=new TextEncoder().encode(body);
  const network=new NetworkService({fetch:async url=>{
    await Bun.sleep(15);
    if(url.endsWith('/redirect'))return new Response(null,{status:302,headers:{location:'/first'}});
    if(url.endsWith('/cross'))return new Response(null,{status:302,headers:{location:'https://other.test/final'}});
    return new Response(new ReadableStream({async start(controller){await Bun.sleep(25);controller.enqueue(bytes);controller.close();}}),
      {headers:{'content-type':'text/html;charset=utf-8','content-length':String(bytes.length)}});
  }});
  const browser=await createBrowser({network,spareRenderer:false,waitForRenderer:false});
  const read=async()=>{
    for(let i=0;i<100;i++){
      const value=await browser.context.evaluate(`(()=>{const e=performance.getEntriesByType('navigation')[0];return e?.loadEventEnd?{entry:e.toJSON(),now:performance.now(),origin:performance.timeOrigin,legacy:performance.timing.toJSON(),type:performance.navigation.type}:null})()`);
      if(value)return value;await Bun.sleep(10);
    }
    throw Error('Navigation did not finish');
  };
  try{
    await browser.context.navigate('https://navigation.test/redirect');
    const first=await read(),e=first.entry;
    expect(e.name).toBe('https://navigation.test/first');
    expect(e.redirectCount).toBe(1);expect(e.redirectEnd).toBeGreaterThanOrEqual(10);
    expect(e.fetchStart).toBe(e.redirectEnd);
    expect(first.legacy.fetchStart).toBe(first.legacy.redirectEnd);
    for (const phase of ['domainLookupStart','domainLookupEnd','connectStart','connectEnd'])
      expect(first.legacy[phase]).toBe(first.legacy.fetchStart);
    expect(first.legacy.navigationStart).toBe(Math.floor(first.origin));
    for (const phase of ['domInteractive','domComplete','loadEventStart','loadEventEnd'])
      expect(first.legacy[phase]).toBe(Math.floor(first.origin + e[phase]));
    expect(e.requestStart).toBeGreaterThanOrEqual(e.redirectEnd);
    expect(e.responseStart-e.requestStart).toBeGreaterThanOrEqual(10);
    expect(e.responseEnd-e.responseStart).toBeGreaterThanOrEqual(20);
    expect(e.domInteractive).toBeGreaterThanOrEqual(e.responseEnd);
    expect(first.now).toBeGreaterThanOrEqual(e.loadEventEnd);
    expect([e.encodedBodySize,e.decodedBodySize,e.transferSize,e.responseStatus,e.contentType])
      .toEqual([bytes.length,bytes.length,bytes.length+300,200,'text/html']);
    expect(first.legacy.responseEnd).toBeLessThanOrEqual(first.legacy.domLoading);
    await browser.context.reload();const reload=await read();
    expect(reload.entry.type).toBe('reload');expect(reload.type).toBe(1);expect(reload.origin).toBeGreaterThan(first.origin);
    await browser.context.navigate('https://navigation.test/second');await read();
    await browser.context.goBack();const back=await read();
    expect(back.entry.name).toBe('https://navigation.test/first');expect(back.entry.type).toBe('back_forward');expect(back.type).toBe(2);
    await browser.context.navigate('https://navigation.test/cross');const cross=await read();
    expect(cross.legacy.redirectStart).toBe(0);
    expect(cross.legacy.redirectEnd).toBe(0);
    expect(cross.legacy.fetchStart).toBe(cross.legacy.navigationStart);
    expect([cross.entry.redirectStart,cross.entry.redirectEnd,cross.entry.redirectCount]).toEqual([0,0,0]);
  }finally{browser.close();}
},30000);

test('legacy timing and navigation expose branded live Window interfaces and private snapshots', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><iframe></iframe>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const error = fn => { try { fn(); } catch(e) { return e.name; } };
      const result = [];
      for (const [key,name,field] of [['timing','PerformanceTiming','navigationStart'],['navigation','PerformanceNavigation','type']]) {
        const C = window[name], v = performance[key], p = C.prototype;
        const get = Object.getOwnPropertyDescriptor(p,field).get;
        const other = document.querySelector('iframe').contentWindow.performance[key];
        result.push([v === performance[key], Object.getPrototypeOf(v) === p, Object.prototype.toString.call(v),
          Object.keys(v), Object.isExtensible(v), error(()=>new C()), error(()=>get.call({})),
          error(()=>p.toJSON.call({})),error(()=>structuredClone(v)),get.call(other)===other[field],
          Object.getPrototypeOf(v.toJSON())===Object.prototype]);
      }
      const n = performance.navigation, t = performance.timing, start = t.navigationStart;
      Object.defineProperty(t,'navigationStart',{value:1});
      Object.defineProperty(n,'type',{value:99});
      const descriptor = Object.getOwnPropertyDescriptor(PerformanceNavigation.prototype,'TYPE_RESERVED');
      return [result, n.toJSON(), PerformanceNavigation.TYPE_RESERVED, n.TYPE_RELOAD,
        descriptor.writable,descriptor.configurable,t.toJSON().navigationStart===start,
        performance.measure('since','navigationStart').startTime];
    })()`)).toEqual([['PerformanceTiming','PerformanceNavigation'].map(name=>[
      true,true,'[object '+name+']',[],true,'TypeError','TypeError','TypeError','DataCloneError',true,true]),
      {type:0,redirectCount:0},255,1,false,false,true,0]);
  } finally {host.close();}
});

test('legacy navigation timestamps never round fractional milliseconds into the future', async () => {
  const host = new RendererHost();
  try {
    const base = Date.now() - 500;
    await host.call('loadDocument', {url:'https://timing.test/',source:'<!doctype html><body>',
      navigationTiming:{timeOrigin:base+0.9, requestStart:base+4.8, responseStart:base+6.7, responseEnd:base+9.9}});
    expect(await host.call('evaluate',`(() => {
      const t = performance.timing;
      return [t.navigationStart, t.requestStart, t.responseStart, t.responseEnd,
        performance.measure('response','responseStart').startTime];
    })()`)).toEqual([base,base+4,base+6,base+9,6]);
  } finally {host.close();}
});

test('Performance.toJSON returns fresh page objects with the original Window timing objects', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(() => {
      const p = performance, {timing,navigation,timeOrigin} = p;
      for (const key of ['timeOrigin','timing','navigation']) Object.defineProperty(p,key,{value:null});
      const value = p.toJSON(), serialized = JSON.parse(JSON.stringify(p));
      return [Object.keys(value), Object.getPrototypeOf(value) === Object.prototype, value !== p.toJSON(),
        value.timeOrigin === timeOrigin, value.timing === timing, value.navigation === navigation,
        serialized.navigation, serialized.timing?.navigationStart === timing.navigationStart];
    })()`)).toEqual([['timeOrigin','timing','navigation'],true,true,true,true,true,{type:0,redirectCount:0},true]);
  } finally {host.close();}
});

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

for(const type of ['classic','module'])test(`${type} Worker events share its private coarsened performance clock`,async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://worker-clock.test/',source:'<!doctype html>'});
  await Bun.sleep(30);
  const result=await host.call('evaluate',`new Promise(resolve=>{
   const source=\`onmessage=e=>{
    const before=performance.now(),stamp=new Event('test').timeStamp,after=performance.now();
    const now=performance.now.bind(performance),origin=performance.timeOrigin;
    performance.now=()=>-1;Object.defineProperty(performance,'timeOrigin',{value:0});
    const later=new MessageEvent('message').timeStamp;
    postMessage({before,stamp,after,later,message:e.timeStamp,end:now(),origin});
   }\`;
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type:${JSON.stringify(type)}});
   const parent=performance.timeOrigin;
   worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve({...e.data,parent});};worker.postMessage(1);
  })`);
  expect(result.origin).toBeGreaterThan(result.parent);
  expect(result.message).toBeGreaterThanOrEqual(0);expect(result.message).toBeLessThanOrEqual(result.before);
  expect(result.stamp).toBeGreaterThanOrEqual(result.before);expect(result.stamp).toBeLessThanOrEqual(result.after);
  expect(result.later).toBeGreaterThanOrEqual(result.after);expect(result.later).toBeLessThanOrEqual(result.end);
  for(const value of [result.before,result.stamp,result.after,result.later,result.message,result.end])
   expect(Math.abs(value*10-Math.round(value*10))).toBeLessThan(1e-7);
 }finally{host.close();}
},15000);

for (const type of ['classic','module']) test(`${type} Worker exposes its own user timing constructors and observer`, async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://worker-clock.test/',source:'<!doctype html>'});
    const result = await host.call('evaluate', `new Promise(resolve => {
      const source = \`
        const first = performance.mark('first',{detail:[1]});
        const measure = performance.measure('elapsed','first');
        const standalone = new PerformanceMark('alone');
        let illegal = false;
        try { new PerformanceEntry(); } catch(e) { illegal = e instanceof TypeError; }
        new PerformanceObserver((list,observer) => {
          observer.disconnect();
          const entries = list.getEntries();
          postMessage([performance instanceof Performance, first instanceof PerformanceEntry,
            first instanceof PerformanceMark, measure instanceof PerformanceMeasure,
            standalone instanceof PerformanceEntry, standalone.navigationId, measure.toJSON().navigationId,
            entries instanceof Array, entries.length, entries[0] === first, first.detail instanceof Array,
            list instanceof PerformanceObserverEntryList, illegal, typeof VisibilityStateEntry]);
        }).observe({type:'mark',buffered:true});
      \`;
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker = new Worker(url,{type:${JSON.stringify(type)}});
      worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};
      worker.onerror=e=>{e.preventDefault();worker.terminate();URL.revokeObjectURL(url);resolve(e.message)};
    })`);
    expect(result).toEqual([true,true,true,true,true,0,0,true,1,true,true,true,true,'undefined']);
  } finally { host.close(); }
});

test('Worker timing observer errors stay local and microtasks run before the next observer', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://worker-clock.test/', source:'<!doctype html>'});
    const result = await host.call('evaluate', `new Promise(resolve => {
      const source = \`
        const seen = [];
        for (const invalid of [() => new PerformanceObserverEntryList(), () => new PerformanceObserver(null),
          () => new PerformanceMark('bad', {startTime: Symbol()}),
          () => performance.measure('bad', 'navigationStart'),
          () => {
            performance.mark('navigationStart');
            performance.measure('bad', 'navigationStart');
          }]) {
          try { invalid(); } catch (error) { seen.push(error instanceof TypeError); }
        }
        self.addEventListener('error', event => { event.preventDefault(); seen.push(event.error.message); });
        new PerformanceObserver(function(list, observer) {
          seen.push(this === observer);
          Promise.resolve().then(() => seen.push('microtask'));
          throw new Error('observer failed');
        }).observe({type:'mark'});
        new PerformanceObserver(list => {
          seen.push(list.getEntries()[0].name);
          postMessage(seen);
          close();
        }).observe({type:'mark'});
        performance.mark('worker');
      \`;
      const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker = new Worker(url);
      worker.onmessage = e => { URL.revokeObjectURL(url); resolve([e.data,performance.getEntriesByName('worker').length]); };
      worker.onerror = e => { e.preventDefault(); worker.terminate(); URL.revokeObjectURL(url); resolve(e.message); };
    })`);
    expect(result).toEqual([[true,true,true,true,true,true,'observer failed','microtask','worker'],0]);
  } finally { host.close(); }
});

test('closing a Worker discards queued timing observer delivery', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://worker-clock.test/',source:'<!doctype html>'});
    const result = await host.call('evaluate', `new Promise(resolve => {
      const source = \`
        new PerformanceObserver(() => postMessage('unexpected')).observe({type:'mark'});
        performance.mark('pending');
        postMessage('closing');
        close();
      \`;
      const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker = new Worker(url), seen = [];
      worker.onmessage = e => {
        seen.push(e.data);
        if (e.data === 'closing') setTimeout(() => { URL.revokeObjectURL(url); resolve(seen); }, 50);
      };
      worker.onerror = e => { e.preventDefault(); worker.terminate(); URL.revokeObjectURL(url); resolve(e.message); };
    })`);
    expect(result).toEqual(['closing']);
  } finally { host.close(); }
});

import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('synchronous requests record before send returns and refill a cleared buffer in order',async()=>{
  const host = new RendererHost({fetch:async()=>new Response('sync',{headers:{
    'access-control-allow-origin':'*','content-type':'text/plain','server-timing':'cache;dur=5',
  }})});
  try {
    await host.call('loadDocument',{url:'https://sync.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate',`(async()=>{
      const send = path => {
        const x = new XMLHttpRequest();
        x.open('GET',path,false);
        x.send();
      };
      const entries = () => performance.getEntriesByType('resource');
      const name = () => new URL(entries()[0].name).pathname;
      const events = [];
      performance.setResourceTimingBufferSize(1);
      const flushed = new Promise(resolve=>{
        performance.onresourcetimingbufferfull = event=>{
          events.push([name(),event.isTrusted]);
          performance.clearResourceTimings();
          if (events.length === 2) setTimeout(resolve,0);
        };
      });
      send('/first');
      const first = entries()[0];
      send('/second');
      send('/third');
      const before = name();
      await flushed;
      const last = name();
      performance.clearResourceTimings();
      send('https://other.test/cross');
      const cross = entries()[0];
      return [first.initiatorType,first.responseStatus,first.decodedBodySize,
        first.requestStart<=first.responseStart,first.responseStart<=first.responseEnd,first.serverTiming[0].duration,
        before,events,last,cross.responseStatus,cross.contentType,cross.requestStart,cross.transferSize,cross.serverTiming.length];
    })()`);
    expect(result).toEqual(['xmlhttprequest',200,4,true,true,5,
      '/first',[['/first',true],['/second',true]],'/third',200,'text/plain',0,0,0]);
  } finally { host.close(); }
},22000);

test('worker sync XHR entries are recorded in their own timeline',async()=>{
  const host = new RendererHost({fetch:async()=>new Response('data')});
  try {
    await host.call('loadDocument',{url:'https://sync.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate',`new Promise(resolve=>{
      const source = \`
        const request = new XMLHttpRequest();
        request.open('GET','https://sync.test/worker',false);
        request.send();
        const [entry] = performance.getEntriesByName(request.responseURL);
        postMessage([entry.initiatorType,entry.decodedBodySize,entry.name]);
      \`;
      const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker = new Worker(url);
      worker.onerror = e=>{e.preventDefault();resolve(e.message)};
      worker.onmessage = e=>{
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve([...e.data,performance.getEntriesByName(e.data[2]).length]);
      };
    })`);
    expect(result).toEqual(['xmlhttprequest',4,'https://sync.test/worker',0]);
  } finally { host.close(); }
},22000);

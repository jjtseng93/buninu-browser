import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('navigation confidence is deferred, sampled once and bound to the entry realm', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://nav.test/', source:`<!doctype html><script>
      window.entry = performance.getEntriesByType('navigation')[0];
      window.initialConfidence = entry.confidence;
    </script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const first = entry.confidence, second = entry.confidence;
      const getter = Object.getOwnPropertyDescriptor(PerformanceTimingConfidence.prototype,'value').get;
      let branded = false;
      try { getter.call({}); } catch (e) { branded = e instanceof TypeError; }
      return [initialConfidence, first instanceof PerformanceTimingConfidence, first !== second,
        first.value === second.value, ['high','low'].includes(first.value), first.randomizedTriggerRate >= 0,
        first.randomizedTriggerRate < 1, branded, entry.toJSON().confidence.value === first.value,
        second.toJSON().randomizedTriggerRate === first.randomizedTriggerRate];
    })()`)).toEqual([null,true,true,true,true,true,true,true,true,true]);
  } finally { host.close(); }
},20000);

test('same-origin child redirect phases are exposed only if every hop remained local', async () => {
  const host = new RendererHost({timeout:16000,fetch:async input => {
    const request = new URL(input);
    const location = new Map([
      ['/first','/next'], ['/next','/frame'], ['/cross','https://other.test/through'], ['/through','https://nav.test/frame'],
    ]).get(request.pathname);
    if (location) return new Response(null,{status:302,headers:{location}});
    return new Response('<body>child',{headers:{'Content-Type':'text/html'}});
  }});
  try {
    await host.call('loadDocument',{url:'https://nav.test/',source:`<!doctype html>
      <iframe src="/first"></iframe><iframe src="/cross"></iframe>`});
    await host.call('whenLoaded');
    const frames = await host.call('evaluate',`Array.from(document.querySelectorAll('iframe'), frame => {
      const nav = frame.contentWindow.performance.getEntriesByType('navigation')[0];
      return [nav.name,nav.redirectCount,nav.redirectEnd > 0,nav.redirectEnd <= nav.requestStart];
    })`);
    expect(frames).toEqual([['https://nav.test/frame',2,true,true],['https://nav.test/frame',0,false,true]]);
  } finally { host.close(); }
},21000);

test('only the same-origin replacement observes the previous document unload interval', async () => {
  const host = new RendererHost({timeout:16000});
  const load = async origin => {
    await host.call('loadDocument',{url:origin, navigationTiming:{
      timeOrigin:performance.timeOrigin+performance.now(),
    },source:`<!doctype html><script>
      addEventListener('unload', () => {
        const until = performance.now() + 35;
        while (performance.now() < until) {}
      });
    </script>`});
    await host.call('whenLoaded');
    return host.call('evaluate',`(() => {
      const e = performance.getEntriesByType('navigation')[0], legacy = performance.timing;
      return [e.unloadEventStart > 0, e.unloadEventEnd - e.unloadEventStart >= 34,
        legacy.unloadEventStart > 0, legacy.unloadEventEnd - legacy.unloadEventStart >= 34];
    })()`);
  };
  try {
    expect(await load('https://nav.test/')).toEqual([false,false,false,false]);
    expect(await load('https://nav.test/second')).toEqual([true,true,true,true]);
    expect(await load('https://other.test/')).toEqual([false,false,false,false]);
  } finally { host.close(); }
},25000);

import {supportsFrameCheckpoint} from "../lib/renderer/animation-frames.js";
import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createLongTaskTiming} from '../lib/renderer/long-task-timing.js';

test('long tasks include microtasks and support buffered observer delivery outside the public timeline', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) return 'unsupported';
      let start;
      const entry = await new Promise(resolve => {
        const observer = new PerformanceObserver(list => {
          const record = list.getEntriesByName('self','longtask').find(e => e.startTime <= start && e.startTime + e.duration >= start + 60);
          if (record) { observer.disconnect(); resolve(record); }
        });
        observer.observe({type:'longtask'});
        setTimeout(() => {
          start = performance.now();
          while (performance.now() - start < 30) {}
          queueMicrotask(() => { while (performance.now() - start < 65) {} });
        },0);
      });
      const late = await new Promise(resolve => {
        const observer = new PerformanceObserver(list => { observer.disconnect(); resolve(list.getEntries().includes(entry)); });
        observer.observe({type:'longtask', buffered:true});
      });
      const a = entry.attribution[0];
      return [
        entry instanceof PerformanceLongTaskTiming, entry instanceof PerformanceEntry,
        Number.isInteger(entry.duration), entry.duration >= 64, late,
        entry.attribution === entry.attribution, Object.isFrozen(entry.attribution),
        entry.attribution instanceof Array, entry.toJSON().attribution[0] === a,
        a instanceof TaskAttributionTiming, a instanceof PerformanceEntry,
        entry.navigationId === performance.getEntriesByType('navigation')[0].navigationId &&
          a.navigationId === entry.navigationId && a.toJSON().navigationId === entry.navigationId, a.toJSON(),
        performance.getEntriesByType('longtask').length, performance.getEntries().includes(entry),
      ];
    })()`);
    expect(result).toEqual([true,true,true,true,true,true,true,true,true,true,true,true,{
      id:expect.any(Number), name:'unknown', entryType:'taskattribution', startTime:0, duration:0, navigationId:expect.any(Number),
      containerType:'window', containerSrc:'', containerId:'', containerName:'',
    },0,false]);
  } finally { host.close(); }
},15000);

test('long task history is capped independently of live observations', () => {
  const data = new WeakMap(), seen = [];
  const timing = createLongTaskTiming(class {}, data, {relative:t=>t}, entry => seen.push(entry),
    () => ({TypeError,ArrayPrototype:Array.prototype}));
  timing.record(0,50);
  expect(seen).toHaveLength(0);
  for (let i=0; i<201; i++) timing.record(i*100, i*100+51.7);
  expect(seen).toHaveLength(201);
  expect(timing.buffer).toHaveLength(200);
  expect(timing.buffer.at(-1)).toBe(seen[199]);
  expect(data.get(seen[0]).duration).toBe(51);
  const read = Object.getOwnPropertyDescriptor(timing.TaskAttributionTiming.prototype,'containerType').get;
  expect(() => read.call(seen[0])).toThrow(TypeError);
});

test.skipIf(!supportsFrameCheckpoint())('a rendering opportunity reports a single long task spanning animation callbacks and their microtasks', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `new Promise(resolve => {
      let start, end;
      const entries = [];
      const observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
      observer.observe({type:'longtask'});
      function work(ms) {
        const until = performance.now() + ms;
        while (performance.now() < until) {}
      }
      requestAnimationFrame(() => {
        start = performance.now();
        work(55);
        queueMicrotask(() => work(15));
      });
      requestAnimationFrame(() => {
        work(55);
        end = performance.now();
        setTimeout(() => {
          entries.push(...observer.takeRecords());
          observer.disconnect();
          const frames = entries.filter(e => e.startTime < end && e.startTime + e.duration > start);
          resolve([frames.length, frames[0]?.startTime <= start, frames[0]?.duration >= 124]);
        }, 20);
      });
    })`);
    expect(result).toEqual([1,true,true]);
  } finally { host.close(); }
},15000);

test.skipIf(!supportsFrameCheckpoint())('PerformanceObserver delivery reports one long task across callbacks and their microtasks', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `new Promise(resolve => {
      let start, end;
      const events = [], tasks = [];
      const long = new PerformanceObserver(list => tasks.push(...list.getEntries()));
      long.observe({type:'longtask'});
      for (let i = 0; i < 2; i++) {
        const observer = new PerformanceObserver(() => {
          observer.disconnect();
          events.push(i);
          const t = performance.now();
          if (!i) start = t;
          while (performance.now() - t < 35) {}
          queueMicrotask(() => events.push('m' + i));
          if (i) {
            end = performance.now();
            setTimeout(() => {
              tasks.push(...long.takeRecords());
              long.disconnect();
              const batch = tasks.filter(e => e.startTime < end && e.startTime + e.duration > start);
              resolve([events, batch.length, batch[0]?.startTime <= start, batch[0]?.duration >= 69]);
            }, 20);
          }
        });
        observer.observe({type:'mark'});
      }
      performance.mark('begin');
    })`);
    expect(result).toEqual([[0,'m0',1,'m1'],1,true,true]);
  } finally { host.close(); }
},15000);

test('a same-origin child task carries its embedding element into the parent timeline', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.id = 'work';
      frame.name = 'child';
      const start = performance.now();
      const observer = new PerformanceObserver(list => {
        const task = list.getEntriesByName('same-origin-descendant')[0];
        if (!task) return;
        observer.disconnect();
        const [item] = task.attribution;
        frame.id = 'changed';
        frame.remove();
        resolve([task.startTime >= start, task.duration >= 50, item instanceof TaskAttributionTiming,
          item.containerType, item.toJSON().containerId, item.containerName, item.containerSrc]);
      });
      observer.observe({type:'longtask'});
      frame.srcdoc = '<!doctype html><script>const start = performance.now(); while (performance.now() < start + 65) {}</script>';
      document.body.appendChild(frame);
    })`);
    expect(result).toEqual([true,true,true,'iframe','work','child','']);
  } finally { host.close(); }
}, 25000);

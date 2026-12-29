import {expect, test} from 'bun:test';
import {createNavigationTiming} from '../lib/renderer/performance-navigation.js';
import {parseServerTiming} from '../lib/renderer/server-timing.js';

test('Server-Timing collects metrics, quoted pairs and the first occurrence of a parameter', () => {
  const header = ' origin ; Desc="db; query, \\"items\\"" ; duR=3.5;dur=8, ' +
    'cache;dur="1e2";extra="a, b";desc=hit extra, origin;desc;desc=other;dur=invalid;dur=3, edge';
  expect(parseServerTiming(header)).toEqual([
    {name:'origin',duration:3.5,description:'db; query, "items"'},
    {name:'cache',duration:100,description:'hit'},
    {name:'origin',duration:0,description:''},
    {name:'edge',duration:0,description:''},
  ]);
  expect(parseServerTiming(', =, ;dur=2, ,bad; desc="unterminated')).toEqual([
    {name:'bad',duration:0,description:''},
  ]);
});

test('only timing-allowed responses expose frozen server metrics in the receiving timeline', () => {
  const options = {
    PerformanceEntry:class { toJSON() { return {}; } }, entryData:new WeakMap(),
    clock:{relative:value=>value, timeOrigin:0}, global:()=>({TypeError, ArrayPrototype:Array.prototype, ObjectPrototype:Object.prototype}),
    marks:{}, url:'https://timing.test/', metadata:{serverTiming:'nav;dur=1;desc="first byte"'},
  };
  const api = createNavigationTiming(options);
  const [metric] = api.entry.serverTiming;
  expect(metric).toBeInstanceOf(api.PerformanceServerTiming);
  expect(metric.toJSON()).toEqual({name:'nav', duration:1, description:'first byte'});
  expect(api.entry.toJSON().serverTiming[0]).toBe(metric);
  expect(api.resourceEntry({started:1, end:3, serverTiming:'denied;dur=1'}).serverTiming).toHaveLength(0);
  const worker = createNavigationTiming({...options,marks:null});
  const visible = worker.resourceEntry({started:1, end:3, serverTiming:'hit', allowed:true}).serverTiming;
  expect(Object.isFrozen(visible)).toBe(true);
  expect(visible[0]).toBeInstanceOf(worker.PerformanceServerTiming);
  expect(visible[0].name).toBe('hit');
  const read = Object.getOwnPropertyDescriptor(worker.PerformanceServerTiming.prototype, 'duration').get;
  expect(read.call(metric)).toBe(1);
  expect(() => read.call({})).toThrow(TypeError);
  expect(() => new worker.PerformanceServerTiming()).toThrow(TypeError);
});

test('eager images inserted by scripts delay load and frame documents get their own response metrics', async () => {
  const {RendererHost} = await import('../lib/renderer/host.js');
  const host = new RendererHost({timeout:18000, fetch:async input => {
    const url = new URL(input);
    if (url.pathname === '/frame') return new Response('<body>child', {headers:{
      'Content-Type':'text/html', 'Server-Timing':'child;dur=2, render;desc="start"',
    }});
    await Bun.sleep(90);
    return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', {headers:{
      'Content-Type':'image/svg+xml', 'Server-Timing':'img;dur=1',
      ...(url.pathname === '/allowed' ? {'Timing-Allow-Origin':'*'} : {}),
    }});
  }});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:`<!doctype html><body>
      <iframe src="/frame"></iframe>
      <script>
        for (const path of ['denied','allowed']) {
          const image = new Image();
          image.src = 'https://images.test/' + path;
          document.body.appendChild(image);
        }
        addEventListener('load', () => {
          window.images = [...document.images].map(image =>
            [image.complete,performance.getEntriesByName(image.src)[0]?.serverTiming.length]);
          window.metrics = document.querySelector('iframe').contentWindow.performance
            .getEntriesByType('navigation')[0].serverTiming.map(m => m.name);
        });
      </script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','[window.images,window.metrics]')).toEqual([
      [[true,0],[true,1]],['child','render'],
    ]);
  } finally { host.close(); }
},22000);

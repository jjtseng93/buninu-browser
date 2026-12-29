import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createLongAnimationFrameTiming} from '../lib/renderer/long-animation-frame-timing.js';

function timeline() {
  const entries = [], live = [], drops = [];
  const timing = createLongAnimationFrameTiming({
    PerformanceEntry:class {}, entryData:new WeakMap(), clock:{relative:t=>t},
    paint:{
      times:(paintTime,presentationTime)=>({paintTime,presentationTime,startTime:presentationTime}),
      publish:(entry,send)=>send(entry),
    },
    record:entry=>entries.push(entry), notify:entry=>live.push(entry), countDrop:type=>drops.push(type),
    global:()=>({TypeError,ArrayPrototype:Array.prototype}), visible:()=>true, renderingPending:()=>true,
  });
  return {timing, entries, live, drops};
}

test('frame blocking time charges rendering to the longest task and excludes gaps', () => {
  const {timing,entries} = timeline();
  timing.beginTask(10);
  timing.endTask(10,80);
  timing.beginTask(90);
  timing.input({type:'pointermove',timeStamp:85});
  timing.input({type:'click',timeStamp:110});
  timing.endTask(90,150);
  timing.beginFrame(165);
  timing.styleStart(182);
  timing.period('style',183,193);
  timing.period('layout',195,201);
  timing.present({raster:205,presented:210});
  timing.endFrame(215);
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry.startTime).toBe(10);
  expect(entry.duration).toBe(195);
  expect(entry.renderStart).toBe(165);
  expect(entry.styleAndLayoutStart).toBe(182);
  expect(entry.firstUIEventTimestamp).toBe(85);
  expect(entry.styleDuration).toBe(10);
  expect(entry.layoutDuration).toBe(6);
  expect(entry.paintTime).toBe(205);
  expect(entry.presentationTime).toBe(210);
  expect(entry.blockingDuration).toBe(70);
  expect(Object.isFrozen(entry.scripts)).toBe(true);
  const read = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(entry),'duration').get;
  expect(()=>read.call({})).toThrow(TypeError);
});

test('the frame buffer caps public entries while live observers continue to receive frames', () => {
  const {timing,entries,live,drops} = timeline();
  for (let i=0; i<201; i++) {
    timing.beginFrame(100*i);
    timing.endFrame(100*i+60);
  }
  expect(entries).toHaveLength(200);
  expect(live).toHaveLength(1);
  expect(live[0].startTime).toBe(20000);
  expect(drops).toEqual(['long-animation-frame']);
});

test('a frame exposes the top-level animation callback and its forced reflow', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:'<!doctype html><body><button>Test</button>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `new Promise(resolve => {
      const observer = new PerformanceObserver(entries => {
        const frame = entries.getEntries().find(e => e.scripts.some(s => s.sourceFunctionName === 'resize'));
        if (!frame) return;
        observer.disconnect();
        const script = frame.scripts.find(s => s.sourceFunctionName === 'resize');
        resolve([
          frame instanceof PerformanceLongAnimationFrameTiming, frame instanceof PerformanceEntry,
          script instanceof PerformanceScriptTiming, script instanceof PerformanceEntry,
          performance.getEntriesByType('long-animation-frame').includes(frame),
          performance.getEntriesByType('script').length,
          script.invokerType, script.invoker, script.duration >= 60,
          script.sourceURL, script.window === window, script.windowAttribution,
          script.forcedLayoutDuration > 0, script.forcedStyleAndLayoutDuration >= script.forcedLayoutDuration,
          frame.renderStart <= script.startTime, frame.styleAndLayoutStart >= script.startTime + script.duration - 0.01,
          Object.isFrozen(frame.scripts), frame.scripts === frame.scripts, frame.scripts instanceof Array,
          'window' in script.toJSON(), JSON.parse(JSON.stringify(frame)).scripts.length === frame.scripts.length,
        ]);
      });
      observer.observe({type:'long-animation-frame'});
      requestAnimationFrame(function resize() {
        document.body.style.width = '180px';
        void document.body.offsetWidth;
        const start = performance.now();
        while (performance.now() - start < 65) {}
      });
    })`);
    expect(result).toEqual([true,true,true,true,true,0,'user-callback','FrameRequestCallback',true,
      'https://timing.test/',true,'self',true,true,true,true,true,true,true,false,true]);
  } finally { host.close(); }
},20000);

test('source attribution follows bound functions without reading page properties or disclosing opaque code', async () => {
  const {createScriptAttribution} = await import('../lib/renderer/script-timing-attribution.js');
  const {registerBoundFunction} = await import('../lib/renderer/callback-realm.js');
  const data = createScriptAttribution(null, () => null);
  const script = {filename:'https://source.test/feature.js',muted:false};
  const external = {filename:'https://remote.test/redirect',muted:true};
  const handler = function handle() {};
  const opaque = function secret() {};
  const bind = fn => registerBoundFunction(fn.bind(null),fn);
  const bound = bind(bind(handler));
  const foreign = bind(bind(opaque));
  data.capture(handler,script);
  data.capture(opaque,external);
  data.remember(script,'\n  ' + handler.toString());
  const location = data.source('user-callback',script,bound);
  expect(location).toEqual({sourceURL:script.filename,sourceFunctionName:'handle',
    sourceCharPosition:3,sourceLine:2,sourceColumn:3});
  expect(data.source('user-callback',script,foreign)).toEqual({sourceURL:external.filename,sourceFunctionName:'',
    sourceCharPosition:-1,sourceLine:-1,sourceColumn:-1});
  expect(data.source('classic-script',{filename:'data:text/javascript,alert(1)'}).sourceURL).toBe('data:');
  let touched = false;
  Object.defineProperty(handler,'name',{get() { touched = true; }});
  data.source('user-callback',script,bound);
  data.source('user-callback',script,new Proxy(handler,{getOwnPropertyDescriptor() { touched = true; }}));
  expect(touched).toBe(false);
});

test('window attribution follows frame ancestry and releases a detached window', async () => {
  const {createScriptAttribution} = await import('../lib/renderer/script-timing-attribution.js');
  let connected = true;
  const frame = parent => {
    const window = {};
    return {origin:()=>'https://timing.test',parent:()=>parent,container:()=>parent && {isConnected:connected},
      global:()=>window,top:()=>parent ? parent.top() : root,closed:()=>false};
  };
  const root = frame(null), child = frame(root), sibling = frame(root);
  const descendant = createScriptAttribution(root,h=>h.global()).attribution(child);
  const data = createScriptAttribution(child,h=>h.global());
  expect(descendant.windowAttribution).toBe('descendant');
  expect(descendant.window()).toBe(child.global());
  expect(data.attribution(root).windowAttribution).toBe('ancestor');
  expect(data.attribution(sibling).windowAttribution).toBe('same-page');
  connected = false;
  expect(descendant.window()).toBeNull();
  expect(data.attribution(sibling).windowAttribution).toBe('other');
});

test('module bodies are timed after linking and exclude suspended top-level await', async () => {
  const host = new RendererHost({timeout:16000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/',source:`<!doctype html><body>
      <script type="module">
        const start = performance.now();
        while (performance.now() < start + 65) {}
        await new Promise(resolve => setTimeout(resolve, 150));
        window.resumed = performance.now();
      </script>`});
    await host.call('whenLoaded');
    const result = await host.call('evaluate',`(async () => {
      const script = await new Promise(resolve => {
        const observer = new PerformanceObserver(list => {
          const script = list.getEntries().flatMap(frame => frame.scripts).find(s=>s.invokerType === "module-script");
          if (script) { observer.disconnect(); resolve(script); }
        });
        observer.observe({type:'long-animation-frame', buffered:true});
      });
      return [script.sourceURL, script.sourceCharPosition, script.duration >= 60,
        script.startTime + script.duration < window.resumed];
    })()`);
    expect(result).toEqual(['https://timing.test/',0,true,true]);
  } finally { host.close(); }
},20000);

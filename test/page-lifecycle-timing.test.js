import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('initial tab visibility and subsequent changes reach the timeline before visibilitychange', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>', tabHidden:true});
    await host.call('whenLoaded');
    const evaluate = source => host.call('evaluate', source);
    expect(await evaluate(`(() => {
      window.log = [];
      window.observer = new PerformanceObserver(list => log.push(...list.getEntries().map(e => e.name)));
      observer.observe({type:'visibility-state', buffered:true});
      window.changes = [];
      document.onvisibilitychange = () => changes.push([document.visibilityState,
        performance.getEntriesByType('visibility-state').at(-1).name]);
      const entry = performance.getEntriesByType('visibility-state')[0];
      return [entry.name, entry.startTime, entry.duration, entry instanceof VisibilityStateEntry];
    })()`)).toEqual(['hidden',0,0,true]);
    await host.call('setTabVisible', true);
    await host.call('setTabVisible', true);
    await host.call('setTabVisible', false);
    expect(await evaluate(`[changes, [...log, ...observer.takeRecords().map(e => e.name)]]`))
      .toEqual([[['visible','visible'],['hidden','hidden']],['hidden','visible','hidden']]);
  } finally { host.close(); }
}, 20000);

test('restoring a cached page starts a new navigation id and records pageshow timing', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const evaluate = source => host.call('evaluate', source);
    await evaluate(`window.initial = performance.mark('start'); window.log = [];
      window.onpageshow = event => {if (event.persisted) log.push(performance.mark('show').navigationId)}; void 0`);
    expect(await host.call('freezeForHistory')).toBe(true);
    expect(await host.call('restoreFromHistory', 1)).toBe(true);
    expect(await evaluate(`(() => {
      const entry = performance.getEntriesByType('back-forward-cache-restoration')[0];
      const late = new PerformanceObserver(() => {});
      late.observe({type:'back-forward-cache-restoration', buffered:true});
      const json = entry.toJSON();
      return [entry instanceof BackForwardCacheRestoration, entry.navigationId !== initial.navigationId,
        entry.navigationId === log[0], entry.startTime <= json.pageshowEventStart,
        json.pageshowEventStart <= json.pageshowEventEnd, json.pageshowEventEnd <= performance.now(),
        late.takeRecords()[0] === entry, performance.getEntriesByType('visibility-state').map(e => e.name)];
    })()`)).toEqual([true,true,true,true,true,true,true,['visible','hidden','visible']]);
  } finally { host.close(); }
}, 20000);

test('detaching a frame dispatches a last visibilitychange on the hidden document', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      const frame = document.createElement('iframe');
      const loaded = new Promise(resolve => frame.onload = resolve);
      frame.srcdoc = '<!doctype html><body>';
      document.body.appendChild(frame);
      await loaded;
      const doc = frame.contentDocument, child = frame.contentWindow, changes = [];
      child.addEventListener('pagehide', () => changes.push('pagehide'));
      doc.onvisibilitychange = event => changes.push([event.bubbles, doc.visibilityState]);
      frame.remove();
      return changes;
    })()`);
    expect(result).toEqual(['pagehide',[true,'hidden']]);
  } finally { host.close(); }
}, 20000);

test('a script-closing auxiliary window can report final visibility to its opener', async () => {
  const host = new RendererHost({timeout:15000, fetch:async () => new Response(`<!doctype html><script>
    const seen = [];
    onbeforeunload = () => { seen.push("beforeunload"); };
    onpagehide = () => seen.push("pagehide");
    addEventListener("visibilitychange", e => {
      seen.push(e.target === document, e.bubbles, document.visibilityState);
      opener.postMessage(seen, "*");
    });
    onload = () => opener.postMessage("loaded", "*");
  </script>`, {headers:{'content-type':'text/html'}})});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html>'});
    const result = await host.call('evaluate', `new Promise(resolve => {
      const popup = open("https://other.test/child");
      onmessage = event => {
        if (event.data === "loaded") popup.close();
        else resolve([event.source === popup, popup.closed, ...event.data]);
      };
    })`);
    expect(result).toEqual([true,true,'beforeunload','pagehide',true,true,'hidden']);
  } finally { host.close(); }
}, 25000);

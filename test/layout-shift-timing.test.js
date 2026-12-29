import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createLayoutShiftTiming, rectUnionArea} from '../lib/renderer/layout-shift-timing.js';

test('layout shift union counts each point once with nested and disjoint rectangles', () => {
  const rects = [
    {x:2, y:1, width:5, height:4}, {x:4, y:2, width:6, height:4},
    {x:4, y:2, width:1, height:2}, {x:11, y:2, width:1, height:1},
  ];
  expect(rectUnionArea(rects)).toBe(20 + 24 - 9 + 1);
  expect(rectUnionArea(rects.reverse())).toBe(36);
});

test('layout shifts use clipped paint geometry and distinguish scrolling, transforms and recent input', () => {
  const entries = [], clock = {now:() => now};
  let now = 0;
  const timing = createLayoutShiftTiming({
    PerformanceEntry:class {}, entryData:new WeakMap(), queueEntry:e => entries.push(e), clock,
    global:() => ({TypeError, ArrayPrototype:Array.prototype}), readOnlyRect:r => r,
  });
  const tree = {nodesById:new Map([[1, {type:'image'}]])};
  const viewport = {x:0, y:0, width:100, height:100};
  function present(local, y, hidden = false) {
    const rect = {x:0, y, width:80, height:20};
    timing.frame({tree, viewport, list:{hits:[{rect, localRect:{...rect, y:local}, nodeId:1,
      clipRect:{x:0, y:0, width:50, height:100}, transparent:hidden}]}});
    now += 10;
  }
  present(0, 0);
  present(0, 10);
  present(5, 10);
  present(6, 11);
  expect(entries).toHaveLength(0);
  timing.input({type:'keydown'});
  present(16, 21);
  expect(entries[0].value).toBe(50 * 30 / 10000 * 0.1);
  expect(entries[0].hadRecentInput).toBe(true);
  expect(entries[0].lastInputTime).toBe(40);
  now += 600;
  present(26, 31, true);
  present(36, 41);
  expect(entries).toHaveLength(1);
  timing.input({type:'pointerdown', pointerType:'touch', pointerId:1});
  present(46, 51);
  expect(entries).toHaveLength(1);
  timing.input({type:'pointercancel', pointerId:1});
  expect(entries[1].hadRecentInput).toBe(false);
  expect(entries[1].lastInputTime).toBe(40);
});

test('layout shift sources keep immutable rectangles, hide removed nodes, and replay only to observers', async () => {
  const host = new RendererHost({timeout:12000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:`<!doctype html>
      <style>body{margin:0} #box{position:relative;background:green;width:200px;height:100px}</style>
      <div id=box></div>`});
    await host.call('whenLoaded');
    const data = await host.call('evaluate', `(async () => {
      const target = document.querySelector('#box');
      const observe = buffered => new Promise(resolve => {
        const observer = new PerformanceObserver(list => {
          observer.disconnect();
          resolve(list.getEntriesByType('layout-shift')[0]);
        });
        observer.observe({type:'layout-shift', buffered});
      });
      const first = observe(false);
      target.style.top = '50px';
      const entry = await first, late = await observe(true);
      const [source] = entry.sources, json = entry.toJSON();
      const result = [
        entry === late, entry instanceof LayoutShift, entry instanceof PerformanceEntry,
        entry.value === 200 * 150 / (innerHeight * innerWidth) * (50 / Math.max(innerHeight, innerWidth)),
        entry.sources instanceof Array, Object.isFrozen(entry.sources), source instanceof LayoutShiftAttribution,
        source.node === target, source.previousRect instanceof DOMRectReadOnly,
        source.previousRect.y, source.currentRect.y, entry.hadRecentInput, entry.lastInputTime,
        json.value === entry.value, json.name, json.duration, performance.getEntries().includes(entry),
      ];
      target.remove();
      result.push(source.node === null);
      return result;
    })()`);
    expect(data).toEqual([true,true,true,true,true,true,true,true,true,0,50,false,0,true,'',0,false,true]);
  } finally { host.close(); }
}, 20000);

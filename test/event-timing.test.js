import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createEventTiming} from '../lib/renderer/event-timing.js';

test('pointer timing preserves the press frame while resolving release or cancellation', () => {
  let now = 20;
  const clock = {relative:time => time, now:() => now};
  const entryData = new WeakMap(), seen = [], first = [], buffered = [];
  class PerformanceEntry {
    get duration() { return entryData.get(this).duration; }
    get name() { return entryData.get(this).name; }
  }
  const timing = createEventTiming({
    PerformanceEntry, clock, entryData, active:() => true, requestFrame:() => {},
    queueEntry:entry => buffered.push(entry), notify:entry => seen.push(entry), record:entry => first.push(entry),
  });
  function send(type, duration, pointerId = 1) {
    const data = timing.begin({type, pointerId, timeStamp:now});
    now += duration;
    timing.end(data, null);
    timing.frame();
  }
  send('pointerdown', 42);
  expect(seen).toHaveLength(0);
  send('pointercancel', 1);
  expect(seen[0].interactionId).toBe(0);
  expect(first).toHaveLength(0);
  send('pointerdown', 50);
  now += 500;
  send('pointerup', 27);
  send('click', 125);
  expect(first[0].duration).toBe(48);
  expect(first[0].name).toBe('pointerdown');
  expect(first[0].interactionId).toBeGreaterThan(0);
  expect(seen[1].interactionId).toBe(first[0].interactionId);
  expect(seen[2].interactionId).toBe(first[0].interactionId);
  expect(buffered[0].interactionId).toBe(first[0].interactionId);
  expect(buffered[0].duration).toBe(128);
  expect(timing.interactionCount()).toBe(1);
});

test('EventCounts is a live read-only map and only trusted input enters Event Timing', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://events.test/',
      source:'<!doctype html><button id="go" style="width:150px;height:70px">Click</button>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(() => {
      const counts = performance.eventCounts;
      window.iter = counts.entries();
      window.btn = document.querySelector('button');
      btn.click();
      btn.dispatchEvent(new PointerEvent('pointerdown'));
      window.result = new Promise(resolve => {
        const observer = new PerformanceObserver(list => {
          const entry = list.getEntriesByName('pointerdown', 'event')[0];
          if (entry) { observer.disconnect(); resolve(entry); }
        });
        observer.observe({type:'event', durationThreshold:20});
      });
      btn.addEventListener('pointerdown', event => {
        window.began = event.timeStamp;
        const start = performance.now();
        while (performance.now() < start + 40) {}
      });
      return [counts instanceof EventCounts, counts === performance.eventCounts,
        counts.has('click'), counts.get('click'), counts.get('pointerdown'), typeof counts.set];
    })()`)).toEqual([true,true,true,0,0,'undefined']);
    await host.call('click', 25, 20);
    const result = await host.call('evaluate', `(async () => {
      const entry = await result;
      const first = performance.getEntriesByType('first-input')[0];
      const values = new Map(iter);
      const fields = [
        values.get('click'), values.get('pointerdown'), values.get('pointerup'),
        performance.interactionCount, entry instanceof PerformanceEventTiming,
        entry.startTime === began, entry.processingStart >= entry.startTime,
        entry.processingEnd >= entry.processingStart + 39, entry.duration % 8, entry.cancelable,
        entry.interactionId > 0, first.interactionId === entry.interactionId,
        first.duration === entry.duration, performance.getEntriesByType('event').length,
        entry.target === btn, entry.targetSelector, 'target' in entry.toJSON(),
      ];
      btn.remove();
      fields.push(entry.target, entry.targetSelector);
      return fields;
    })()`);
    expect(result).toEqual([1,1,1,1,true,true,true,true,0,true,true,true,true,0,true,'BUTTON#go',false,null,'BUTTON#go']);
  } finally { host.close(); }
}, 25000);

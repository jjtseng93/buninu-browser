import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('PerformanceObserver keeps its registration mode and replaces only valid type lists', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(() => {
      const a = {type:'mark'}, b = {entryTypes:['mark']};
      function check(...steps) {
        const o = new PerformanceObserver(() => {});
        try {
          for (const step of steps) step ? o.observe(step) : o.disconnect();
          return 'ok';
        } catch (e) { return [e.name, e instanceof TypeError || e instanceof DOMException]; }
        finally { o.disconnect(); }
      }
      const records = [[], ['unknown'], ['measure']].map(entryTypes => {
        const o = new PerformanceObserver(() => {});
        o.observe(b);
        performance.mark('before');
        o.observe({entryTypes});
        performance.mark('after');
        const names = o.takeRecords().map(e => e.name);
        o.disconnect();
        return names;
      });
      return [check({}), check({...a,...b}), check(a,b), check(b,a), check(a,null,b),
        check({type:'unknown'},b), check({entryTypes:[]},a), check(a,{type:'measure'}), records];
    })()`);
    const invalid = ['InvalidModificationError', true];
    expect(result).toEqual([['TypeError',true], ['TypeError',true], invalid, invalid, invalid,
      invalid, invalid, 'ok', [['before','after'], ['before','after'], ['before']]]);
  } finally { host.close(); }
});

test('PerformanceObserver reports dropped entries once per registration and checkpoints between callbacks', async () => {
  const host = new RendererHost({timeout:10000, fetch:async () => new Response('ok')});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      performance.setResourceTimingBufferSize(0);
      await (await fetch('/one')).text();
      const log = [];
      return new Promise(resolve => {
        const p = new PerformanceObserver(function(list, observer, options) {
          const name = list.getEntries()[0].name;
          log.push([name, arguments.length, options?.droppedEntriesCount ?? -1,
            Object.getPrototypeOf(options ?? []) === Object.prototype]);
          if (name === 'first') queueMicrotask(() => log.push('micro'));
          if (name === 'second') {
            observer.observe({type:'resource'});
            performance.mark('third');
          }
          if (name === 'third') { observer.disconnect(); resolve(log); }
        });
        const q = new PerformanceObserver((list, observer) => {
          log.push('measure');
          observer.disconnect();
          performance.mark('second');
        });
        p.observe({type:'mark'});
        q.observe({type:'measure'});
        performance.mark('first');
        performance.measure('measurement');
      });
    })()`);
    expect(result).toEqual([['first',3,0,true], 'micro', 'measure', ['second',3,-1,true], ['third',3,1,true]]);
  } finally { host.close(); }
});

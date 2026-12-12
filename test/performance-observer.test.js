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

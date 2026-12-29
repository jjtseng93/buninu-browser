import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('a trusted click attributes deferred content to the first URL change and its interaction', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/page',source:`<!doctype html>
      <button style="width:200px;height:40px">Open</button><main></main>
      <script>
        window.seen = [];
        new PerformanceObserver(list=>seen.push(...list.getEntries())).observe({
          entryTypes:['interaction-contentful-paint','soft-navigation']
        });
        document.querySelector('button').addEventListener('click', () => {
          history.pushState(null,'','/next');
          history.replaceState(null,'','/renamed');
          setTimeout(() => {
            document.querySelector('main').innerHTML = '<h2 id="headline">Page title</h2>';
          }, 0);
        });
      </script>`});
    await host.call('whenLoaded');
    await host.call('evaluate',`document.querySelector('button').click()`);
    await Bun.sleep(120);
    expect(await host.call('evaluate','seen.length')).toBe(0);
    await host.call('click',25,20);
    const result = await host.call('evaluate',`(async () => {
      const deadline = performance.now() + 3000;
      while (seen.length < 2 && performance.now() < deadline)
        await new Promise(resolve=>setTimeout(resolve,25));
      const nav = seen.find(e=>e.entryType === 'soft-navigation');
      const paint = seen.find(e=>e.entryType === 'interaction-contentful-paint');
      if (!nav || !paint) return seen.map(e=>e.entryType);
      const lcp = paint.largestContentfulPaint;
      return [nav instanceof PerformanceSoftNavigation, paint instanceof InteractionContentfulPaint,
        lcp instanceof LargestContentfulPaint, nav.name, nav.navigationType, nav.interactionId > 0,
        nav.interactionId === paint.interactionId, nav.paintTime === lcp.paintTime,
        nav.duration > 0, nav.navigationId !== performance.getEntriesByType('navigation')[0].navigationId,
        nav.getLargestInteractionContentfulPaint() === paint, lcp.id, lcp.element === document.querySelector('h2'),
        lcp.size > 0, JSON.parse(JSON.stringify(paint)).largestContentfulPaint.id, nav.toJSON().navigationType];
    })()`);
    expect(result).toEqual([true,true,true,'https://timing.test/next','push',true,true,true,true,true,true,
      'headline',true,true,'headline','push']);
  } finally { host.close(); }
},21000);

test('an overlapping interaction does not cancel an earlier pending paint', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/page',source:`<!doctype html>
      <button style="width:200px;height:40px">Advance</button>
      <p><input id="value" type="button" value="Before"></p>
      <main id="next"></main>
      <script>
        window.seen = [];
        new PerformanceObserver(list=>seen.push(...list.getEntries())).observe({
          type:'interaction-contentful-paint'
        });
        let release;
        const gate = new Promise(resolve => release = resolve);
        const button = document.querySelector('button');
        button.addEventListener('click', async () => {
          history.pushState(null,'','/first');
          button.addEventListener('click', () => {
            history.pushState(null,'','/second');
            document.querySelector('main').textContent = 'Second update';
            release();
          }, {once:true});
          await gate;
          document.querySelector('input').value = 'Delayed first update';
        }, {once:true});
      </script>`});
    await host.call('whenLoaded');
    await host.call('click',25,20);
    await host.call('click',25,20);
    const result = await host.call('evaluate',`(async () => {
      const deadline = performance.now() + 3000;
      while (seen.length < 2 && performance.now() < deadline)
        await new Promise(resolve=>setTimeout(resolve,25));
      const nav = performance.getEntriesByType('soft-navigation');
      return [seen.map(e=>e.largestContentfulPaint.id).sort(), new Set(seen.map(e=>e.interactionId)).size,
        nav.map(e=>e.name), nav[0]?.getLargestInteractionContentfulPaint().largestContentfulPaint.id];
    })()`);
    expect(result).toEqual([['next','value'], 2, ['https://timing.test/second'], 'next']);
  } finally { host.close(); }
},21000);

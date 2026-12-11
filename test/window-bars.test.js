import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Window bars match Chromium descriptors, brands, replacements, frames and worker exposure', async () => {
  const source = readFileSync(new URL('./fixtures/window-bars-cases.js', import.meta.url), 'utf8');
  const expected = JSON.parse(readFileSync(new URL('./fixtures/window-bars-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://window-bars.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (result) { expect(result).toEqual(expected); return; }
      await Bun.sleep(20);
    }
    throw Error('Window bars fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('host mode resets replaced Window bars on navigation', async () => {
  const host = new RendererHost({args:['--dangerously-allow-host-js']});
  try {
    for (const url of ['https://window-bars.test/one', 'http://window-bars.test/two']) {
      await host.call('loadDocument', {url, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const b=menubar,d=Object.getOwnPropertyDescriptor(window,'menubar');
        const result=[b.visible,b instanceof BarProp,typeof d.get,typeof d.set];
        window.menubar=19;
        return [...result,menubar,d.get.call(window)===b];
      })()`)).toEqual([true,true,'function','function',19,true]);
    }
  } finally { host.close(); }
}, 15000);

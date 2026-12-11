import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('TextEncoder matches Chromium result ownership, borrowed operations and captured intrinsics', async () => {
  const source = readFileSync(new URL('./fixtures/text-encoder-realm-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/text-encoder-realm-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://encoder-realms.test/', source:'<!doctype html><meta charset="utf-8"><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('TextEncoder realm fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('TextEncoder result prototypes remain mutable and isolated across navigations', async () => {
  const host = new RendererHost();
  try {
    for (const path of ['first', 'next']) {
      await host.call('loadDocument', {url:'https://encoder-realms.test/'+path, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const e=new TextEncoder(),a=e.encode('a'),r=e.encodeInto('b',a);
        const clean=[a.encoderMarker,a.buffer.encoderMarker,r.encoderMarker].every(v=>v===undefined);
        Object.getPrototypeOf(a).encoderMarker='typed';
        Object.getPrototypeOf(a.buffer).encoderMarker='buffer';
        Object.getPrototypeOf(r).encoderMarker='record';
        const b=e.encode('b'),s=e.encodeInto('c',b);
        return [clean,b.encoderMarker,b.buffer.encoderMarker,s.encoderMarker,b[0]];
      })()`)).toEqual([true,'typed','buffer','record',99]);
    }
  } finally { host.close(); }
}, 15000);

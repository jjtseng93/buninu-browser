import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Location ancestor origins preserve snapshots, frame order, interface realms and lifetime', async () => {
  const source = readFileSync(new URL('./fixtures/location-ancestor-origins-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/location-ancestor-origins-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://ancestor-origins.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 300; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      // Keep the raw Chromium oracle, including existing platform differences.
      // The cross-origin Window facade has no Location yet; WorkerLocation's
      // interface brand is also separate work. Neither grants document access.
      const separate = new Set(['index-writes', 'cross-origin-get', 'cross-origin-borrow', 'worker-exposure']);
      expect(result.filter(row => !separate.has(row.name))).toEqual(oracle.filter(row => !separate.has(row.name)));
      const value = name => result.find(row => row.name === name).value;
      // Preserve Web IDL readonly indexed-property rejection. This Chromium
      // build instead returns true for Reflect writes but ignores the values.
      expect(value('index-writes')).toEqual([false,false,false,false,false,true,['self']]);
      expect(value('worker-exposure').slice(0,2)).toEqual(['undefined',false]);
      return;
    }
    throw Error('Ancestor origins fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('snapshots use authoritative ancestor origins despite author replacements', async () => {
  const host = new RendererHost();
  try {
    for (const url of ['https://ancestor-origins.test/first', 'http://ancestor-origins.test/next']) {
      await host.call('loadDocument', {url, source:'<!doctype html><body>'});
      expect(await host.call('evaluate', `(()=>{
        const list=location.ancestorOrigins, origin=location.origin;
        window.parent={location:{origin:'author'}};
        location.origin='author';
        const f=document.createElement('iframe');document.body.appendChild(f);
        const child=f.contentWindow.location, kept=child.ancestorOrigins;
        const values=[...kept];f.remove();
        return [list.length,list===location.ancestorOrigins,values[0]===origin,
          kept.length,child.ancestorOrigins.length,kept===child.ancestorOrigins];
      })()`)).toEqual([0,true,true,1,0,false]);
    }
  } finally { host.close(); }
}, 15000);

test('host mode creates unforgeable ancestor origins on each navigation', async () => {
  const host = new RendererHost({args:['--dangerously-allow-host-js']});
  try {
    for (const url of ['https://ancestor-origins.test/one', 'http://ancestor-origins.test/two']) {
      await host.call('loadDocument', {url, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const a=location.ancestorOrigins,d=Object.getOwnPropertyDescriptor(location,'ancestorOrigins');
        return [a.length,a===location.ancestorOrigins,a instanceof DOMStringList,
          d.enumerable,d.configurable,Reflect.set(location,'ancestorOrigins','author')];
      })()`)).toEqual([0,true,true,true,false,false]);
    }
  } finally { host.close(); }
}, 15000);

test.todo('cross-origin Window exposes a restricted Location with SecurityError access checks');
test.todo('WorkerLocation exposes its own interface prototype and brand');

import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('platform promises match Chromium identity, reaction order and borrowed operation realms', async () => {
  const source = readFileSync(new URL('./fixtures/platform-promise-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/platform-promise-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://platform-promises.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('Platform promise fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('clipboard string conversion rejects before consuming activation or reaching the host', async () => {
  const copies = [];
  const host = new RendererHost({clipboardWrite:async text => { copies.push(text); }});
  try {
    await host.call('resize',400,200,1);
    await host.call('loadDocument', {url:'https://platform-promises.test/', source:`<!doctype html><body style="margin:0">
      <button style="width:200px;height:60px">Copy</button><script>
      document.querySelector('button').onclick=async()=>{
        const rows=[],reason={},hints=[];
        for(const value of [Symbol(),{[Symbol.toPrimitive](){return Symbol()}},{[Symbol.toPrimitive](){return {}}}]) {
          const p=navigator.clipboard.writeText(value);
          rows.push([Object.getPrototypeOf(p)===Promise.prototype,
            await p.catch(e=>Object.getPrototypeOf(e)===TypeError.prototype)]);
        }
        rows.push(await navigator.clipboard.writeText({toString(){throw reason}}).catch(e=>e===reason));
        const p=navigator.clipboard.writeText({[Symbol.toPrimitive](hint){hints.push(hint);return 'converted';}});
        rows.push(Object.getPrototypeOf(p)===Promise.prototype);
        await p;rows.push(hints);window.probeResult=rows;
      };</script>`});
    await host.call('whenLoaded');
    await host.call('click',30,25);
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate','window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual([[true,true],[true,true],[true,true],true,true,['string']]);
      expect(copies).toEqual(['converted']);
      return;
    }
    throw Error('Clipboard conversion fixture did not finish');
  } finally { host.close(); }
}, 15000);

import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('offset dimensions match Chromium under transforms, overrides, layout changes and foreign receivers', async () => {
  const source = readFileSync(new URL('./fixtures/offset-dimensions-cases.js', import.meta.url), 'utf8');
  const expected = JSON.parse(readFileSync(new URL('./fixtures/offset-dimensions-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://offset-dimensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    expect(await host.call('evaluate', 'window.probeResult')).toEqual(expected);
  } finally { host.close(); }
}, 15000);

test('offset dimensions stay untransformed while client rectangles reflect the transform', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://offset-dimensions.test/', source:'<!doctype html><div style="width:40px;height:20px;padding:3px;border:2px solid;transform:scale(2,3)"></div>'});
    expect(await host.call('evaluate', `(()=>{
      const e=document.querySelector('div'),r=e.getBoundingClientRect();
      return [e.offsetWidth,e.offsetHeight,r.width,r.height,e.clientWidth,e.clientHeight];
    })()`)).toEqual([50,30,100,90,46,26]);
  } finally { host.close(); }
}, 10000);

import {expect, test} from 'bun:test';
import {fontXHeight} from '../lib/renderer/font-size-metrics.js';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

const bytes = await Bun.file(new URL('../usr/share/fonts/Roboto-Regular.ttf',import.meta.url)).bytes();

test('design x-height uses a bounded font view and ignores unavailable tables', () => {
  const copy = new Uint8Array(bytes.length+8);
  copy.set(bytes,4);
  const view = copy.subarray(4,bytes.length+4);
  expect(fontXHeight(view)).toBe(1082/2048);
  expect(fontXHeight(view.slice(0,14))).toBeNull();
  expect(fontXHeight(view.slice(0,500))).toBeNull();
  new DataView(view.buffer,view.byteOffset).setUint32(0,0x774f4646);
  expect(fontXHeight(view)).toBeNull();
});

test('loaded CSS fonts update fractional ex units only when the face covers x', async () => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const renderer = await createPageRenderer({pageFetch:()=>response});
  try {
    const source = `<style>
      @font-face {font-family:Custom;src:url(/font.ttf)}
      @font-face {font-family:Limited;src:url(/font.ttf);unicode-range:U+0041}
      div {font:16px Custom,serif;width:10ex}
      #other {font-family:Limited,serif}
    </style><div>Ax</div><div id=other>A</div>`;
    await renderer.loadDocument({url:'https://font.test/',status:200,contentType:'text/html',source});
    const widths = () => renderer.inspect('div').map(item=>item.style.width);
    const before = widths();
    finish({status:200,body:bytes});
    await renderer.whenLoaded();
    const after = widths();
    expect(after[0]).toBeCloseTo(160*1082/2048,2);
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  } finally { renderer.dispose(); }
},15000);

import {expect, test} from 'bun:test';
import {fontXHeight,fontTableMetrics} from '../lib/renderer/font-size-metrics.js';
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

test('horizontal BASE levels use design units and reject offsets outside the table view',()=>{
  // Two tags with DFLT coordinates, using a non-zero byte offset in a larger backing store.
  const data=new DataView(new ArrayBuffer(204),8,160);
  const u=(at,value)=>data.setUint16(at,value), tag=(at,name)=>data.setUint32(at,
    [...name].reduce((n,c)=>n*256+c.charCodeAt(0),0));
  data.setUint32(0,0x10000); u(4,2);
  tag(12,'head'); data.setUint32(20,44); data.setUint32(24,20); u(62,1000);
  tag(28,'BASE'); data.setUint32(36,64); data.setUint32(40,52);
  u(64,1); u(68,8); u(72,4); u(74,14); u(76,2);
  tag(78,'hang'); tag(82,'ideo'); u(86,1); tag(88,'DFLT'); u(92,8);
  u(94,6); u(100,0); u(102,2); u(104,8); u(106,12);
  u(108,1); u(110,600); u(112,1); u(114,-125);
  expect(fontTableMetrics(data).baselines).toEqual({hanging:.6,ideographic:-.125});
  u(92,42);
  expect(fontTableMetrics(data).baselines).toBeUndefined();
  u(92,8); data.setUint32(40,42);
  expect(fontTableMetrics(data).baselines).toBeUndefined();
});

import {test, expect} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

async function pixels(renderer, source) {
  await renderer.loadDocument({url:'https://opacity.test/',contentType:'text/html',source});
  await renderer.whenLoaded();
  return (await renderer.screenshot({format:'rgba'})).pixels.slice();
}

test('narrow opacity groups retain the same pixels as full layers at fractional scale', async () => {
  const r=await createPageRenderer({});
  try {
    for(const scale of [1,1.25,1.7,2]) {
      r.resize(260,180,scale);
      const source=transform=>`<style>
        body{margin:0;background:linear-gradient(72deg,#ebc,#657)}
        div{position:absolute;opacity:.37;transform:${transform};background:#8114}
        i{position:absolute;background:#175d;top:0;left:4px;width:34px;height:2px}
        .bar{left:20.5px;top:155.4px;height:1.5px;width:221.5px}
        .rail{top:-2px;left:209.75px;width:1.2px;height:182px}
        .group{left:192px;top:101px;height:1px;width:24px}
      </style><div class="bar"></div><div class="rail"></div><div class="group"><i></i></div>`;
      // An identity transform takes the conservative unbounded layer path.
      const full=await pixels(r,source('rotate(0deg)'));
      const bounded=await pixels(r,source('none'));
      expect(Bun.deepEquals(bounded,full)).toBe(true);
      const background=await pixels(r,source('none')+'<style>div{display:none}</style>');
      expect(Bun.deepEquals(bounded,background)).toBe(false);
    }
  } finally { r.dispose(); }
},30000);


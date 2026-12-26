import assert from 'node:assert/strict';
import { createPageRenderer, loadGraphics } from '../../lib/renderer/page-renderer.js';
import { LayoutEngine } from '../../lib/layout/text-layout.js';

const original = LayoutEngine.prototype.layout;
let layouts = 0;
LayoutEngine.prototype.layout = function(...args) { layouts++; return original.apply(this, args); };
let paintLists = 0;
const renderer = await createPageRenderer({trace(message) {
  if (message === 'building display list') paintLists++;
}});
const { CanvasKit: kit } = await loadGraphics();
const geometry = `Array.from(document.querySelectorAll('[data-check]'), e => {
  const r=e.getBoundingClientRect(); return [e.id,r.x,r.y,r.width,r.height];
})`;
const pixels = async () => {
  const encoded = await renderer.screenshot();
  const image = kit.MakeImageFromEncoded(Buffer.from(encoded, 'base64'));
  try {
    return image.readPixels(0, 0, { width: 320, height: 240, colorType: kit.ColorType.RGBA_8888,
      alphaType: kit.AlphaType.Unpremul, colorSpace: kit.ColorSpace.SRGB });
  } finally { image.delete(); }
};

try {
  renderer.setScripting('host');
  renderer.resize(320, 240, 1);
  await renderer.loadDocument({ url: 'https://repaint.test/', contentType: 'text/html', status: 200,
    source: `<!doctype html><style>
      body { margin:0; background:white; color:#123 }
      #box { position:relative; z-index:2; width:140px; height:76px; overflow:hidden }
      #nested { opacity:.5; background:#ffd; border:1px solid currentColor }
      #behind { position:absolute; z-index:-1; left:5px; top:5px; background:#58a }
      #above { position:absolute; z-index:3; left:30px; top:25px; background:#f80 }
      #gradient { width:160px; background-image:linear-gradient(red,blue); background-clip:text; font-size:22px }
      #wrap { width:100px } #decorated { background:#eee }
      td { padding:3%; border:1px solid currentColor }
    </style><div id="box" data-check>text <span id="nested" data-check>nested</span>
      <span id="behind" data-check>behind</span><span id="above" data-check>above</span></div>
    <div id="gradient" data-check>Gradient text</div>
    <div id="wrap" data-check><span id="decorated" data-check>several wrapped words</span> <span id="plain" data-check>plain</span></div>
    <table style="width:180px"><tr><td id="cell" data-check>table</td><td>other</td></tr></table>` });
  await renderer.whenLoaded();
  await pixels();

  for (const [id, property, value, expectedLayouts] of [
    ['box', 'opacity', '.45', 0], ['box', 'opacity', '0', 0], ['box', 'opacity', '1', 0],
    ['box', 'backgroundColor', '#ade', 0], ['decorated', 'backgroundColor', '#fea', 0],
    ['cell', 'backgroundColor', '#def', 0],
    // Crossing 1 adds/removes a stacking context; intermediate alpha values
    // retain both geometry and layer ownership.
    ['gradient', 'opacity', '.6', 1], ['gradient', 'opacity', '.3', 0], ['gradient', 'opacity', '1', 1],
    ['gradient', 'backgroundSize', '40px 20px', 0],
    ['plain', 'backgroundColor', '#fbc', 1], ['plain', 'backgroundColor', 'transparent', 1],
    ['box', 'color', '#a30', 1], ['box', 'width', '150px', 1],
  ]) {
    const before = layouts;
    const retainedGeometry = await renderer.evaluate(`(() => {
      document.getElementById(${JSON.stringify(id)}).style[${JSON.stringify(property)}]=${JSON.stringify(value)};
      return ${geometry};
    })()`);
    const label = `${id}.${property}=${value}`;
    assert.equal(layouts - before, expectedLayouts, `${label}: layout calls while reading geometry`);
    const retainedPixels = await pixels();
    // Viewport invalidation forces a complete style/layout pass. Restore the
    // original viewport before comparing every measured rect and raster pixel.
    renderer.resize(321, 240, 1);
    renderer.resize(320, 240, 1);
    assert.deepEqual(await renderer.evaluate(geometry), retainedGeometry, `${label}: geometry`);
    assert.deepEqual(await pixels(), retainedPixels, `${label}: pixels`);
  }
  const beforeClients = paintLists;
  const clients = await renderer.evaluate(`(() => {
    const box = document.getElementById('box'), values = [];
    for (let w = 95; w < 107; w++) {
      box.style.width = w + 'px';
      values.push(box.clientWidth);
    }
    return values;
  })()`);
  assert.deepEqual(clients, Array.from({length:12}, (_, i) => clients[0]+i));
  assert.ok(paintLists-beforeClients <= 1, 'client measurements coalesce deferred paint lists: '+(paintLists-beforeClients));
  const beforeRects = paintLists;
  const widths = await renderer.evaluate(`(() => {
    const box = document.getElementById('box'), widths = [];
    for (let w = 80; w < 92; w++) {
      box.style.width = w + 'px';
      widths.push(box.getBoundingClientRect().width);
    }
    return widths;
  })()`);
  assert.deepEqual(widths, Array.from({length:12}, (_, i) => 80+i));
  assert.ok(paintLists-beforeRects <= 1, 'ordinary rect reads coalesce deferred paint lists');
  const beforeComputed = paintLists;
  const computedWidths = await renderer.evaluate(`(() => {
    const box = document.getElementById('box'), widths = [];
    for (let w = 80; w < 92; w++) {
      box.style.width = w + 'px';
      widths.push(getComputedStyle(box).width);
    }
    return widths;
  })()`);
  assert.deepEqual(computedWidths, widths.map(w => w + 'px'));
  assert.ok(paintLists-beforeComputed <= 1, 'computed widths coalesce deferred paint lists');
  const scaled = await renderer.evaluate(`(() => {
    const box = document.getElementById('box');
    box.parentElement.style.transform = 'scale(2)';
    return box.getBoundingClientRect().width;
  })()`);
  assert.equal(scaled, 182, 'ancestor transform participates after deferred reads');

  await renderer.loadDocument({url:'https://root.test/',contentType:'text/html',source:
    '<!doctype html><style>html{width:600px;height:800px}body{margin:0;width:50%;height:25%}</style><body>'});
  await renderer.whenLoaded();
  const sizes = `(() => {
    const root=document.documentElement, rect=root.getBoundingClientRect(), body=document.body.getBoundingClientRect();
    return [root.clientWidth,root.clientHeight,rect.width,rect.height,root.scrollWidth,root.scrollHeight,body.width,body.height];
  })()`;
  const initial = [320,240,600,800,600,800,300,200];
  assert.deepEqual(await renderer.evaluate(sizes),initial);
  const beforeRoot = layouts;
  assert.deepEqual(await renderer.evaluate(`document.documentElement.style.backgroundColor='red'; ${sizes}`),initial);
  assert.equal(layouts,beforeRoot,'paint-only HTML changes retain body layout');
  assert.deepEqual(await renderer.evaluate(`document.documentElement.style.width='700px'; ${sizes}`),
    [320,240,700,800,700,800,350,200]);
  assert.equal(layouts,beforeRoot+1,'HTML containing block changes invalidate retained body geometry');
} finally {
  renderer.dispose();
  LayoutEngine.prototype.layout = original;
}

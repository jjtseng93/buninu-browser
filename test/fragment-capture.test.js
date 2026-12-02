import {expect, test} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

test('a fragment capture paints its new viewport before asynchronous fragment events settle', async () => {
  const r = await createPageRenderer({});
  try {
    r.setScripting('host');
    r.resize(400,300);
    await r.loadDocument({url:'https://fragment.test/',contentType:'text/html',source:
      '<style>body{margin:0}section{height:1000px;background:linear-gradient(red,blue)}</style><a href="#target">go</a><section></section><h2 id="target">Target</h2><section></section>'});
    await r.whenLoaded();
    await r.click(10,9);
    const immediate = (await r.screenshot({format:'rgba'})).pixels;
    const offset = r.scrollOffset();
    expect(offset.y).toBeGreaterThan(900);
    await r.evaluate(`const marker=document.createElement('div');marker.id='marker';marker.style.cssText='position:fixed;left:30px;top:30px;width:14px;height:14px;background:red';document.documentElement.appendChild(marker)`);
    await r.screenshot({format:'rgba'});
    expect(r.scrollOffset()).toEqual(offset);
    await r.evaluate('document.getElementById("marker").remove()');
    const settled = (await r.screenshot({format:'rgba'})).pixels;
    expect(r.scrollOffset()).toEqual(offset);
    expect(Bun.deepEquals(immediate,settled)).toBe(true);
  } finally { r.dispose(); }
});

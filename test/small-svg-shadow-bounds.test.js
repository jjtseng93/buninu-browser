import {expect, test} from 'bun:test';
import {createPageRenderer, loadGraphics} from '../lib/renderer/page-renderer.js';

test('single SVG shadows in fixed and nested groups preserve full-layer pixels', async () => {
  const {CanvasKit} = await loadGraphics();
  const proto = CanvasKit.ImageFilter.prototype;
  const original = proto.getOutputBounds;
  const renderer = await createPageRenderer({});
  try {
    for (const scale of [1, 1.25, 2]) {
      renderer.resize(400, 300, scale);
      const frames = [];
      for (const bounded of [false, true]) {
        let clips = 0;
        proto.getOutputBounds = function(input) {
          clips++;
          return bounded ? original.call(this, input) : [0, 0, 2000, 2000];
        };
        await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source:`
          <style>body{margin:0;background:#efd}section{position:fixed;left:192.5px;top:146.5px;opacity:.8}
          svg{overflow:hidden;filter:drop-shadow(-2px 1px 1px #0009)}</style>
          <section><svg width="19" height="19"><circle cx="10" cy="10" r="12" fill="red"/></svg></section>`});
        await renderer.whenLoaded();
        frames.push((await renderer.screenshot({format:'rgba'})).pixels);
        expect(clips).toBeGreaterThan(0);
      }
      expect(Bun.deepEquals(...frames)).toBe(true);
    }
  } finally { proto.getOutputBounds = original; renderer.dispose(); }
});

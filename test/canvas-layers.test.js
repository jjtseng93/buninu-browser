import {afterEach, beforeAll, expect, test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {canvasContext, canvasResource, disposeDocumentCanvases, encodeCanvas,
  observeDocumentCanvases, resetCanvas, setCanvasKit, takeCanvasBitmap} from '../lib/renderer/canvas-2d.js';

let kit;
const documents = [];
beforeAll(async () => {
  kit = await CanvasKitInit({wasmBinary: await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm', import.meta.url)).arrayBuffer()});
  setCanvasKit(kit);
});
afterEach(() => {for (const document of documents.splice(0)) disposeDocumentCanvases(document);});
function setup(width = 8, height = 4) {
  const ownerDocument = {};
  documents.push(ownerDocument);
  const node = {width, height, ownerDocument, tagName: 'CANVAS'};
  return {node, ctx: canvasContext(node, '2d', {canvas: node, resolveImage: source => canvasResource(source)})};
}
const pixel = (ctx, x = 0, y = 0) => [...ctx.getImageData(x, y, 1, 1).data];
const error = (fn) => {try {fn(); return null;} catch (e) {return e.name;}};
const displayPixel = (node, x = 0, y = 0) => [...canvasResource(node, true).image.readPixels(x, y, {
  width: 1, height: 1, colorType: kit.ColorType.RGBA_8888, alphaType: kit.AlphaType.Unpremul, colorSpace: kit.ColorSpace.SRGB,
})];

test('layers apply group alpha once after overlapping drawing commands', () => {
  const {ctx} = setup();
  ctx.globalAlpha = 0.5;
  ctx.beginLayer();
  expect(ctx.globalAlpha).toBe(1);
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 5, 4);
  ctx.fillStyle = 'blue'; ctx.fillRect(3, 0, 5, 4);
  ctx.endLayer();
  expect(pixel(ctx, 1)).toEqual([255, 0, 0, 128]);
  expect(pixel(ctx, 4)).toEqual([0, 0, 255, 128]);
  expect(pixel(ctx, 7)).toEqual([0, 0, 255, 128]);
  expect(ctx.globalAlpha).toBe(0.5);
});

test('nested layers restore group and ordinary saved drawing states independently', () => {
  const {ctx} = setup();
  ctx.fillStyle = 'red';
  ctx.globalAlpha = 0.5;
  ctx.beginLayer();
  ctx.save(); ctx.translate(2, 0); ctx.fillStyle = 'blue'; ctx.restore();
  ctx.fillRect(0, 0, 2, 4);
  ctx.globalAlpha = 0.5;
  ctx.beginLayer();
  ctx.fillStyle = 'lime'; ctx.fillRect(4, 0, 4, 4);
  ctx.endLayer();
  expect(ctx.globalAlpha).toBe(0.5);
  expect(ctx.fillStyle).toBe('#ff0000');
  ctx.endLayer();
  expect(pixel(ctx)).toEqual([255, 0, 0, 128]);
  expect(pixel(ctx, 6)).toEqual([0, 255, 0, 64]);
  expect(pixel(ctx, 3)).toEqual([0, 0, 0, 0]);
});

test('layers retain ancestor clipping, restore transforms, and do not restore the current path', () => {
  const {ctx} = setup(8, 8);
  ctx.beginPath(); ctx.rect(0, 0, 4, 8); ctx.clip();
  ctx.translate(1, 0);
  ctx.beginPath();
  ctx.beginLayer();
  ctx.translate(1, 0);
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 8, 4);
  ctx.moveTo(0, 4); ctx.lineTo(0, 8); ctx.lineTo(2, 8); ctx.closePath();
  ctx.endLayer();
  expect(ctx.getTransform().e).toBe(1);
  ctx.fillStyle = 'blue'; ctx.fill();
  expect(pixel(ctx, 2, 1)).toEqual([255, 0, 0, 255]);
  expect(pixel(ctx, 4, 1)).toEqual([0, 0, 0, 0]);
  expect(pixel(ctx, 2, 7)[2]).toBe(255);
});

test('restore and endLayer cannot cross the wrong state-stack boundary', () => {
  const {ctx} = setup();
  expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
  ctx.save();
  expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
  ctx.beginLayer();
  expect(error(() => ctx.restore())).toBe('InvalidStateError');
  ctx.save();
  expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
  ctx.restore();
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 1, 1);
  ctx.endLayer(); ctx.restore(); ctx.restore();
  expect(pixel(ctx)).toEqual([255, 0, 0, 255]);
  expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
});

test('reset and bitmap resize discard nested open layers and all saved state', () => {
  for (const reset of [ctx => ctx.reset(), (ctx, node) => {node.width++; resetCanvas(node);}]) {
    const {ctx, node} = setup();
    const begin = ctx.beginLayer, end = ctx.endLayer;
    ctx.save(); ctx.globalAlpha = 0.3; ctx.beginLayer();
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 8, 4);
    ctx.save(); ctx.beginLayer(); ctx.translate(2, 0); ctx.fillRect(0, 0, 8, 4);
    reset(ctx, node);
    expect(pixel(ctx)).toEqual([0, 0, 0, 0]);
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.getTransform().isIdentity).toBe(true);
    expect(error(end)).toBe('InvalidStateError');
    ctx.restore();
    begin(); ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 1, 1); end();
    expect(pixel(ctx)).toEqual([0, 0, 255, 255]);
  }
});

test('open layers reject pixel reads, writes, exports, transfers and use as an image source', () => {
  const {ctx, node} = setup();
  const dest = setup().ctx;
  const data = ctx.createImageData(1, 1);
  ctx.beginLayer();
  expect(error(() => ctx.getImageData())).toBe('TypeError');
  expect(error(() => ctx.getImageData(0, 0, 0, 0))).toBe('InvalidStateError');
  for (const operation of [
    () => ctx.getImageData(0, 0, 1, 1),
    () => ctx.putImageData(data, 0, 0),
    () => ctx.putImageData(data, 0, 0, 0, 0, 1, 1),
    () => encodeCanvas(node),
    () => takeCanvasBitmap(node),
    () => canvasResource(node),
    () => dest.drawImage(node, 0, 0),
    () => dest.createPattern(node, 'repeat'),
  ]) expect(error(operation)).toBe('InvalidStateError');
  ctx.endLayer();
  expect(error(() => dest.drawImage(node, 0, 0))).toBe(null);
  expect(error(() => encodeCanvas(node))).toBe(null);
});

test('open layer drawing does not change the displayed root bitmap or request useless repaints', () => {
  const {ctx, node} = setup();
  ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 8, 4);
  let changes = 0;
  observeDocumentCanvases(node.ownerDocument, () => changes++);
  const original = canvasResource(node, true);
  ctx.beginLayer();
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 8, 4);
  ctx.beginLayer(); ctx.fillRect(0, 0, 1, 1); ctx.endLayer();
  expect(changes).toBe(0);
  expect(canvasResource(node, true)).toBe(original);
  expect(displayPixel(node)).toEqual([0, 0, 255, 255]);
  ctx.endLayer();
  expect(changes).toBe(1);
  expect(displayPixel(node)).toEqual([255, 0, 0, 255]);
});

test('copy and destination-in layer compositing includes transparent untouched pixels', () => {
  for (const mode of ['copy', 'destination-in']) {
    const {ctx} = setup();
    ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 8, 4);
    ctx.globalCompositeOperation = mode;
    ctx.beginLayer();
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 2, 4);
    ctx.endLayer();
    expect(pixel(ctx, 1)).toEqual(mode === 'copy' ? [255, 0, 0, 255] : [0, 0, 255, 255]);
    expect(pixel(ctx, 7)).toEqual([0, 0, 0, 0]);
    expect(ctx.globalCompositeOperation).toBe(mode);
  }
});

test('layer styles preserve mutable gradient identity across save and restore', () => {
  const {ctx} = setup();
  const gradient = ctx.createLinearGradient(0, 0, 8, 0);
  gradient.addColorStop(0, 'red');
  ctx.fillStyle = gradient;
  ctx.beginLayer();
  ctx.fillStyle = 'blue';
  gradient.addColorStop(1, 'red');
  ctx.endLayer();
  expect(ctx.fillStyle).toBe(gradient);
  ctx.fillRect(0, 0, 8, 4);
  expect(pixel(ctx, 4)).toEqual([255, 0, 0, 255]);
});

test('invalid layer option dictionary does not mutate the stack or drawing state', () => {
  const {ctx} = setup();
  ctx.globalAlpha = 0.5;
  for (const options of ['', 0, true, Symbol('x')]) {
    expect(error(() => ctx.beginLayer(options))).toBe('TypeError');
    expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
    expect(ctx.globalAlpha).toBe(0.5);
  }
  for (const options of [undefined, null, {}, []]) {ctx.beginLayer(options); ctx.endLayer();}
});

test('group shadow applies alpha before combining foreground and shadow in device pixels', () => {
  const {ctx} = setup(16, 4);
  ctx.scale(2, 1);
  ctx.globalAlpha = 0.5;
  ctx.shadowColor = 'blue'; ctx.shadowOffsetX = 2;
  ctx.beginLayer();
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 2, 4);
  ctx.endLayer();
  expect(pixel(ctx, 1)).toEqual([255, 0, 0, 128]);
  const overlap = pixel(ctx, 3);
  expect(overlap[0]).toBeCloseTo(170, -1);
  expect(overlap[2]).toBeCloseTo(85, -1);
  expect(overlap[3]).toBe(192);
  expect(pixel(ctx, 5)).toEqual([0, 0, 255, 128]);
  expect(pixel(ctx, 7)).toEqual([0, 0, 0, 0]);
  expect(ctx.getTransform().a).toBe(2);
  expect(ctx.shadowOffsetX).toBe(2);
});

test('layer shadows and foreground blend independently for non-associative composite operations', () => {
  for (const mode of ['xor', 'multiply', 'source-in', 'destination-in', 'source-over', 'source-atop', 'destination-out']) {
    const {ctx} = setup(8, 4), reference = setup(8, 4).ctx;
    for (const target of [ctx, reference]) {
      target.fillStyle = 'rgba(128,128,128,0.8)'; target.fillRect(0, 0, 8, 4);
      target.globalAlpha = 0.5; target.globalCompositeOperation = mode;
    }
    ctx.shadowColor = 'blue'; ctx.shadowOffsetX = 2;
    ctx.beginLayer(); ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 4, 4); ctx.endLayer();
    const shadow = setup(8, 4), foreground = setup(8, 4);
    shadow.ctx.fillStyle = 'blue'; shadow.ctx.fillRect(2, 0, 4, 4);
    foreground.ctx.fillStyle = 'red'; foreground.ctx.fillRect(0, 0, 4, 4);
    // Full-sized images include transparent pixels in Porter-Duff operations.
    reference.drawImage(shadow.node, 0, 0);
    reference.drawImage(foreground.node, 0, 0);
    for (const x of [1, 3, 5, 7]) {
      const actual = pixel(ctx, x), expected = pixel(reference, x);
      for (let channel = 0; channel < 4; channel++)
        expect(Math.abs(actual[channel] - expected[channel])).toBeLessThanOrEqual(2);
    }
  }
});

test('picture-backed nested layers preserve parent clips and reset without replaying them', () => {
  const {ctx, node} = setup(8, 8);
  ctx.beginPath(); ctx.rect(0, 0, 4, 8); ctx.clip();
  ctx.globalCompositeOperation = 'xor'; ctx.shadowOffsetX = 1; ctx.shadowColor = 'blue';
  ctx.beginLayer();
  ctx.translate(1, 0); ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 8, 4);
  ctx.globalCompositeOperation = 'multiply'; ctx.shadowOffsetY = 1; ctx.shadowColor = 'lime';
  ctx.beginLayer(); ctx.fillRect(0, 4, 8, 4); ctx.endLayer();
  expect(displayPixel(node, 1, 1)).toEqual([0, 0, 0, 0]);
  ctx.endLayer();
  expect(pixel(ctx, 5, 1)).toEqual([0, 0, 0, 0]);
  expect(ctx.getTransform().isIdentity).toBe(true);
  ctx.beginLayer(); ctx.save(); ctx.beginLayer();
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 8, 8);
  ctx.reset();
  expect(error(() => ctx.endLayer())).toBe('InvalidStateError');
  ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 8, 8);
  expect(pixel(ctx, 7, 7)).toEqual([0, 0, 255, 255]);
});

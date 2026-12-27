// Host scripting is isolated from the test runner's globals.
import { strict as assert } from "node:assert";
import { createPageRenderer, loadGraphics } from "../../lib/renderer/page-renderer.js";
import { encodeImage } from "../../lib/paint/frame.js";
const sleep = Bun.sleep;
const now = Date.now;
const { CanvasKit } = await loadGraphics();
const images = new Map();
for (const [name, color] of [["red", [255, 0, 0, 255]], ["blue", [0, 0, 255, 255]]]) {
  images.set(name, await encodeImage(new Uint8Array(Array.from({ length: 16 }, () => color).flat()), 4, 4));
}
const makeImage = CanvasKit.MakeImageFromEncoded;
let created = 0, alive = 0, frames = 0, fetched = 0;
const instrument = (image) => {
  if (!image) return image;
  created++; alive++;
  const remove = image.delete.bind(image), clone = image.clone.bind(image);
  image.delete = () => { alive--; remove(); };
  image.clone = () => instrument(clone());
  return image;
};
CanvasKit.MakeImageFromEncoded = bytes => instrument(makeImage(bytes));
let releaseLate;
const backgrounds = Promise.withResolvers();
const renderer = await createPageRenderer({
  onFrame: () => { frames++; },
  fetchResource: async url => {
    fetched++;
    if (url.includes("batch-")) await backgrounds.promise;
    if (url.includes("late")) await new Promise(resolve => { releaseLate = resolve; });
    return { ok: true, status: 200, url, body: images.get(url.includes("blue") ? "blue" : "red") };
  },
});
async function until(check) {
  const end = now() + 5000;
  while (!(await check())) { assert.ok(now() < end, "condition timed out"); await sleep(10); }
}
async function pixel(x = 1, y = 1) {
  const image = makeImage(Buffer.from(await renderer.screenshot(), "base64"));
  try { return [...image.readPixels(x, y, { width: 1, height: 1, colorType: CanvasKit.ColorType.RGBA_8888,
    alphaType: CanvasKit.AlphaType.Unpremul, colorSpace: CanvasKit.ColorSpace.SRGB })]; }
  finally { image.delete(); }
}
try {
  renderer.resize(400, 300, 1);
  renderer.setScripting("host");
  await renderer.loadDocument({ url: "https://images.test/", contentType: "text/html", source: '<body style="margin:0"></body>' });
  await renderer.whenLoaded();
  frames = 0;
  await renderer.evaluate(`window.saved = []; for (let i=0;i<100;i++) {
    const image=document.createElement('img'); image.width=image.height=20; image.src='/red.png';
    document.body.appendChild(image); saved.push(image);
  }`);
  await until(async () => await renderer.evaluate("saved.every(image => image.complete && image.naturalWidth === 4)"));
  await sleep(150);
  assert.equal(fetched, 1, "one network/IPC request for duplicate in-flight images");
  assert.equal(alive, 100, "independently-owned handles share one underlying image");
  assert.ok(frames < 10, `one arrival burst must not paint 100 frames: ${frames}`);
  assert.deepEqual(await pixel(), [255, 0, 0, 255]);
  await renderer.evaluate("saved[0].src='/blue.png'");
  await until(async () => await renderer.evaluate("saved[0].complete"));
  assert.deepEqual(await pixel(), [0, 0, 255, 255], "same-size replacement invalidates the raster cache");
  await renderer.evaluate("document.body.replaceChildren()");
  assert.equal(alive, 100, "retained detached images remain usable as canvas sources");
  assert.equal(await renderer.evaluate(`(() => {
    const c=document.createElement('canvas').getContext('2d');
    c.drawImage(saved[0],0,0);return c.getImageData(0,0,1,1).data[2];
  })()`), 255, "detaching an image must not discard its decoded canvas pixels");
  await renderer.evaluate("saved.slice(1).forEach(image=>image.removeAttribute('src'))");
  assert.equal(alive, 1, "source removal releases retained resources");
  await renderer.evaluate("document.body.appendChild(saved[0])");
  await until(async () => await renderer.evaluate("saved[0].complete"));
  assert.equal(alive, 1, "reattaching a retained image reuses its resource");
  assert.deepEqual(await pixel(), [0, 0, 255, 255]);
  await renderer.evaluate("document.body.replaceChildren(); saved[0].removeAttribute('src'); document.body.style.height='100px'");
  assert.equal(alive, 0);
  for (const attach of [false, true]) {
    await renderer.evaluate("globalThis.transient = new Image(); transient.src='/red.png'; transient.decode()");
    assert.equal(alive, 1);
    if (attach) await renderer.evaluate("document.body.appendChild(transient)");
    await renderer.evaluate("transient.remove(); delete globalThis.transient");
    await until(async () => { Bun.gc(true); await sleep(10); return alive === 0; });
  }
  await renderer.evaluate(`document.body.innerHTML =
    '<div style="height:24px;background-image:url(/batch-red.png)"></div>' +
    '<div style="height:24px;background-image:url(/batch-blue.png)"></div>'`);
  await sleep(70); // Allow the previous frame's minimum interval to expire.
  frames = 0;
  backgrounds.resolve();
  // Drain the fetch/decode promise chains, keeping the next task (including
  // timers and potentially long parser scripts) out of this checkpoint.
  for (let i = 0; i < 32; i++) await Promise.resolve();
  assert.equal(frames, 1, "two decoded backgrounds reach the compositor together before the next task");
  assert.deepEqual(await pixel(1, 1), [255, 0, 0, 255]);
  assert.deepEqual(await pixel(1, 25), [0, 0, 255, 255]);
  await renderer.evaluate("document.body.replaceChildren()");
  for (let i=0;i<8;i++) {
    await renderer.evaluate(`document.body.style.backgroundImage='url(/red-bg-${i}.png)'`);
    await until(() => alive === 1);
    await renderer.screenshot();
    assert.equal(alive, 1, "unused CSS background images are released");
  }
  await renderer.evaluate(`
    document.body.style.backgroundImage='none';
    document.body.innerHTML='<div style="width:80px;height:30px"><img style="display:block;width:100%;height:100%" src="/late-red.png"></div><img style="display:none" src="/late-red.png">';
    window.percent = document.images[0];
    window.hiddenImage = document.images[1];
  `);
  await until(() => Boolean(releaseLate));
  assert.equal(await renderer.evaluate("percent.offsetHeight"), 30);
  assert.notDeepEqual(await pixel(70, 22), [255, 0, 0, 255]);
  releaseLate();
  releaseLate = null;
  await until(() => renderer.evaluate("percent.naturalWidth === 4 && hiddenImage.naturalWidth === 4"));
  assert.deepEqual(await pixel(70, 22), [255, 0, 0, 255], "a retained percentage box paints its decoded resource");
  await renderer.evaluate("percent.parentNode.style.height='auto'; hiddenImage.style.display='block'");
  assert.equal(await renderer.evaluate("percent.offsetHeight"), 80, "a now-indefinite height uses the decoded ratio");
  assert.equal(await renderer.evaluate("hiddenImage.offsetHeight"), 4);
  assert.deepEqual(await pixel(70, 65), [255, 0, 0, 255]);
  assert.deepEqual(await pixel(1, 81), [255, 0, 0, 255], "revealing a hidden image uses its decoded pixels");
  await renderer.evaluate("percent.removeAttribute('src'); hiddenImage.removeAttribute('src'); document.body.replaceChildren(); saved[0].src='/late.png'; document.body.appendChild(saved[0])");
  await until(() => Boolean(releaseLate));
  renderer.dispose();
  const stopped = frames;
  const beforeLate = created;
  releaseLate();
  await until(() => created > beforeLate);
  await sleep(50);
  assert.equal(alive, 0, "late resources cannot revive a disposed renderer");
  assert.equal(frames, stopped);
  renderer.dispose();
  process.stdout.write("image lifetime integration passed\n");
} finally {
  releaseLate?.();
  renderer.dispose();
  CanvasKit.MakeImageFromEncoded = makeImage;
}

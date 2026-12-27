// Host scripting installs browser globals, so each scenario runs separately.
import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
import {captureViewport} from '../../lib/paint/frame.js';

import {createIdleCallbacks, setIdlePriority} from '../../lib/renderer/idle-callbacks.js';

const scenario = process.argv[2];
const frames = [], errors = [], videos = [], lifecycle = [];
let finishScript;
const pendingScript = new Promise(resolve => { finishScript = resolve; });
const renderer = await createPageRenderer({
  renderMinInterval: 180,
  onLifecycle: name => lifecycle.push(name),
  onFrame: ({tile}) => frames.push(tile),
  onVideo: message => videos.push(message),
  reportError: error => errors.push(String(error)),
  fetchResource: async url => {
    if (url.endsWith('slow.js')) await pendingScript;
    return {ok:true, url, body:new Uint8Array([32]), contentType:url.endsWith('.js') ? 'text/javascript' : 'video/mp4'};
  },
  videoDecoder: {
    probe: async () => ({duration:10, video:{width:20, height:12}}),
    decode: async () => ({width:20, height:12, fps:30,
      nextFrame(w,h) { return new Uint8Array(w*h*4).fill(255); }, seek() {}, close() {}}),
  },
});

async function probeEvaluation() {
  await renderer.evaluate("setTimeout(() => document.getElementById('marker').style.background = 'blue', 1)");
  await Bun.sleep(50);
  const before = frames.length;
  for (let i = 0; i < 2; i++) {
    assert.equal(await renderer.evaluate("document.getElementById('marker').style.background"), 'blue');
  }
  assert.equal(frames.length, before, 'read-only evaluation should not force a pending paint');
  await Bun.sleep(350);
  assert.equal(frames.length, before + 1, 'the pending paint must still be presented');
  const first = await renderer.screenshot({format:'png'});
  await renderer.evaluate("setTimeout(() => document.getElementById('marker').style.background = 'purple', 1)");
  await Bun.sleep(50);
  const painted = frames.length;
  await renderer.evaluate("document.getElementById('marker').style.background = 'lime'");
  assert.ok(frames.length > painted, 'an edit must reach the compositor before evaluation resolves');
  assert.notEqual(first, await renderer.screenshot({format:'png'}));
}

try {
  renderer.resize(64,36,1);
  renderer.setScripting('host');
  frames.length = 0;
  const loading = scenario.startsWith('loading');
  const media = scenario === 'video';
  const script = scenario === 'loading-dynamic'
    ? '<script>const s=document.createElement("script");s.src="slow.js";document.body.appendChild(s)</script>'
    : scenario === 'loading-async' ? '<script async src="slow.js"></script>'
    : loading ? '<script src="slow.js"></script>' : '';
  await renderer.loadDocument({url:'https://prepaint.test/', contentType:'text/html',
    source:'<style>body{margin:0}#marker{height:500px;background:red}video{display:block;width:20px;height:12px}</style>'
      + (media ? '<video id=v src="clip.mp4"></video>' : '') + '<div id=marker></div>'
      + (scenario === 'fixed' ? '<header style="position:fixed;top:0;left:0;width:100%;height:6px;background:blue"></header>' : '')
      + script});

  if (loading) {
    await Bun.sleep(400);
    const interactive = scenario === 'loading-async' || scenario === 'loading-dynamic';
    if (interactive) assert.deepEqual(lifecycle, ['DOMContentLoaded']);
    assert(frames.length > 0);
    assert(frames.every(tile => tile.height === 36), 'pending scripts must not expand an already visible tile');
    if (scenario === 'loading-evaluate' || scenario === 'loading-async') await probeEvaluation();
    if (scenario === 'loading-scroll' || scenario === 'loading-dynamic') {
      renderer.applyCompositorScroll(0,140);
      await Bun.sleep(90);
      assert(frames.some(tile => tile.y <= 140 && tile.y+tile.height >= 176),
        'scrolling beyond the old tile must still paint while loading');
    }
    finishScript();
    await renderer.whenLoaded();
    if (interactive) assert.deepEqual(lifecycle, ['DOMContentLoaded', 'load']);
    // The script has no visual effect: refresh need not call render. The
    // deferred prepaint still needs to wake and expand the unchanged tile.
    await Bun.sleep(550);
    assert(frames.some(tile => tile.height > 36), 'prepaint resumes after a no-op load settles');
  } else {
    await renderer.whenLoaded();
    if (scenario === 'fixed') {
      await Bun.sleep(350);
      const tile = frames.at(-1);
      assert.ok(tile.fixedHeader);
      const pixel = (frame, row) => [...frame.pixels.subarray(row*frame.width*4, row*frame.width*4+4)];
      for (const y of [12, 24, 0]) {
        const frame = captureViewport(tile, 0, y, 64, 36);
        assert.deepEqual(pixel(frame, 0), [0,0,255,255]);
        assert.deepEqual(pixel(frame, 6), [255,0,0,255]);
        assert.deepEqual(pixel(tile, y), [255,0,0,255], 'leased tile must remain immutable');
        const clip = captureViewport(tile, 0, y, 64, 36, {x:3,y:y+5,width:4,height:2,scale:2});
        assert.deepEqual(pixel(clip, 0), [0,0,255,255]);
        assert.deepEqual(pixel(clip, 2), [255,0,0,255]);
      }
      renderer.applyCompositorScroll(0,140.5);
      await Bun.sleep(200);
      const expanded = frames.at(-1);
      assert.equal(expanded.height, 91);
      await renderer.evaluate("document.getElementById('marker').style.background = 'green'");
      assert.equal(frames.at(-1).height, expanded.height);
      assert.equal(frames.at(-1).y, expanded.y);
      await renderer.evaluate("document.querySelector('header').style.opacity = '0.5'");
      assert.ok(!frames.at(-1).fixedHeader);
    } else if (scenario === 'measured-frame') {
      await Bun.sleep(450);
      frames.length = 0;
      let finish;
      const nextFrame = new Promise(resolve => { finish = resolve; });
      globalThis.recordFrame = () => finish(frames.length);
      try {
        await renderer.evaluate(`requestAnimationFrame(() => {
          const marker = document.getElementById('marker');
          marker.style.height = '550px';
          marker.style.background = 'blue';
          void marker.offsetHeight;
          requestAnimationFrame(recordFrame);
        })`);
        assert.equal(await nextFrame, 1, 'a layout read must not postpone the completed frame');
        await Bun.sleep(250);
        assert.equal(frames.length, 1, 'the mutation timer must not repaint the same frame');
      } finally { delete globalThis.recordFrame; }
    } else if (scenario === 'pending-evaluate') {
      await Bun.sleep(450);
      await probeEvaluation();
    } else if (scenario === 'idle-evaluate') {
      await Bun.sleep(450);
      setIdlePriority(true);
      const idle = createIdleCallbacks({
        now: () => 0, queueTask: () => 1, clearTask() {},
        invoke: (callback, deadline) => callback(deadline),
      });
      try {
        const before = frames.length;
        idle.request(1, () => {
          document.getElementById('marker').style.background = 'blue';
        }, 4);
        assert.equal(await renderer.evaluate("document.getElementById('marker').style.background"), 'blue');
        assert.equal(frames.length, before, 'idle work ahead of a read should retain its scheduled frame');
        await Bun.sleep(350);
        assert.equal(frames.length, before + 1, 'the idle edit must still paint');
      } finally {
        idle.dispose();
        setIdlePriority(false);
      }
    } else if (scenario === 'urgent-idle' || scenario === 'idle-repaint') {
      await Bun.sleep(450);
      frames.length = 0;
      let time = 0;
      const seen = [];
      setIdlePriority(true);
      // Leave delivery to the scheduled paint boundary, using a virtual
      // clock for the idle work so the host's timer precision is irrelevant.
      const idle = createIdleCallbacks({
        now: () => time, queueTask: () => 1, clearTask() {},
        invoke: (callback, deadline) => callback(deadline),
      });
      try {
        globalThis.startIdleProbe = () => idle.request(1, () => {
          time += 17;
          if (scenario === 'idle-repaint') CSS.registerProperty({name:'--tone', syntax:'*', inherits:false});
          idle.request(2, () => seen.push(frames.length), 4);
        }, 4);
        await renderer.evaluate(`setTimeout(() => {
          document.getElementById('marker').style.background = 'blue';
          startIdleProbe();
        }, 1)`);
        await Bun.sleep(500);
        assert.deepEqual(seen, [0]);
        assert(frames.length > 0, 'the deferred mutation must still paint');
      } finally {
        delete globalThis.startIdleProbe;
        idle.dispose();
        setIdlePriority(false);
      }
    } else if (media) {
      await renderer.evaluate('document.getElementById("v").play()');
      await Bun.sleep(400);
      assert(videos.some(message => message.type === 'video-open'));
      assert(frames.some(tile => tile.height > 36 && tile.videoLayer),
        'independent video playback alone must not block idle prepaint');
    } else {
      await renderer.evaluate('setTimeout(()=>document.documentElement.setAttribute("data-bookkeeping","changed"),1)');
      await Bun.sleep(80);
      assert(frames.every(tile => tile.height === 36), 'pending frame takes priority over speculative raster');
      await Bun.sleep(550);
      assert(frames.some(tile => tile.height > 36), 'prepaint resumes after a queued no-op frame');
    }
  }
  assert.deepEqual(errors, []);
  process.stdout.write(`prepaint ${scenario} passed\n`);
} finally {
  finishScript();
  renderer.dispose();
}

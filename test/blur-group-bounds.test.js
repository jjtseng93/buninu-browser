import {expect, test} from 'bun:test';
import {createPageRenderer, loadGraphics} from '../lib/renderer/page-renderer.js';

test('single-fill blur and clipped SVG shadows preserve the full-tile raster', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const prototype = kit.ImageFilter.prototype;
  const outputBounds = prototype.getOutputBounds;
  const renderer = await createPageRenderer({});
  let bounded = false, calls = 0;
  prototype.getOutputBounds = function (...args) {
    calls++;
    return bounded ? outputBounds.apply(this, args) : [0, 0, 10000, 10000];
  };
  async function pixels(scale, sigma, children = '') {
    renderer.resize(360, 210, scale);
    calls = 0;
    await renderer.loadDocument({url:'https://blur.test/', contentType:'text/html', source:`<style>
      body{margin:0;background:#fed}section{position:absolute;left:31.5px;top:17px;width:180px;height:110px;overflow:hidden}
      i{display:block;position:absolute;top:11.75px;left:22.7px;width:45.4px;height:38.9px;background:#2589;border-radius:17px;filter:blur(${sigma}px)}
      b{display:block;position:absolute;left:75px;top:5px;width:20px;height:20px;background:red}
      </style><section><i>${children}</i></section>`});
    await renderer.whenLoaded();
    return (await renderer.screenshot({format:'rgba'})).pixels;
  }
  try {
    for (const [scale, sigma] of [[1,10], [1.25,10], [2,4.25], [2,17]]) {
      bounded = false;
      const reference = await pixels(scale, sigma);
      bounded = true;
      const actual = await pixels(scale, sigma);
      expect(calls).toBeGreaterThan(0);
      expect(Bun.deepEquals(actual, reference)).toBe(true);
    }
    await pixels(1, 10, '<b></b>');
    expect(calls).toBe(0);

    async function clippedShadow() {
      await renderer.loadDocument({url:'https://shadow.test/', contentType:'text/html', source:
        '<section style="overflow:hidden;width:92px;height:71px"><div style="filter:drop-shadow(-3px 4px 3px #0008);overflow:hidden;width:48px;height:45px"><svg width="60" height="48"><circle cx="38" cy="23" r="21" fill="red"/></svg></div></section>'});
      await renderer.whenLoaded();
      return (await renderer.screenshot({format:'rgba'})).pixels;
    }
    bounded = false;
    const shadowReference = await clippedShadow();
    bounded = true;
    calls = 0;
    expect(Bun.deepEquals(await clippedShadow(), shadowReference)).toBe(true);
    expect(calls).toBeGreaterThan(0);
  } finally {
    prototype.getOutputBounds = outputBounds;
    renderer.dispose();
  }
});

test('pointwise layer clips include overflow from every sibling at fractional DPR', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const renderer = await createPageRenderer({});
  const makeRect = kit.LTRBRect;
  let bounded = true, calls = 0;
  kit.LTRBRect = function (left, top, right, bottom) {
    if (left === 0 && top === 0 && right > 0 && right < 200 && bottom > 0 && bottom < 100) {
      calls++;
      if (!bounded) return makeRect(0, 0, 10000, 10000);
    }
    return makeRect(left, top, right, bottom);
  };
  async function pixels(effect, childEffect = '') {
    await renderer.loadDocument({url:'https://effects.test/', contentType:'text/html', source:
      '<style>body{margin:0;background:#eed}section{position:absolute;left:12.5px;top:9px;width:30px;height:16px;background:red;' +
      effect + '}i{position:absolute;left:65.5px;top:26px;width:14px;height:12px;background:blue;' + childEffect + '}</style><section><i></i></section>'});
    await renderer.whenLoaded();
    return (await renderer.screenshot({format:'rgba'})).pixels;
  }
  try {
    renderer.resize(240, 140, 1.5);
    for (const [effect, childEffect] of [['mix-blend-mode:multiply'], ['filter:contrast(.8) invert(.25)'],
      ['mask-image:linear-gradient(90deg,black,transparent)'],
      ['position:fixed;mask-image:linear-gradient(90deg,black,transparent)'],
      ['opacity:.8', 'mask-image:linear-gradient(90deg,black,transparent)']]) {
      bounded = false;
      const reference = await pixels(effect, childEffect);
      calls = 0;
      bounded = true;
      const actual = await pixels(effect, childEffect);
      expect(calls).toBeGreaterThan(0);
      expect(Bun.deepEquals(actual, reference)).toBe(true);
    }
  } finally {
    kit.LTRBRect = makeRect;
    renderer.dispose();
  }
});

test('a repeated clipped fill reuses its blur while new colors start cold', async () => {
  const events = [];
  const renderer = await createPageRenderer({trace(message) {
    if (message.startsWith('blur cache')) events.push(message);
  }});
  async function frame(color, background, left = 0) {
    events.length = 0;
    await renderer.loadDocument({url:'https://blur.test/', contentType:'text/html', source:`<style>
      body{background:${background}}section{position:relative;left:${left}px;width:110px;height:60px;overflow:hidden;border-radius:8px}
      i{display:block;margin-left:-5px;width:85px;height:45px;background:${color};border-radius:12px;filter:blur(5px)}
      </style><section><i></i></section>`});
    await renderer.whenLoaded();
    return (await renderer.screenshot({format:'rgba'})).pixels;
  }
  try {
    renderer.resize(210, 120, 1.5);
    const cold = await frame('#579a', '#dea', 0.1);
    expect(events).toEqual([]);
    await frame('#579a', '#333', 0.2);
    expect(events).toContain('blur cache miss');
    const warm = await frame('#579a', '#dea', 0.25);
    expect(events).toContain('blur cache hit');
    expect(Bun.deepEquals(warm, cold)).toBe(true);
    const moved = await frame('#579a', '#dea', 1);
    expect(events).toEqual([]);
    expect(Bun.deepEquals(moved, cold)).toBe(false);
    const changed = await frame('#923a', '#dea', 0.1);
    expect(events).toEqual([]);
    expect(Bun.deepEquals(changed, cold)).toBe(false);
  } finally { renderer.dispose(); }
});

test('off-origin shadows match layers anchored at the viewport origin', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const renderer = await createPageRenderer({});
  const makeRect = kit.LTRBRect;
  let reference = false, clips = 0;
  kit.LTRBRect = (l,t,r,b) => {
    if (l > 0 && t > 0 && l % 64 === 0 && t % 64 === 0) {
      clips++;
      if (reference) return makeRect(0,0,r,b);
    }
    return makeRect(l,t,r,b);
  };
  try {
    for (const scale of [1,1.25,2]) {
      renderer.resize(600,350,scale);
      const source = `<style>body{margin:0;background:#eca}section{position:absolute;left:327.4px;top:175.8px;
        width:83px;height:95px;overflow:hidden}i,svg{filter:drop-shadow(-2.5px 4.5px 1px #0009)}
        i{display:block;width:67.5px;height:5.7px;background:red}
        p{margin:0;mask-image:linear-gradient(90deg,#000,transparent)}</style>
        <section><i></i><svg width="70" height="50"><circle cx="36" cy="23" r="24"/></svg><p>masked text</p></section>`;
      const frames=[];
      for (reference of [true,false]) {
        clips=0;
        await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source});
        await renderer.whenLoaded();
        frames.push((await renderer.screenshot({format:'rgba'})).pixels);
        expect(clips).toBeGreaterThan(0);
      }
      expect(Bun.deepEquals(frames[0],frames[1])).toBe(true);
    }
  } finally { kit.LTRBRect=makeRect; renderer.dispose(); }
});

test('an SVG shadow trims straight clip edges and preserves rounded corner coverage', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const renderer = await createPageRenderer({});
  const makeRect = kit.LTRBRect;
  // Exercise the direct filter path even when the SVG also qualifies for caching.
  const snapshot = kit.Surface.prototype.makeImageSnapshot;
  kit.Surface.prototype.makeImageSnapshot = function(crop, ...args) {
    return crop ? null : snapshot.call(this, crop, ...args);
  };
  try {
    renderer.resize(560,360,1);
    for (const [width,height,radius,left,top,local] of [
      [40,40,20,8,8,true], [40,40,20,9,9,false],
      [80,72,12,64,20,true], [80,72,12,65,0,false],
    ]) {
      const frames = [];
      for (const reference of [true,false]) {
        let trimmed = false;
        kit.LTRBRect = (x,y,r,b) => {
          if (x > 0 && y > 0 && x % 64 === 0 && y % 64 === 0) {
            trimmed = true;
            if (reference) return makeRect(0,0,r,b);
          }
          return makeRect(x,y,r,b);
        };
        await renderer.loadDocument({url:'https://shadow.test/', contentType:'text/html', source:`<style>
          body{margin:0;background:#dcc}section{position:absolute;left:320px;top:192px;width:${width}px;height:${height}px;
          overflow:hidden;border-radius:${radius}px}svg{position:absolute;left:${left}px;top:${top}px;
          filter:drop-shadow(-1px 2px 1px #5558)}</style><section><svg width="24" height="24">
          <path fill="#6299" d="M 0 0 L 32 23 Q 7 36 0 17 Z"/></svg></section>`});
        await renderer.whenLoaded();
        frames.push((await renderer.screenshot({format:'rgba'})).pixels);
        expect(trimmed).toBe(local);
      }
      expect(Bun.deepEquals(frames[0],frames[1])).toBe(true);
    }
  } finally { kit.Surface.prototype.makeImageSnapshot = snapshot; kit.LTRBRect = makeRect; renderer.dispose(); }
});

test('rectangular alpha masks skip empty rows without shifting text or gradient coverage', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const renderer = await createPageRenderer({});
  const makeRect = kit.LTRBRect;
  let reference = false, calls = 0;
  kit.LTRBRect = (l,t,r,b) => {
    if (l === 0 && t >= 64 && t % 64 === 0) {
      calls++;
      if (reference) return makeRect(0,0,r,b);
    }
    return makeRect(l,t,r,b);
  };
  try {
    for (const scale of [1,1.25,2]) {
      renderer.resize(510,310,scale);
      for (const mask of ['linear-gradient(35deg,#0002,#000)',
        'linear-gradient(90deg,black,transparent),linear-gradient(0deg,transparent 25%,black 25%)']) {
        const frames=[];
        for (reference of [true,false]) {
          calls=0;
          await renderer.loadDocument({url:'https://mask.test/', contentType:'text/html',source:
            '<body style="background:#fee"><section style="overflow:hidden;position:absolute;left:70.3px;top:185.8px;width:312px;height:56px;mask-image:' + mask + '">Some masked text <b>another run</b></section>'});
          await renderer.whenLoaded();
          frames.push((await renderer.screenshot({format:'rgba'})).pixels);
          expect(calls).toBeGreaterThan(0);
        }
        expect(Bun.deepEquals(frames[0],frames[1])).toBe(true);
      }
    }
  } finally {kit.LTRBRect=makeRect; renderer.dispose();}
});

test('blur snapshots survive tile growth only when the output fits', async () => {
  const events = [];
  const renderer = await createPageRenderer({trace: message => {
    if (message.startsWith('blur cache')) events.push(message);
  }});
  async function frame(target, width, background) {
    target.resize(width, 100, 1);
    await target.loadDocument({url:'https://blur.test/', contentType:'text/html', source:
      `<body style="background:${background}"><section style="overflow:hidden;width:140px;height:80px"><i style="display:block;margin-left:52px;margin-top:22px;width:40px;height:30px;background:#2599;filter:blur(6px)"></i></section>`});
    await target.whenLoaded();
    return (await target.screenshot({format:'rgba'})).pixels;
  }
  try {
    await frame(renderer, 85, '#edc');
    await frame(renderer, 85, '#abc');
    expect(events).toContain('blur cache miss');
    for (const [width, background] of [[160,'#def'], [160,'#acd'], [200,'#bed'], [85,'#ace']]) {
      events.length = 0;
      const actual = await frame(renderer, width, background);
      const reference = await createPageRenderer({});
      try { expect(Bun.deepEquals(actual, await frame(reference, width, background))).toBe(true); }
      finally { reference.dispose(); }
      if (width === 200) {
        expect(events).toContain('blur cache hit');
        expect(events).not.toContain('blur cache miss');
      }
    }
  } finally { renderer.dispose(); }
});

test('a blur clipped on one tile edge keeps its snapshot when the other axis grows', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const original = kit.Surface.prototype.makeImageSnapshot;
  let caching = true;
  kit.Surface.prototype.makeImageSnapshot = function(crop, ...args) {
    return !caching && crop ? null : original.call(this, crop, ...args);
  };
  async function frames(horizontal, scale) {
    const events = [];
    const renderer = await createPageRenderer({trace: message => {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      const pixels = [];
      for (let i = 0; i < 3; i++) {
        const available = i === 2 ? 165 : 135;
        renderer.resize(horizontal ? 90 : available, horizontal ? available : 90, scale);
        events.length = 0;
        await renderer.loadDocument({url:'https://blur.test/', contentType:'text/html', source:
          `<body style="background:${['#fdc','#acf','#cad'][i]}"><i style="position:absolute;left:61px;top:61px;width:36px;height:36px;
           background:#258a;border-radius:11px;filter:blur(5px)"></i></body>`});
        await renderer.whenLoaded();
        pixels.push((await renderer.screenshot({format:'rgba'})).pixels);
        if (caching && i === 1) expect(events).toContain('blur cache miss');
        if (caching && i === 2) {
          expect(events).toContain('blur cache hit');
          expect(events).not.toContain('blur cache miss');
        }
      }
      return pixels;
    } finally {renderer.dispose();}
  }
  try {
    for (const horizontal of [false,true]) for (const scale of [1,1.25]) {
      caching = false;
      const direct = await frames(horizontal, scale);
      caching = true;
      expect(await frames(horizontal, scale)).toEqual(direct);
    }
  } finally {kit.Surface.prototype.makeImageSnapshot = original;}
});

test('a small off-origin blur captured on its first paint matches direct rasterization', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const prototype = kit.Canvas.prototype;
  const clipBounds = prototype.getDeviceClipBounds;
  const events = [];
  async function frame(dpr) {
    const renderer = await createPageRenderer({trace: message => {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      renderer.resize(720, 460, dpr);
      await renderer.loadDocument({url:'https://blur.test/', contentType:'text/html', source:
        '<body style="background:#ffc"><section style="position:absolute;left:510.3px;top:333.4px;border-radius:8px;width:45px;height:36px;overflow:hidden"><i style="display:block;margin:-4px;width:40px;height:40px;border-radius:20px;background:#2489;filter:blur(5px)"></i></section>'});
      await renderer.whenLoaded();
      return (await renderer.screenshot({format:'rgba'})).pixels;
    } finally { renderer.dispose(); }
  }
  try {
    for (const dpr of [1, 1.25]) {
      // A partial device clip makes the painter decline snapshot caching.
      prototype.getDeviceClipBounds = () => [1, 1, 8, 8];
      events.length = 0;
      const direct = await frame(dpr);
      expect(events).toEqual([]);
      prototype.getDeviceClipBounds = clipBounds;
      const cached = await frame(dpr);
      expect(events).toContain('blur cache miss');
      expect(Bun.deepEquals(cached, direct)).toBe(true);
    }
  } finally { prototype.getDeviceClipBounds = clipBounds; }
});
test('cached SVG shadows match uncached paints at fractional origins and rounded clips', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const {makeImageSnapshot} = kit.Surface.prototype;
  let useCache = true;
  kit.Surface.prototype.makeImageSnapshot = function (crop, ...args) {
    if (!useCache && crop) return null;
    return makeImageSnapshot.call(this, crop, ...args);
  };
  async function render(scale, x, y, radius, offset, caching) {
    useCache = caching;
    const events = [];
    const renderer = await createPageRenderer({trace: message => {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      renderer.resize(960, 620, scale);
      let pixels;
      for (const background of ['#123', '#dcb']) {
        await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source:`<style>
          body{margin:0;background:${background}}section{position:absolute;left:${x}px;top:${y}px;width:32px;height:32px;
          overflow:hidden;border-radius:${radius}px}svg{display:block;filter:drop-shadow(${offset} 1px #555c)}</style>
          <section><svg width="32" height="32"><path fill="#6299" d="M 0 0 L 32 23 Q 7 36 0 17 Z"/></svg></section>`});
        await renderer.whenLoaded();
        pixels = (await renderer.screenshot({format:'rgba'})).pixels;
      }
      if (caching) {
        expect(events).toContain('blur cache miss');
        expect(events).toContain('blur cache hit');
      }
      return pixels;
    } finally {renderer.dispose();}
  }
  try {
    for (const args of [
      [1, 757, 549, 2, '0 0'], [1.25, 759, 545, 2, '0 0'], [1.5, 757.25, 547.75, 8, '0 0'],
      [1, 757, 549, 2, '0 1px'], [1.095, 759, 545, 2, '0 1px'],
      [1.5, 757.25, 547.75, 8, '-2px 1px'], [1, 600.5, 520.75, 1, '2px -2px'],
    ]) {
      const reference = await render(...args, false);
      const retained = await render(...args, true);
      expect(Bun.deepEquals(retained, reference)).toBe(true);
    }
  } finally {kit.Surface.prototype.makeImageSnapshot = makeImageSnapshot;}
});

test('fixed SVG shadows reuse exact pixels at origin and fall back after scrolling', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const original = kit.Surface.prototype.makeImageSnapshot;
  let allowCache = false;
  kit.Surface.prototype.makeImageSnapshot = function (crop, ...args) {
    return !allowCache && crop ? null : original.call(this, crop, ...args);
  };
  async function render(scale, caching, nested) {
    allowCache = caching;
    const events = [];
    const renderer = await createPageRenderer({trace: message => {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      renderer.resize(680, 470, scale);
      const pixels = [];
      for (const background of ['#123', '#edc']) {
        await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source:
          `<style>body{margin:0;height:850px;background:${background}}
          section{position:fixed;left:550.25px;top:355.75px;width:32px;height:32px;overflow:hidden;border-radius:7px;${nested ? 'opacity:.7;background:#7248' : ''}}
          svg{display:block;filter:drop-shadow(${nested ? '-2px 3px 3px' : '0 0 1px'} #555c)}</style>
          <section><svg width="32" height="32"><path fill="#6299" d="M0 0L32 23Q7 36 0 17Z"/></svg></section>`});
        await renderer.whenLoaded();
        pixels.push((await renderer.screenshot({format:'rgba'})).pixels);
      }
      if (caching) {
        expect(events).toContain('blur cache miss');
        expect(events).toContain('blur cache hit');
      }
      events.length = 0;
      expect(renderer.scrollTo(0, 90).y).toBe(90);
      pixels.push((await renderer.screenshot({format:'rgba'})).pixels);
      expect(events).toEqual([]);
      return pixels;
    } finally {renderer.dispose();}
  }
  try {
    for (const scale of [1,1.095,1.25,1.5,2,3]) {
      for (const nested of [false, true]) {
        expect(await render(scale, true, nested)).toEqual(await render(scale, false, nested));
      }
    }
  } finally {kit.Surface.prototype.makeImageSnapshot = original;}
});

test('transformed SVG shadows cache the unmodified filter raster', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const original = kit.Surface.prototype.makeImageSnapshot;
  let caching = true;
  kit.Surface.prototype.makeImageSnapshot = function(crop, ...args) {
    return !caching && crop ? null : original.call(this, crop, ...args);
  };
  async function frames(scale, transform, admitsCache) {
    const events = [];
    const renderer = await createPageRenderer({trace: message => {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      renderer.resize(680,470,scale);
      const pixels = [];
      for (const background of ['#246', '#fdb9']) {
        await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source:`
          <style>body{margin:0;background:${background}}
          section{position:absolute;left:510.25px;top:348.75px;width:80px;height:69px;
            border-radius:14px;overflow:hidden}
          svg{position:absolute;left:12.25px;top:7.25px;transform:${transform};
            transform-origin:31% 77%;filter:drop-shadow(0 0 1px #555c)}</style>
          <section><svg width="37" height="33" viewBox="0 0 32 30">
            <path fill="#6299" d="M0 0L32 23Q7 36 0 17Z"/></svg></section>`});
        await renderer.whenLoaded();
        pixels.push((await renderer.screenshot({format:'rgba'})).pixels);
      }
      if (caching && admitsCache) {
        expect(events).toContain('blur cache miss');
        expect(events).toContain('blur cache hit');
      } else expect(events).toEqual([]);
      return pixels;
    } finally {renderer.dispose();}
  }
  try {
    for (const [scale, transform, admitsCache = true] of [[1,'translate(11px, -4px)'],
      [1.25,'translate(-12.375px, 8.67px) scale(.77, 1.13)'],
      [1.5,'scale(1.13, .72)'], [1.25,'rotate(180deg)'],
      [1,'scale(-1.22, .88)'], [1.5,'scale(.94, -1.12)'],
      [1.25,'rotate(8deg)', false]]) {
      caching = false;
      const direct = await frames(scale,transform,admitsCache);
      caching = true;
      expect(await frames(scale,transform,admitsCache)).toEqual(direct);
    }
  } finally {kit.Surface.prototype.makeImageSnapshot = original;}
});

test('cropping a filtered SVG preserves its antialiased edge on a translucent background', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const original = kit.Surface.prototype.makeImageSnapshot;
  const source = `<style>
    body{margin:0;background:#fdb9}section{position:absolute;left:567px;top:145px;
      width:60px;height:57px;overflow:hidden;border-radius:20px}
    svg{position:absolute;left:5px;top:2px;filter:drop-shadow(0 0 1px #555c)}
    </style><section><svg width="32" height="32" viewBox="0 0 24 24">
    <path fill="white" d="M1.6546567669138312 3.7352871091570705 A4 4 0 0 0 20.2 15.3 L23.787405777722597 22.6 Q21 10 9 12.98732 L14 1Z"/></svg></section>`;
  let snapshots = 0;
  async function render(allowSnapshot) {
    kit.Surface.prototype.makeImageSnapshot = function (crop, ...args) {
      if (crop) {
        snapshots++;
        if (!allowSnapshot) return null;
      }
      return original.call(this, crop, ...args);
    };
    const renderer = await createPageRenderer({});
    try {
      renderer.resize(680, 500, 1.5);
      await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source});
      await renderer.whenLoaded();
      return (await renderer.screenshot({format:'rgba'})).pixels;
    } finally { renderer.dispose(); }
  }
  try {
    const reference = await render(false);
    snapshots = 0;
    const actual = await render(true);
    expect(snapshots).toBeGreaterThanOrEqual(2);
    expect(Bun.deepEquals(actual, reference)).toBe(true);
  } finally { kit.Surface.prototype.makeImageSnapshot = original; }
});

test('nested rounded radial alpha masks match full-surface rasterization', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const renderer = await createPageRenderer({});
  const rect = kit.LTRBRect;
  let bounded = false, count = 0;
  kit.LTRBRect = (x,y,r,b) => {
    if (x >= 64 && y >= 64 && x % 64 === 0 && y % 64 === 0) {
      count++;
      if (!bounded) return rect(0,0,10000,10000);
    }
    return rect(x,y,r,b);
  };
  try {
    for (const scale of [1,1.25,2]) {
      renderer.resize(420,240,scale);
      const frames = [];
      for (bounded of [false,true]) {
        count = 0;
        await renderer.loadDocument({url:'https://mask.test/',contentType:'text/html',source:
          '<style>body{background:#fed}section{isolation:isolate}i{position:absolute;left:214.15px;top:149.8px;width:60px;height:14.4px;background:#123;border-radius:3px;mask-image:radial-gradient(white,black)}</style><section><i></i></section>'});
        await renderer.whenLoaded();
        frames.push((await renderer.screenshot({format:'rgba'})).pixels);
        expect(count).toBeGreaterThan(0);
      }
      expect(Bun.deepEquals(...frames)).toBe(true);
    }
  } finally { kit.LTRBRect = rect; renderer.dispose(); }
});

test('off-origin rectangular blur snapshots clip empty pixels without moving rounded coverage', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const original = kit.Canvas.prototype.clipRect;
  let bounded = false, clips = 0;
  kit.Canvas.prototype.clipRect = function(rect, op, aa) {
    if (!aa && rect[0] >= 64 && rect[1] >= 64 && rect[0] % 64 === 0 && rect[1] % 64 === 0) {
      clips++;
      if (!bounded) rect = kit.LTRBRect(0, 0, rect[2], rect[3]);
    }
    return original.call(this, rect, op, aa);
  };
  try {
    for (const [radius, scale, sigma] of [[0,1,5],[0,1.25,1],[0,1.5,4.5],[10.3,1,5]]) {
      const frames = [];
      for (bounded of [false,true]) {
        const renderer = await createPageRenderer({});
        try {
          clips = 0;
          renderer.resize(540,430,scale);
          await renderer.loadDocument({url:'https://blur.test/',contentType:'text/html',source:`
            <style>body{margin:0;background:#ffe}i{display:block;margin:-2px;width:39.7px;height:30.1px;
              background:#5829;border-radius:${radius}px;filter:blur(${sigma}px)}
              section{overflow:hidden;position:absolute;top:334.45px;left:412.3px;width:44px;height:37px}</style>
            <section><i></i></section>`});
          await renderer.whenLoaded();
          frames.push((await renderer.screenshot({format:'rgba'})).pixels);
          expect(clips > 0).toBe(radius === 0);
        } finally { renderer.dispose(); }
      }
      expect(Bun.deepEquals(...frames)).toBe(true);
    }
  } finally { kit.Canvas.prototype.clipRect = original; }
});

test('adjacent rounded blurs share filtering but retain independent coverage and compositing', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const snapshot = kit.Surface.prototype.makeImageSnapshot;
  async function frame(caching, radius) {
    const events = [];
    kit.Surface.prototype.makeImageSnapshot = function(crop, ...rest) {
      return !caching && crop ? null : snapshot.call(this, crop, ...rest);
    };
    const renderer = await createPageRenderer({trace(message) {
      if (message.startsWith('blur cache')) events.push(message);
    }});
    try {
      renderer.resize(520, 360, 1.25);
      await renderer.loadDocument({url:'https://blur.test/',contentType:'text/html',source:`
        <style>body{margin:0;background:#ffe}section{position:absolute;top:140px;left:280px;
          width:165px;height:150px;border-radius:15px;overflow:hidden}
          i{display:block;position:absolute;left:3px;top:5px;width:94px;height:120px;
          background:#3587;border-radius:17px;filter:blur(10px)}</style>
        <section><i></i><i style="border-radius:${radius}px"></i></section>`});
      await renderer.whenLoaded();
      const {pixels} = await renderer.screenshot({format:'rgba'});
      return {pixels, events};
    } finally { renderer.dispose(); }
  }
  try {
    for (const radius of [17,32]) {
      const direct = await frame(false, radius);
      const cached = await frame(true, radius);
      expect(cached.events).toContain('blur cache miss');
      expect(cached.events.includes('blur cache hit')).toBe(radius === 17);
      expect(Bun.deepEquals(cached.pixels, direct.pixels)).toBe(true);
    }
  } finally { kit.Surface.prototype.makeImageSnapshot = snapshot; }
});

test('rounded fill blur filters a local bitmap with the original antialiased edges', async () => {
  const {CanvasKit: kit} = await loadGraphics();
  const snapshot = kit.Surface.prototype.makeImageSnapshot;
  const clip = kit.Canvas.prototype.getDeviceClipBounds;
  let local = 0;
  kit.Surface.prototype.makeImageSnapshot = function(rect, ...args) {
    if (rect && rect[2] - rect[0] < 70 && rect[3] - rect[1] < 60) local++;
    return snapshot.call(this, rect, ...args);
  };
  try {
    for (const [scale,sigma,width=540,height=430] of [
      [1,5],[1.25,10],[1.5,2.2], [1.25,10,460,430], [1,10,540,370], [1.5,8,460,370],
    ]) {
      const images = [];
      for (const cached of [false,true]) {
        kit.Canvas.prototype.getDeviceClipBounds = cached ? clip : () => [1,1,8,8];
        local = 0;
        const renderer = await createPageRenderer({});
        try {
          renderer.resize(width,height,scale);
          await renderer.loadDocument({url:'https://blur.test/',contentType:'text/html',source:`
            <style>body{margin:0;background:#ffe}i{display:block;margin:-2px;width:39.7px;height:30.1px;
              background:#5829;border-radius:10.3px;filter:blur(${sigma}px)}
              section{overflow:hidden;position:absolute;top:334.45px;left:412.3px;width:44px;height:37px;
              border-radius:14.9px}</style><section><i></i></section>`});
          await renderer.whenLoaded();
          images.push((await renderer.screenshot({format:'rgba'})).pixels);
          expect(local > 0).toBe(cached);
        } finally { renderer.dispose(); }
      }
      expect(Bun.deepEquals(...images)).toBe(true);
    }
  } finally {
    kit.Surface.prototype.makeImageSnapshot = snapshot;
    kit.Canvas.prototype.getDeviceClipBounds = clip;
  }
});

test('a nested bitmap blur keeps identical pixels across backdrop and scale changes', async () => {
  // Host scripting installs globals, so keep the page in its own process.
  const child = Bun.spawn([process.execPath, new URL('./fixtures/bitmap-blur.js', import.meta.url).pathname],
    {stdout:'ignore', stderr:'pipe'});
  const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect({code, error}).toEqual({code:0, error:''});
});

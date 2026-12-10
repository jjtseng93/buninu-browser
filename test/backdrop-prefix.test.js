import {expect, test} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

test('an isolated backdrop retains its background across text updates and invalidates changed inputs', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  const page = (label, background) => `<style>
    body{margin:0;background:linear-gradient(100deg,#384,#dfe)}
    section{position:fixed;inset:0;isolation:isolate}header{background:${background};border-radius:12.25px}
    main{height:75vh;backdrop-filter:blur(14px) saturate(1.5);background:#fff3}</style>
    <section><header>Title</header><main><span>${label}</span></main></section>`;
  const pixels = async r => (await r.screenshot({format:'rgba'})).pixels;
  try {
    renderer.setScripting('host');
    for (const [width, height, scale] of [[360,240,1], [310,420,1.095], [400,270,2]]) {
      renderer.resize(width,height,scale);
      let background = '#59e8';
      await renderer.loadDocument({url:'https://backdrop.test/',contentType:'text/html',source:page('Alpha',background)});
      await renderer.whenLoaded();
      await pixels(renderer);
      for (const label of ['Beta','Gamma','Delta','Epsilon','Zeta']) {
        if (label === 'Delta') background = '#e459';
        if (label === 'Epsilon') background = '#8a56';
        messages.length = 0;
        await renderer.evaluate(`document.querySelector('header').style.background='${background}';
          document.querySelector('span').textContent='${label}'`);
        const actual = await pixels(renderer);
        if (label === 'Gamma') expect(messages).toContain('backdrop prefix reused');
        if (label === 'Delta') expect(messages).toContain('backdrop prefix captured');
        if (label === 'Epsilon') expect(messages).not.toContain('backdrop prefix captured');
        const reference = await createPageRenderer({});
        try {
          reference.resize(width,height,scale);
          await reference.loadDocument({url:'https://backdrop.test/',contentType:'text/html',source:page(label,background)});
          await reference.whenLoaded();
          expect(Bun.deepEquals(actual,await pixels(reference))).toBe(true);
        } finally { reference.dispose(); }
      }
    }
  } finally { renderer.dispose(); }
});

test('a first isolated backdrop samples transparency, while a later one samples earlier paint', async () => {
  const renderer = await createPageRenderer({});
  try {
    renderer.resize(180,120,1.095);
    const pixels = async (filter, earlier) => {
      await renderer.loadDocument({url:'https://backdrop.test/',contentType:'text/html',source:
        `<style>body{margin:0;background:#666}section{isolation:isolate;position:relative}
          header,main{position:absolute;width:100px;height:80px}
          header{background:#fa1}main{backdrop-filter:${filter};background:#ffffff20}</style>
          <section>${earlier ? '<header></header>' : ''}<main></main></section>`});
      await renderer.whenLoaded();
      return (await renderer.screenshot({format:'rgba'})).pixels.slice();
    };
    expect(Bun.deepEquals(await pixels('invert(1)',false),await pixels('none',false))).toBe(true);
    expect(Bun.deepEquals(await pixels('invert(1)',true),await pixels('none',true))).toBe(false);
  } finally { renderer.dispose(); }
});

test('retained radial backgrounds match fresh tiles after text, gradient and viewport changes', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  const source = (text, gradient) => `<style>
    body{margin:0;min-height:100vh;background:${gradient}}
    aside{height:4em;backdrop-filter:blur(3px);background:#ffe3}
    </style><output>${text}</output><aside></aside>`;
  const load = async (r, text, gradient) => {
    await r.loadDocument({url:'https://gradient.test/',contentType:'text/html',source:source(text,gradient)});
    await r.whenLoaded();
  };
  try {
    renderer.setScripting('host');
    for (const [width,height,scale] of [[360,260,1],[311,420,1.095],[400,272,2]]) {
      renderer.resize(width,height,scale);
      let gradient = 'radial-gradient(ellipse at 23% 37%,#8844aa92,#bae)';
      await load(renderer,'start',gradient);
      await renderer.screenshot({format:'rgba'});
      messages.length = 0;
      for (let i=0;i<5;i++) {
        if (i === 3) gradient = 'radial-gradient(circle,#a398,#fe589a)';
        await renderer.evaluate(`document.body.style.background='${gradient}';
          document.querySelector('output').textContent='frame ${i}'`);
        const actual = (await renderer.screenshot({format:'rgba'})).pixels;
        const reference = await createPageRenderer({});
        try {
          reference.resize(width,height,scale);
          await load(reference,'frame '+i,gradient);
          expect(Bun.deepEquals(actual,(await reference.screenshot({format:'rgba'})).pixels)).toBe(true);
        } finally { reference.dispose(); }
      }
      expect(messages).toContain('radial base reused');
    }
  } finally { renderer.dispose(); }
});

test('a fixed marker outside an isolated backdrop repaints identically to a fresh page', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  const page = color => `<style>
    body{margin:0;background:linear-gradient(110deg,#a34,#2ab)}
    section{position:fixed;inset:0;isolation:isolate}
    header,main{position:absolute;left:80px;top:60px;width:120px;height:90px}
    header{background:linear-gradient(60deg,#38f,#fa3)}
    main{border-radius:12px;backdrop-filter:blur(8px);background:#aaa3}
    aside{position:fixed;left:7px;top:5px;width:20px;height:16px;
          background:${color};border-radius:4px;filter:drop-shadow(0 1px 2px #333)}
    </style><section><header></header><main></main></section><aside></aside>`;
  try {
    renderer.setScripting('host');
    for (const [width,height,scale] of [[310,420,1.095],[640,480,1],[960,540,2]]) {
      const load = async (r,color) => {
        r.resize(width,height,scale);
        await r.loadDocument({url:'https://raster.test/',contentType:'text/html',source:page(color)});
        await r.whenLoaded();
        return (await r.screenshot({format:'rgba'})).pixels;
      };
      await load(renderer,'#357');
      messages.length = 0;
      await renderer.evaluate("document.querySelector('aside').style.background='#f72'");
      const actual = (await renderer.screenshot({format:'rgba'})).pixels;
      expect(messages.some(message => message.includes('paint damage'))).toBe(true);
      const reference = await createPageRenderer({});
      try { expect(Bun.deepEquals(actual,await load(reference,'#f72'))).toBe(true); }
      finally { reference.dispose(); }
    }
  } finally { renderer.dispose(); }
});

test('only an opaque full-tile radial fill hides a replaced background', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  const source = (base,rule,stop) => `<style>body{margin:0;background:${base}}
    aside{position:fixed;inset:0;background:radial-gradient(ellipse at 47% 23%,${stop},#37a); ${rule}}
    i{position:fixed;width:10px;height:20px;backdrop-filter:blur(2px)}</style><aside></aside><i></i>`;
  async function load(r,base,rule,stop) {
    await r.loadDocument({url:'https://radial.test/',contentType:'text/html',source:source(base,rule,stop)});
    await r.whenLoaded();
    return (await r.screenshot({format:'rgba'})).pixels;
  }
  try {
    renderer.setScripting('host');
    for (const [width,height,scale] of [[300,230,1],[310,420,1.095],[360,270,2]]) {
      renderer.resize(width,height,scale);
      for (const [rule,stop,opaque] of [['','#abc',true],['','#abc8',false],
        ['border-radius:20px','#abc',false],['left:8px','#abc',false]]) {
        await load(renderer,'#000',rule,stop);
        messages.length = 0;
        await renderer.evaluate("document.body.style.background='#fff'; const a=document.querySelector('aside'); a.replaceWith(a.cloneNode(true))");
        const actual = (await renderer.screenshot({format:'rgba'})).pixels;
        expect(messages.includes('radial base reused')).toBe(opaque);
        const reference = await createPageRenderer({});
        try {
          reference.resize(width,height,scale);
          expect(Bun.deepEquals(actual,await load(reference,'#fff',rule,stop))).toBe(true);
        } finally { reference.dispose(); }
      }
    }
  } finally { renderer.dispose(); }
});

test('a backdrop introduced after first paint is captured while painting it', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  try {
    renderer.setScripting('host');
    renderer.resize(300,240,1.095);
    await renderer.loadDocument({url:'https://backdrop.test/',contentType:'text/html',source:
      '<style>body{margin:0}section{isolation:isolate}header{height:40px;background:#27b}main{height:180px}</style><section><header>Title</header><main>One</main></section>'});
    await renderer.whenLoaded();
    await renderer.screenshot({format:'rgba'});
    messages.length = 0;
    await renderer.evaluate("document.querySelector('main').style.backdropFilter='blur(8px)'");
    await renderer.screenshot({format:'rgba'});
    expect(messages).toContain('backdrop prefix captured');
    messages.length = 0;
    await renderer.evaluate("document.querySelector('main').textContent='Two'");
    await renderer.screenshot({format:'rgba'});
    expect(messages).toContain('backdrop prefix reused');
  } finally { renderer.dispose(); }
});

test('a frosted strip reuses identical input rows and detects changes behind its rounded edge', async () => {
  const events = [];
  const renderer = await createPageRenderer({trace: message => events.push(message)});
  const source = (color, label) => `<style>
    body{margin:0;background:linear-gradient(130deg,#823,#4ce)}
    main{height:95vh;color:#fff}i{position:fixed;bottom:18px;width:100%;height:11px;background:${color}}
    footer{position:fixed;left:4px;right:4px;bottom:5px;height:40px;border-radius:12px;
      backdrop-filter:blur(5px) saturate(1.4);background:#fff2}</style>
    <main>${label}</main><i></i><footer></footer>`;
  const load = async (r, color, label) => {
    await r.loadDocument({url:'https://strip.test/', contentType:'text/html', source:source(color,label)});
    await r.whenLoaded();
  };
  try {
    renderer.setScripting('host');
    for (const scale of [1, 1.095, 1.5]) {
      renderer.resize(280,360,scale);
      await load(renderer,'red','initial');
      await renderer.screenshot({format:'rgba'});
      for (const [color,label] of [['red','updated'], ['blue','changed'], ['blue','updated again']]) {
        events.length = 0;
        await renderer.evaluate(`document.querySelector('i').style.background='${color}';document.querySelector('main').textContent='${label}'`);
        const actual = (await renderer.screenshot({format:'rgba'})).pixels;
        const reference = await createPageRenderer({});
        try {
          reference.resize(280,360,scale);
          await load(reference,color,label);
          expect(Bun.deepEquals(actual,(await reference.screenshot({format:'rgba'})).pixels)).toBe(true);
        } finally {reference.dispose();}
        // Distant text may retain the strip in-place without replaying its cache.
        const retained = events.includes('strip backdrop reused') || events.some(m => m.includes('paint damage'));
        expect(retained).toBe(label !== 'changed');
      }
    }
  } finally {renderer.dispose();}
});

test('scaled canvas dirty writes beside a top-level blurred bar match a fresh raster', async () => {
  const messages = [];
  const renderer = await createPageRenderer({trace: message => messages.push(message)});
  const ref = await createPageRenderer({});
  const source = '<style>body{margin:0;background:#357}canvas{width:240px;height:140px}footer{position:absolute;top:185px;width:100%;height:25px;background:#eee5;backdrop-filter:blur(4px) saturate(1.4)}</style><canvas width="120" height="70"></canvas><footer></footer>';
  const update = `const ctx=document.querySelector('canvas').getContext('2d');
    const img=ctx.createImageData(6,8);img.data.fill(255);
    ctx.putImageData(img,10,20,0,0,6,8);ctx.putImageData(img,23,20,0,0,6,8)`;
  const pixels = async r => (await r.screenshot({format:'rgba'})).pixels;
  try {
    const prepare = async (r, updated = false) => {
      r.setScripting('host'); r.resize(320,240,1.25);
      await r.loadDocument({url:'https://raster.test/',contentType:'text/html',source:source +
        `<script>document.querySelector('canvas').getContext('2d').fillRect(0,0,120,70);${updated ? update : ''}</script>`});
      await r.whenLoaded();
    };
    await prepare(renderer);
    const before = await pixels(renderer);
    messages.length = 0;
    await renderer.evaluate(update);
    const after = await pixels(renderer);
    expect(messages.filter(m=>m.includes('paint damage')).join(' ')).toContain('paint damage 42x20');
    expect(Bun.deepEquals(after,before)).toBe(false);
    await prepare(ref,true);
    expect(Bun.deepEquals(after,await pixels(ref))).toBe(true);
  } finally { renderer.dispose(); ref.dispose(); }
});

test.each([false,true])('an isolated backdrop retains stable canvas pixels with text opacity groups: %s', async withGroup => {
  const events = [];
  const r = await createPageRenderer({trace:s=>events.push(s)});
  const page = (color, label) => `<style>body{margin:0;background:#857}
    section{isolation:isolate;position:absolute;inset:0}
    header{height:48px;background:linear-gradient(40deg,#acf,#c24)}
    main{height:180px;background:#36a4;backdrop-filter:blur(5px)}
    canvas,output{position:absolute;top:55px;left:9px}
    canvas{width:216px;height:112px}
    aside{position:absolute;top:63px;left:16px;opacity:.5}aside i{margin-left:-12px}</style>
    <section><header></header><main></main><canvas width="108" height="56"></canvas>${withGroup ? `<aside><span>Alpha</span> <b>${['five','six','seven'].includes(label) ? 'Changed' : 'Beta'}</b>${['six','seven'].includes(label) ? '<i>New</i>' : ''}</aside>` : ''}<output>${label}</output></section>
    <script>window.ctx=document.querySelector('canvas').getContext('2d');ctx.fillStyle='${color}';ctx.fillRect(1,2,92,49)</script>`;
  const load = async (renderer,color,label) => {
    renderer.resize(280,230,1.25);
    renderer.setScripting('host');
    await renderer.loadDocument({url:'https://raster.test/',contentType:'text/html',source:page(color,label)});
    await renderer.whenLoaded();
  };
  const pixels = async renderer => (await renderer.screenshot({format:'rgba'})).pixels;
  try {
    const labels = ['one','two','three','four','five','six','seven'];
    const expected = [];
    for (const [i,label] of labels.entries()) {
      const ref = await createPageRenderer({});
      try {
        await load(ref,i < 3 ? '#a376' : '#6fc9',label);
        expected.push((await pixels(ref)).slice());
      } finally { ref.dispose(); }
    }
    await load(r,'#a376','initial');
    await pixels(r);
    for (const [i,label] of labels.entries()) {
      events.length = 0;
      if (label === 'four') {
        await r.evaluate("ctx.clearRect(0,0,108,56);ctx.fillStyle='#6fc9';ctx.fillRect(1,2,92,49)");
      }
      if (withGroup && label === 'five') await r.evaluate("document.querySelector('b').textContent='Changed'");
      if (withGroup && label === 'six') await r.evaluate("document.querySelector('aside').insertAdjacentHTML('beforeend','<i>New</i>')");
      await r.evaluate(`document.querySelector('output').textContent='${label}'`);
      const actual = await pixels(r);
      if (label === 'three') expect(events).toContain(withGroup ? 'backdrop, canvas and text prefix reused' : 'backdrop and canvas prefix reused');
      expect(Bun.deepEquals(actual,expected[i]),label).toBe(true);
    }
  } finally { r.dispose(); }
});

test('foreground text over stationary glass restores the background that each glyph uncovers', async () => {
  const messages = [];
  const r = await createPageRenderer({trace: message => messages.push(message)});
  const source = (label, color) => `<style>
    body{margin:0;background:linear-gradient(40deg,#376,#c8a)}
    section{position:fixed;inset:0;isolation:isolate}
    main{height:120px;background:${color};backdrop-filter:blur(5px)}
    output{position:fixed;left:13px;top:35px;font:24px monospace}
    </style><section><main></main></section><output>${label}</output>`;
  async function load(renderer, label, color) {
    await renderer.loadDocument({url:'https://paint.test/',contentType:'text/html',source:source(label,color)});
    await renderer.whenLoaded();
  }
  const pixels = async renderer => (await renderer.screenshot({format:'rgba'})).pixels.slice();
  try {
    r.setScripting('host');
    r.resize(320,190,1.25);
    await load(r,'start','#8475');
    await pixels(r);
    for (const [label,color] of [['AAAA','#8475'],['I','#8475'],['M','#2838'],['iii','#2838']]) {
      await r.evaluate(`document.querySelector('output').textContent='${label}';document.querySelector('main').style.background='${color}'`);
      const actual = await pixels(r);
      const reference = await createPageRenderer({});
      try {
        reference.resize(320,190,1.25);
        await load(reference,label,color);
        expect(Bun.deepEquals(actual,await pixels(reference)),label).toBe(true);
      } finally { reference.dispose(); }
    }
    expect(messages).toContain('retained background restored inside paint damage');
  } finally { r.dispose(); }
});

test('reusing a small image-masked fill preserves the backdrop and invalidates a changed mask', async () => {
  const events = [];
  const renderer = await createPageRenderer({trace: message => events.push(message)});
  const mask = side => 'url("data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="'+side+'" cy="12" r="8"/></svg>') + '")';
  const source = (blur, side) => `<style>body{margin:0;background:linear-gradient(35deg,#369,#ffc)}
    header{height:110px;backdrop-filter:blur(${blur}px)}
    i{position:fixed;left:160.25px;top:81.3px;width:24px;height:24px;background:#6139;
    mask-image:${mask(side)}}</style><header>Backdrop</header><i></i>`;
  const load = async (r, blur, side) => {
    r.resize(400,240,1.25);
    await r.loadDocument({url:'https://mask.test/',contentType:'text/html',source:source(blur,side)});
    await r.whenLoaded();
  };
  try {
    renderer.setScripting('host');
    await load(renderer, 1, 8);
    await renderer.screenshot({format:'rgba'});
    for (const [blur,side] of [[2,8],[3,8],[4,16],[5,16]]) {
      events.length = 0;
      await renderer.evaluate(`document.querySelector('header').style.backdropFilter='blur(${blur}px)';
        document.querySelector('i').style.maskImage=${JSON.stringify(mask(side))}`);
      const actual = (await renderer.screenshot({format:'rgba'})).pixels;
      const fresh = await createPageRenderer({});
      try {
        await load(fresh, blur, side);
        expect(actual).toEqual((await fresh.screenshot({format:'rgba'})).pixels);
      } finally { fresh.dispose(); }
      if (blur === 3 || blur === 5) expect(events).toContain('masked fill reused');
    }
  } finally { renderer.dispose(); }
});

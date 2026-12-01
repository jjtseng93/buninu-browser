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

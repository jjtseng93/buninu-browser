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
      messages.length = 0;
      for (const label of ['Beta','Gamma','Delta','Epsilon']) {
        if (label === 'Delta') background = '#e459';
        await renderer.evaluate(`document.querySelector('header').style.background='${background}';
          document.querySelector('span').textContent='${label}'`);
        const actual = await pixels(renderer);
        const reference = await createPageRenderer({});
        try {
          reference.resize(width,height,scale);
          await reference.loadDocument({url:'https://backdrop.test/',contentType:'text/html',source:page(label,background)});
          await reference.whenLoaded();
          expect(Bun.deepEquals(actual,await pixels(reference))).toBe(true);
        } finally { reference.dispose(); }
      }
      expect(messages).toContain('backdrop prefix reused');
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

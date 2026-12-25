import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('letter-spacing changes measured advances and painting, including inherited and cached text', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://spacing.test/', contentType:'text/html',
      source:`<!doctype html><style>body{font:20px monospace}span{white-space:pre}div{width:10ch}</style>
        <div><span>AAAAAAAAAA</span></div><div style="letter-spacing:-.15em"><span>AAAAAAAAAA</span></div>
        <div style="letter-spacing:5px"><span>AAAAAAAAAA</span></div>`});
    await host.call('whenLoaded');
    const run = code => host.call('evaluate',code);
    const widths = () => run('[...document.querySelectorAll("span")].map(s=>s.getBoundingClientRect().width)');
    const [normal,tight,loose] = await widths();
    expect(normal-tight).toBeCloseTo(30, 1);
    expect(loose-normal).toBeCloseTo(50, 1);
    // Font-relative units measure the unspaced zero even when the text is spaced.
    expect(await run('new Set([...document.querySelectorAll("div")].map(d=>d.offsetWidth)).size')).toBe(1);
    const shot = () => host.call('screenshot',{format:'png'});
    const before = await shot();
    await run("document.querySelector('div').style.letterSpacing='5px'");
    expect(await widths()).toEqual([loose,tight,loose]);
    expect(await shot()).not.toBe(before);
    await run("document.querySelector('div').style.letterSpacing='normal'");
    expect(await widths()).toEqual([normal,tight,loose]);
    expect(await shot()).toBe(before);
  } finally { await host.close(); }
});

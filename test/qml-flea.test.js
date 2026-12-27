import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from 'bun:test';
import { createBrowser } from '../lib/headless-shell.js';

test('Flea EscapeHint imports a real singleton and shares reactive theme updates', async () => {
  const browser = await createBrowser({ spareRenderer: false });
  try {
    await browser.context.resize(640, 400, 1);
    await browser.context.navigate(
      new URL('./fixtures/qml/flea/demo.qml', import.meta.url).href,
    );
    expect(await browser.context.evaluate('document.title')).toBe(
      'Browser — Flea real import test',
    );
    const colors = () =>
      browser.context.evaluate(
        "JSON.stringify([...document.querySelectorAll('[data-qml-type=Text]')].filter(e=>e.textContent==='esc').map(e=>e.style.color))",
      );
    expect(JSON.parse(await colors())).toEqual(['rgb(112, 225, 232)', 'rgb(112, 225, 232)']);
    await browser.context.evaluate('document.querySelector("button").click()');
    expect(JSON.parse(await colors())).toEqual(['rgb(255, 204, 102)', 'rgb(255, 204, 102)']);
    await browser.context.evaluate('document.querySelector("button").click()');
    expect(JSON.parse(await colors())).toEqual(['rgb(112, 225, 232)', 'rgb(112, 225, 232)']);
    expect(await browser.context.evaluate('typeof Theme')).toBe('undefined');
    await Bun.write(
      join(tmpdir(), 'browser-flea-import.png'),
      Buffer.from(
        await browser.context.screenshot({ format: 'png' }),
        'base64',
      ),
    );
  } finally {
    browser.close();
  }
}, 30000);

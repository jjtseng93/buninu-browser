import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source, body) {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://focus.test/', source:'<!doctype html><body>'+source});
    return await host.call('evaluate', `(async () => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      ${body}
    })()`);
  } finally { host.close(); }
}

test('autofocus uses connection order, rechecks eligibility before rAF and runs only once', async () => {
  expect(await run(`
    <input autofocus id="first">
    <input autofocus id="second" disabled>
    <input autofocus id="third">
    <script>
      const initial = document.activeElement.localName;
      const [first,second] = document.querySelectorAll('input');
      first.remove();document.body.prepend(first);second.disabled=false;
      second.focus=()=>{throw Error('author focus override')};
    </script>`, `
      await frame();
      const which=document.activeElement.id;
      second.blur();
      document.body.insertAdjacentHTML('beforeend','<input autofocus id="late">');
      await frame();
      return [initial,which,document.activeElement.localName];
    `)).toEqual(['body','second','body']);
});

test('later autofocus insertions skip hidden and inert candidates without stealing focus', async () => {
  expect(await run('<input id="keep">', `
    await frame();
    document.body.insertAdjacentHTML('beforeend','<input autofocus hidden><section inert><input autofocus></section><textarea id="edit" autofocus></textarea>');
    await frame();
    return document.activeElement.id;
  `)).toBe('edit');
  expect(await run('<input id="keep">', `
    keep.focus();
    document.body.insertAdjacentHTML('beforeend','<input id="late" autofocus>');
    await frame();
    return document.activeElement.id;
  `)).toBe('keep');
});

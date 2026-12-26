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

test('HTML, SVG and MathML reflect autofocus and a signed tabindex without making SVG definitions focusable',async()=>{
  expect(await run(`<math><a id="link" href="#x" autofocus><mtext>first</mtext></a>
    <mi id="identifier" tabindex=" +4more">x</mi></math><input autofocus>
    <svg><defs tabindex="0"><rect tabindex="0"></rect></defs><circle tabindex="-1"></circle></svg>
    <a id="anchor"></a><details><summary>a</summary><summary>b</summary></details>`,`
    await frame();
    const link=document.getElementById('link'),mi=document.getElementById('identifier');
    const circle=document.querySelector('circle');
    const results=[document.activeElement===link,link.autofocus,link.tabIndex,mi.tabIndex];
    for (const element of document.querySelectorAll('defs,rect')) element.focus();
    results.push(document.activeElement===link);
    circle.focus();
    results.push(document.activeElement===circle);
    link.autofocus=false;
    circle.autofocus=true;
    mi.tabIndex=4294967294;
    results.push(link.hasAttribute('autofocus'),circle.getAttribute('autofocus'),mi.getAttribute('tabindex'));
    mi.setAttribute('tabindex','2147483648');
    results.push(mi.tabIndex,document.getElementById('anchor').tabIndex,...Array.from(document.querySelectorAll('summary'),e=>e.tabIndex));
    return results;
  `)).toEqual([true,true,0,4,true,true,false,'','-2',-1,0,0,-1]);
});

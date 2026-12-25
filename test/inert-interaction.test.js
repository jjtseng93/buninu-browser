import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('inert falls through to painted content even after a cached hit and permits script clicks', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://interaction.test/', source:`<!doctype html>
      <style>button {position:absolute; inset:0 auto auto 0; width:90px; height:50px}</style>
      <button id="lower">lower</button>
      <div id="cover"><button id="upper" style="pointer-events:auto">upper</button></div>
      <script>const log=[];document.addEventListener('click',e=>log.push([e.target.id,e.isTrusted]))</script>`});
    await host.call('click', 35, 25);
    expect(await host.call('evaluate', `cover.inert=true;
      [document.elementFromPoint(35,25).id,document.elementsFromPoint(35,25).includes(upper),
        getComputedStyle(upper).pointerEvents]`)).toEqual(['lower',false,'auto']);
    await host.call('click', 35, 25);
    expect(await host.call('evaluate', 'upper.focus();upper.click();[document.activeElement.id,log]'))
      .toEqual(['lower',[['upper',true],['lower',true],['upper',false]]]);
    await host.call('evaluate', 'cover.inert=false');
    await host.call('click', 35, 25);
    expect(await host.call('evaluate', 'document.activeElement.id')).toBe('upper');
  } finally { host.close(); }
});

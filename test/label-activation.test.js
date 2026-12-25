import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('a label forwards a single click and focus after propagation, preserving pointer metadata', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://label.test/', source:`<!doctype html>
      <label for="field" id="caption" style="display:block;width:120px;height:40px">
        <span id="text">Account</span><button id="other">Other</button>
      </label>
      <input id="field"><script>
        const log=[];
        field.addEventListener('click', e => log.push([document.activeElement.id,e.isTrusted,e.pointerType,e.pointerId,e.detail]));
      </script>`});
    await host.call('click', 20, 15);
    expect(await host.call('evaluate', 'log')).toEqual([['field',true,'mouse',1,1]]);
    expect(await host.call('evaluate', `
      field.blur();
      document.addEventListener('click',e=>e.preventDefault(),{once:true});
      text.click(); other.click();
      [log.length,document.activeElement===document.body]`)).toEqual([1,true]);
    expect(await host.call('evaluate', `
      text.click();
      const result=log.at(-1);
      caption.tabIndex=-1;caption.focus();
      const focused=caption===document.activeElement;
      caption.style.display='none';caption.focus();
      [result.slice(0,2),focused,document.activeElement===field]`)).toEqual([['field',false],true,true]);
  } finally { host.close(); }
});

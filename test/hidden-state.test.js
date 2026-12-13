import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('hidden reflects its own namespace and until-found keeps a box while suppressing content', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://hidden.test/', source:
      '<!doctype html><div><section style="height:100px"></section></div>'});
    expect(await host.call('evaluate', `(() => {
      const d = document.querySelector('div'), rows = [];
      d.setAttributeNS('urn:foreign','hidden','foreign');
      for (const v of [false, true, 'UNTIL-FOUND', {toString(){return 'until-found'}}, [], 0n, null]) {
        d.hidden = v;
        const s = getComputedStyle(d);
        rows.push([d.hidden,d.getAttributeNS(null,'hidden'),s.display,s.contentVisibility,d.offsetHeight]);
      }
      rows.push(d.getAttributeNS('urn:foreign','hidden'));
      return rows;
    })()`)).toEqual([
      [false,null,'block','visible',100], [true,'','none','visible',0],
      ['until-found','until-found','block','hidden',0], ['until-found','until-found','block','hidden',0],
      [false,null,'block','visible',100], [true,'','none','visible',0], [false,null,'block','visible',100], 'foreign',
    ]);
  } finally { host.close(); }
});

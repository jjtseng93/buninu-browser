import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('only unnamespaced SVG presentation attributes feed the cascade', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://svg.test/', source:
      '<!doctype html><style>.override{opacity:.9}</style><svg><path d="M0 0h10v10z"/></svg>'});
    expect(await host.call('evaluate', `(() => {
      const path = document.querySelector('path'), values = [];
      function record() {
        const style = getComputedStyle(path);
        values.push([style.opacity, style.fill, path.getAttribute('opacity')]);
      }
      path.setAttributeNS('urn:custom','opacity','0.2');
      path.setAttributeNS('urn:custom','fill','red');
      record();
      path.setAttributeNS(null,'opacity','0.4');
      record();
      path.setAttribute('class','override');
      record();
      path.removeAttribute('class');
      path.removeAttributeNS(null,'opacity');
      record();
      return values;
    })()`)).toEqual(['1','0.4','0.9','1'].map(opacity => [opacity,'rgb(0, 0, 0)','0.2']));
  } finally { host.close(); }
});

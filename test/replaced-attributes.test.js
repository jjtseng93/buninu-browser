import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('foreign dimension attributes neither size replaced content nor mask HTML hints', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://size.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      const out = [];
      for (const name of ['img','video','iframe']) {
        const el = document.createElement(name);
        document.body.append(el);
        const read = () => [el.offsetWidth, el.offsetHeight];
        const before = read();
        el.setAttributeNS('urn:other','width','147');
        el.setAttributeNS('urn:other','height','83');
        el.setAttributeNS('urn:other','frameborder','0');
        const after = read();
        el.setAttributeNS(null,'width','119');
        el.setAttributeNS(null,'height','87');
        out.push([before.join() === after.join(), ...read()]);
        el.remove();
      }
      return out;
    })()`)).toEqual([[true,119,87],[true,119,87],[true,123,91]]);
  } finally { host.close(); }
});

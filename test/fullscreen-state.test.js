import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('documents and shadow roots expose unavailable fullscreen state and branded accessors', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://fullscreen.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const inert = document.implementation.createHTMLDocument();
      const root = document.createElement('div').attachShadow({mode:'open'});
      const check = (receiver, proto, key, expected, writable) => {
        const d = Object.getOwnPropertyDescriptor(proto,key);
        if (!d?.configurable || !d.enumerable || !!d.set !== writable) return false;
        if (writable) d.set.call(receiver, 1);
        for (const fn of [d.get,d.set]) {
          if (!fn) continue;
          try { fn.call(document.createDocumentFragment()); return false; }
          catch (e) { if (!(e instanceof TypeError)) return false; }
        }
        return receiver[key] === expected;
      };
      for (const doc of [document,inert]) {
        for (const name of ['fullscreenEnabled','fullscreen','fullscreenElement','webkitFullscreenEnabled',
          'webkitFullscreenElement','webkitIsFullScreen','webkitCurrentFullScreenElement']) {
          if (!check(doc, Document.prototype, name, name.endsWith('Element') ? null : false, !name.startsWith('webkit'))) return name;
        }
        if (doc.webkitExitFullscreen() !== undefined || doc.webkitCancelFullScreen() !== undefined) return 'legacy exit';
        for (const receiver of [doc,{}]) {
          const result = doc.exitFullscreen.call(receiver);
          if (!(result instanceof Promise)) return 'promise';
          try { await result; return 'resolved'; } catch (e) { if (!(e instanceof TypeError)) return 'rejection'; }
        }
      }
      return Document.prototype[Symbol.unscopables].fullscreen === true &&
        check(root, ShadowRoot.prototype, 'fullscreenElement', null, true) && !('webkitFullscreenElement' in root);
    })()`);
    expect(result).toBe(true);
  } finally { host.close(); }
}, 15000);

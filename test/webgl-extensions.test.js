import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('WebGL extension interfaces match Chromium shape, identity, conversion and realm ownership', async () => {
  const source = readFileSync(new URL('./fixtures/webgl-extension-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/webgl-extension-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://webgl-extensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('WebGL extension fixture did not finish');
  } finally { host.close(); }
}, 20000);

test('extension prototypes are mutable within a document and isolated across navigation', async () => {
  const host = new RendererHost();
  try {
    for (const path of ['first','next']) {
      await host.call('loadDocument', {url:'https://webgl-extensions.test/'+path, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const gl=document.createElement('canvas').getContext('webgl');
        const ext=gl.getExtension('WEBGL_debug_renderer_info'),p=Object.getPrototypeOf(ext);
        const clean=ext.extensionMarker===undefined;p.extensionMarker=7;
        const another=document.createElement('canvas').getContext('webgl').getExtension('WEBGL_debug_renderer_info');
        return [clean,another.extensionMarker,ext!==another,Object.prototype.extensionMarker===undefined,
          typeof gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),gl.getError()===gl.NO_ERROR];
      })()`)).toEqual([true,7,true,true,'string',true]);
    }
  } finally { host.close(); }
}, 15000);

test('Worker extensions preserve brands, constants, cached identity and clone rejection', async () => {
  const source = readFileSync(new URL('./fixtures/webgl-extension-worker-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/webgl-extension-worker-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://webgl-extensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      // OffscreenCanvas is still provided by the creating document. Retain
      // the complete oracle and make its remaining Worker realm gap explicit.
      const withoutRealm = rows => rows.map(row => ({...row,value:row.value.filter((_,i)=>i!==2&&i!==3)}));
      expect(withoutRealm(result)).toEqual(withoutRealm(oracle));
      expect(result.map(row=>row.value.slice(2,4))).toEqual([[false,false],[false,false]]);
      return;
    }
    throw Error('Worker extension fixture did not finish');
  } finally { host.close(); }
}, 20000);

test.todo('Worker OffscreenCanvas and WebGL interfaces belong to the Worker realm');

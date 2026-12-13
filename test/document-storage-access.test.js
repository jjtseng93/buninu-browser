import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('storage access queries use the active receiver document and its promise realm', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://storage.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const child = frame.contentDocument, childPromise = frame.contentWindow.Promise;
      const detached = document.implementation.createHTMLDocument();
      const rows = [];
      for (const key of ['hasStorageAccess','hasUnpartitionedCookieAccess']) {
        const method = Document.prototype[key];
        const a = method.call(document), b = method.call(document), c = method.call(child);
        const row = [method.length,a !== b,a instanceof Promise,await a,c instanceof childPromise,await c];
        for (const target of [detached,{}]) {
          const promise = method.call(target);
          try { await promise; } catch (e) { row.push([promise instanceof Promise,e.name,e instanceof TypeError,e instanceof DOMException]); }
        }
        rows.push(row);
      }
      frame.remove();
      try { await document.hasStorageAccess.call(child); } catch (e) { rows.push(e.name); }
      return rows;
    })()`);
    const row = [0,true,true,true,true,true,[true,'InvalidStateError',false,true],[true,'TypeError',true,false]];
    expect(result).toEqual([row,row,'InvalidStateError']);
  } finally { await host.close(); }
},20000);

test('storage access excludes insecure and opaque documents, even if the public flag is overwritten', async () => {
  const host = new RendererHost();
  try {
    for (const url of ['http://storage.test/','about:blank']) {
      await host.call('loadDocument',{url,source:'<!doctype html><body>'});
      expect(await host.call('evaluate', `(async () => {
        Object.defineProperty(window,'isSecureContext',{value:true});
        return [await document.hasStorageAccess(),await document.hasUnpartitionedCookieAccess()];
      })()`)).toEqual([false,false]);
    }
  } finally { await host.close(); }
},20000);

test('an opaque sandbox cannot report unpartitioned access under a secure parent', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://storage.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      addEventListener('message', e => resolve([e.origin,e.data]), {once:true});
      frame.srcdoc = "<script>document.hasStorageAccess().then(v => parent.postMessage(v, '*'))</script>";
      document.body.append(frame);
    })`)).toEqual(['null',false]);
  } finally { await host.close(); }
},20000);

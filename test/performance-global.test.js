import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Performance uses branded globals, realm-local cloning and distinct entry ids', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const describe = () => {
        const owner = typeof window === 'undefined' ? WorkerGlobalScope.prototype : window;
        const {get, set} = Object.getOwnPropertyDescriptor(owner, 'performance');
        const first = performance.mark('a'), second = performance.measure('b');
        const original = performance;
        let wrong, uncloneable;
        try { get.call({}); } catch (e) { wrong = e instanceof TypeError; }
        try { performance.mark('bad', {detail:{bad:Symbol()}}); }
        catch (e) { uncloneable = e instanceof DOMException && e.name === 'DataCloneError'; }
        const fields = [Object.getPrototypeOf(Performance) === EventTarget, get.call(self) === original,
          wrong, uncloneable, first.id > 0, second.id > first.id, first.toJSON().id === first.id,
          Object.prototype.toString.call(new PerformanceObserver(() => {})),
          !Object.getOwnPropertyDescriptor(PerformanceObserver, 'prototype').writable,
          [PerformanceObserver, PerformanceEntry, PerformanceObserverEntryList].every(C =>
            Object.getPrototypeOf(C) === Function.prototype && Object.getPrototypeOf(C.prototype) === Object.prototype)];
        set.call(self, 'own');
        fields.push(self.performance === 'own', get.call(self) === original);
        return fields;
      };
      const child = document.body.appendChild(document.createElement('iframe')).contentWindow;
      const read = Object.getOwnPropertyDescriptor(window, 'performance').get;
      const borrowed = read.call(child) === child.performance && read.call(frames) === performance;
      const url = URL.createObjectURL(new Blob(['postMessage((' + describe.toString() + ')())'], {type:'text/javascript'}));
      const worker = new Worker(url);
      const answer = await new Promise((resolve, reject) => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = event => reject(new Error(event.message));
      });
      worker.terminate();
      URL.revokeObjectURL(url);
      return [borrowed, answer, describe()];
    })()`);
    const expected = [true,true,true,true,true,true,true,'[object PerformanceObserver]',true,true,true,true];
    expect(result).toEqual([true,expected,expected]);
  } finally { host.close(); }
}, 25000);

import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('visibility and navigation state distinguish active, inert and removed documents', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://visibility.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const keys = ['hidden','visibilityState','webkitHidden','webkitVisibilityState','prerendering','wasDiscarded'];
      const read = d => keys.map(k => d[k]);
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const child = frame.contentDocument;
      const states = [read(document),read(child),read(document.implementation.createHTMLDocument()),
        read(new DOMParser().parseFromString('<p>', 'text/html'))];
      const hidden = Object.getOwnPropertyDescriptor(Document.prototype,'hidden').get;
      const before = hidden.call(child);
      frame.remove();
      states.push(read(child));
      const shape = keys.map(k => {
        const d = Object.getOwnPropertyDescriptor(Document.prototype,k);
        if (!d || !d.enumerable || !d.configurable || d.set) return false;
        try { d.get.call({}); } catch (e) { return e instanceof TypeError; }
        return false;
      });
      return [states, before, hidden.call(child), shape];
    })()`);
    const visible = [false,'visible',false,'visible',false,false];
    const hidden = [true,'hidden',true,'hidden',false,false];
    expect(result).toEqual([[visible,visible,hidden,hidden,hidden],false,true,Array(6).fill(true)]);
  } finally { await host.close(); }
},20000);

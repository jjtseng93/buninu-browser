import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('document titles normalize ASCII whitespace on read and follow live title elements', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://title.test/',source:'<!doctype html><body>'});
    const source = "  A\n  B \t\f C  \u00a0 ";
    expect(await host.call('evaluate', `(() => {
      document.title = ${JSON.stringify(source)};
      const title = document.querySelector('title');
      const result = [document.title, title.textContent];
      title.firstChild.data = 'changed';
      title.appendChild(document.createElement('span')).textContent = 'nested';
      result.push(document.title);
      document.head.remove();
      document.title = 'ignored';
      result.push(document.title);
      document.body.innerHTML = '<svg><title>icon</title></svg><title>body</title>';
      result.push(document.title);
      document.title = 'updated';
      return [...result, document.title, new Document().title];
    })()`)).toEqual(['A B C \u00a0', source, 'changed', '', 'body', 'updated', '']);
    expect(await host.call('title')).toBe('updated');
  } finally { host.close(); }
});

test('SVG document title uses the first direct title and creates one before other children', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://title.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      const d = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"><g><title>nested</title></g><title> head <tspan>child</tspan>  more </title></svg>', 'image/svg+xml');
      const values = [d.title];
      d.documentElement.lastChild.remove();
      values.push(d.title);
      d.title = 'new   title';
      const first = d.documentElement.firstChild;
      return [...values, d.title, first.namespaceURI, first.localName, first.textContent];
    })()`)).toEqual(['head child more', '', 'new title', 'http://www.w3.org/2000/svg', 'title', 'new   title']);
  } finally { host.close(); }
});

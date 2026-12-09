import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('a comment walker skips parsed template contents and reaches subsequent siblings', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://template.test/', contentType:'text/html',
      source:'<!doctype html><body><!--before--><template><!--inert--></template><!--after-->'});
    const result = await host.call('evaluate', `(() => {
      const template = document.querySelector('template');
      function comments(root) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
        const values = [];
        for (let node; (node = walker.nextNode());) values.push(node.data);
        return values;
      }
      return [template.firstChild, template.lastChild, comments(document.body), comments(template.content)];
    })()`);
    expect(result).toEqual([null, null, ['before', 'after'], ['inert']]);
  } finally {
    await host.close();
  }
});

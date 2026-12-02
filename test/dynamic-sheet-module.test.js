import {expect, test} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

test('a module awaiting a dynamically inserted stylesheet completes without a resize or geometry read', async () => {
  const requests = [];
  const renderer = await createPageRenderer({
    fetchResource: async url => {
      requests.push(url);
      return {ok:true, url, body:new TextEncoder().encode('body { color: red }')};
    },
  });
  let timer;
  try {
    renderer.setScripting('host');
    await renderer.loadDocument({url:'https://sheet.test/', contentType:'text/html', source:
      '<script type="module">await new Promise(resolve => { const link = document.createElement("link");' +
      'link.rel="stylesheet"; link.href="theme.css"; link.onload=resolve; document.head.append(link); });' +
      'document.title="Ready";</script>'});
    await Promise.race([renderer.whenLoaded(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error("Module is still waiting for the stylesheet")), 1500);
    })]);
    expect(requests).toEqual(['https://sheet.test/theme.css']);
    expect(await renderer.evaluate('document.title')).toBe('Ready');
  } finally {clearTimeout(timer); renderer.dispose();}
});

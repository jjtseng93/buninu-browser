import {setTimeout, clearTimeout} from 'node:timers';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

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
  process.stdout.write(JSON.stringify({requests, title:await renderer.evaluate('document.title')}));
} finally {clearTimeout(timer); renderer.dispose();}

import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {RendererHost} from '../lib/renderer/host.js';

test('HTML, SVG and MathML keep nonce properties separate from content attributes', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://nonce.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const nodes = [document.createElement("script"), document.createElementNS("http://www.w3.org/2000/svg","svg"),
        document.createElementNS("http://www.w3.org/1998/Math/MathML","math")];
      return nodes.map((node,index) => {
        const proto = [HTMLElement, SVGElement, MathMLElement][index].prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto,"nonce");
        const values = [node.nonce, descriptor.enumerable, descriptor.configurable];
        node.setAttribute("nonce","initial");
        values.push(node.nonce);
        node.nonce = "private";
        values.push(node.getAttribute("nonce"),node.cloneNode().nonce,document.importNode(node).nonce);
        node.setAttribute("nonce","");
        values.push(node.nonce);
        node.getAttributeNode("nonce").value = "changed";
        values.push(node.nonce);
        node.removeAttribute("nonce");
        values.push(node.nonce);
        for (const fn of [()=>descriptor.get.call(nodes[(index+1)%3]),()=>node.nonce=Symbol()]) {
          try { fn(); values.push(false); } catch (e) { values.push(e instanceof TypeError); }
        }
        return values;
      });
    })()`);
    expect(result).toEqual(Array(3).fill(['',true,true,'initial','initial','private','private','private','changed','',true,true]));
  } finally { host.close(); }
});

test('response policy hides connected nonces while keeping script access and detached attributes', async () => {
  const server = Bun.serve({port:0,fetch(req) {
    const headers = {'content-type':'text/html'};
    if (req.url.endsWith('/policy')) headers['content-security-policy'] = "default-src 'self'";
    return new Response('<!doctype html><script nonce="initial"></script><body>',{headers});
  }});
  const browser = await createBrowser({spareRenderer:false});
  try {
    for (const policy of [true,false]) {
      await browser.context.navigate(new URL(policy?'/policy':'/plain',server.url).href);
      expect(await browser.context.evaluate(`(() => {
        const script = document.querySelector('script');
        const div = document.createElement('div');
        div.setAttribute('nonce','dynamic');
        const detached = div.getAttribute('nonce');
        document.body.append(div);
        return [script.nonce,script.getAttribute('nonce'),script.cloneNode().nonce,detached,div.nonce,div.getAttribute('nonce')];
      })()`)).toEqual(['initial',policy?'':'initial','initial','dynamic','dynamic',policy?'':'dynamic']);
    }
  } finally {browser.close();server.stop(true);}
},15000);

test('a nonce-authorized module can activate a form through mapped, static and delayed imports', async () => {
  const paths = [];
  const modules = new Map([
    ['/entry.js', "export {start} from './child.js'"],
    ['/child.js', "export const start = () => import('./lazy.js')"],
    ['/lazy.js', `
      const input = document.querySelector('textarea'), button = document.querySelector('button');
      input.addEventListener('input', () => { button.disabled = !input.value.trim(); });
      window.submits = 0;
      button.form.addEventListener('submit', event => {
        event.preventDefault();
        if (event.submitter === button) submits++;
      });`],
  ]);
  const host = new RendererHost({fetch: async url => {
    const path = new URL(url).pathname;
    paths.push(path);
    return new Response(modules.get(path), {headers:{'content-type':'text/javascript'}});
  }});
  const evaluate = source => host.call('evaluate', source);
  try {
    await host.call('loadDocument', {url:'https://modules.test/', hideNonces:true,
      contentPolicies:["script-src 'nonce-allowed'"],
      source:`<!doctype html>
        <script type="importmap" nonce="allowed">{"imports":{"app:entry":"/entry.js"}}</script>
        <script nonce="allowed">
          window.blocked = [];
          document.addEventListener('securitypolicyviolation', e => blocked.push(e.blockedURI));
        </script>
        <script type="module" nonce="allowed" id="main">
          window.startApp = async () => { const {start} = await import('app:entry'); await start(); };
        </script>
        <script type="module" nonce="wrong" src="/wrong.js"></script>
        <script type="module" src="/missing.js"></script>
        <form><textarea></textarea><button disabled><svg width="24" height="24"></svg></button></form>`});
    await host.call('whenLoaded');
    expect(await evaluate(`(async () => {
      const script = document.querySelector('#main');
      const hidden = script.getAttribute('nonce') === '';
      script.nonce = 'changed';
      script.remove();
      await startApp();
      document.querySelector('textarea').focus();
      return [hidden, document.querySelector('button').disabled, blocked.sort()];
    })()`)).toEqual([true, true, ['https://modules.test/missing.js','https://modules.test/wrong.js']]);
    expect(paths).toEqual(['/entry.js','/child.js','/lazy.js']);
    await host.call('type','hello');
    expect(await evaluate("document.querySelector('button').disabled")).toBeFalse();
    const [x,y] = await evaluate(`(() => {
      const r = document.querySelector('svg').getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    })()`);
    await host.call('click', x, y);
    expect(await evaluate('submits')).toBe(1);
  } finally { await host.close(); }
},20000);

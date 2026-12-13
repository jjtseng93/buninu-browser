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

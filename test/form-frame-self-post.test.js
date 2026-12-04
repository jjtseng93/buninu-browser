import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const form = '<form id=f action="https://forms.test/submit" method=post accept-charset=big5><input name=q value="中文"></form>';

function createHost() {
  const requests = [], navigations = [];
  const host = new RendererHost({timeout:15000,
    onNavigate:(...args)=>navigations.push(args),
    network:new NetworkService({fetch:async(url, init)=>{
      requests.push({url:String(url), method:init.method, headers:new Headers(init.headers), body:init.body});
      return new Response(form, {headers:{'content-type':'text/html; charset=utf-8', 'cache-control':'max-age=3600'}});
    }}),
  });
  return {host, requests, navigations};
}

test('iframe self POST preserves encoded bodies and the parent across repeated form submissions', async()=>{
  const {host, requests, navigations} = createHost();
  try {
    await host.call('loadDocument', {url:'https://forms.test/', source:'<iframe id=frame src=/initial></iframe>'});
    await host.call('whenLoaded');
    for (const target of ['', '_self']) for (const enctype of ['application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data']) {
      expect(await host.call('evaluate', `new Promise(resolve=>{
        const frame=document.getElementById('frame'), form=frame.contentDocument.getElementById('f');
        frame.onload=()=>resolve(location.href);
        form.target=${JSON.stringify(target)}; form.enctype=${JSON.stringify(enctype)}; form.submit();
      })`)).toBe('https://forms.test/');
      const request=requests.at(-1);
      expect(request.method).toBe('POST');
      expect(request.headers.get('content-type')).toStartWith(enctype);
      expect(request.headers.get('origin')).toBe('https://forms.test');
      expect(request.headers.get('sec-fetch-dest')).toBe('iframe');
      const body=Buffer.from(request.body).toString('latin1');
      if(enctype==='application/x-www-form-urlencoded') expect(body).toBe('q=%A4%A4%A4%E5');
      else if(enctype==='text/plain') expect(body).toBe('q=\xa4\xa4\xa4\xe5\r\n');
      else expect(body).toContain('\r\n\r\n\xa4\xa4\xa4\xe5\r\n');
    }
    expect(requests.map(request=>request.method)).toEqual(['GET', ...Array(6).fill('POST')]);
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

test('a form inside a srcdoc iframe carries POST to its own navigation', async()=>{
  const {host, requests, navigations} = createHost();
  try {
    const source='<iframe id=frame srcdoc="'+form.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></iframe>';
    await host.call('loadDocument', {url:'https://forms.test/', source});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `new Promise(resolve=>{
      const frame=document.getElementById('frame');
      frame.onload=()=>resolve(frame.contentWindow.location.href);
      frame.contentDocument.getElementById('f').submit();
    })`)).toBe('https://forms.test/submit');
    expect(requests.length).toBe(1);
    expect(requests[0].method).toBe('POST');
    expect(Buffer.from(requests[0].body).toString()).toBe('q=%A4%A4%A4%E5');
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

for (const kind of ['sandbox', 'data']) test(`an opaque ${kind} iframe self POST does not acquire its parent's request origin`, async()=>{
  const {host, requests, navigations} = createHost();
  try {
    const child = form+'<script>addEventListener("message", event=>{if(event.data==="submit")document.getElementById("f").submit()})</script>';
    const source = kind==='sandbox'
      ? `<iframe id=frame sandbox="allow-scripts allow-forms" srcdoc="${Bun.escapeHTML(child)}"></iframe>`
      : `<iframe id=frame src="data:text/html,${encodeURIComponent(child)}"></iframe>`;
    await host.call('loadDocument', {url:'https://forms.test/parent', source});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `document.getElementById('frame').contentDocument`)).toBeNull();
    expect(await host.call('evaluate', `new Promise(resolve=>{
      const frame=document.getElementById('frame');
      frame.onload=()=>resolve(location.href);
      frame.contentWindow.postMessage('submit','*');
    })`)).toBe('https://forms.test/parent');
    expect(requests.length).toBe(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].headers.get('origin')).toBe('null');
    // Match the existing opaque-frame network policy: never borrow the
    // embedding document's URL to supply a referrer for an opaque sender.
    expect(requests[0].headers.get('referer')).toBeNull();
    expect(Buffer.from(requests[0].body).toString()).toBe('q=%A4%A4%A4%E5');
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

test('parent POST to an opaque named target keeps the initiating parent origin', async()=>{
  const {host, requests, navigations} = createHost();
  try {
    const source='<iframe id=frame name=result sandbox srcdoc="initial"></iframe>'+form.replace('id=f', 'id=f target=result');
    await host.call('loadDocument', {url:'https://forms.test/parent', source});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `new Promise(resolve=>{
      document.getElementById('frame').onload=()=>resolve(location.href);
      document.getElementById('f').submit();
    })`)).toBe('https://forms.test/parent');
    expect(requests.length).toBe(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].headers.get('origin')).toBe('https://forms.test');
    expect(requests[0].headers.get('referer')).toBe('https://forms.test/parent');
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

for (const policy of ['cancel', 'remove']) test(`iframe POST does not fetch after its navigation handler chooses to ${policy}`, async()=>{
  const {host, requests, navigations} = createHost();
  try {
    await host.call('loadDocument', {url:'https://forms.test/', source:`<iframe id=frame data-buninu-navigation srcdoc="${Bun.escapeHTML(form)}"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(()=>{
      const frame=document.getElementById('frame');
      let intercepted=null;
      frame.addEventListener('buninu-navigation', event=>{
        intercepted={url:event.detail.url,prototype:Object.getPrototypeOf(event.detail),constructor:typeof event.detail.constructor};
        ${policy==='cancel'?'event.preventDefault()':'frame.remove()'};
      });
      frame.contentDocument.getElementById('f').submit();
      return intercepted;
    })()`)).toEqual({url:'https://forms.test/submit',prototype:null,constructor:'undefined'});
    // A completed later request acts as a host/network barrier; no timing
    // timeout is used to turn a missing asynchronous notification into success.
    await host.call('evaluate', `fetch('/barrier').then(response=>response.text())`);
    expect(requests.map(({url,method})=>[url,method])).toEqual([['https://forms.test/barrier','GET']]);
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

test('iframe POST to its current URL with a fragment performs a request instead of only scrolling', async()=>{
  const {host, requests, navigations} = createHost();
  try {
    await host.call('loadDocument', {url:'https://forms.test/', source:'<iframe id=frame src=/initial></iframe>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `new Promise(resolve=>{
      const frame=document.getElementById('frame'), form=frame.contentDocument.getElementById('f');
      frame.onload=()=>resolve(location.href);
      form.action='https://forms.test/initial#target'; form.submit();
    })`)).toBe('https://forms.test/');
    expect(requests.map(request=>request.method)).toEqual(['GET','POST']);
    expect(requests[1].url.split('#')[0]).toBe('https://forms.test/initial');
    expect(Buffer.from(requests[1].body).toString()).toBe('q=%A4%A4%A4%E5');
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

test('a sandbox without allow-forms still blocks iframe self POST', async()=>{
  const {host, requests, navigations} = createHost();
  try {
    await host.call('loadDocument', {url:'https://forms.test/', source:`<iframe id=frame sandbox="allow-scripts allow-same-origin" srcdoc="${Bun.escapeHTML(form)}"></iframe>`});
    await host.call('whenLoaded');
    await host.call('evaluate', `document.getElementById('frame').contentDocument.getElementById('f').submit()`);
    await host.call('evaluate', `fetch('/barrier').then(response=>response.text())`);
    expect(requests.map(({url,method})=>[url,method])).toEqual([['https://forms.test/barrier','GET']]);
    expect(navigations).toEqual([]);
  } finally {await host.close();}
}, 30000);

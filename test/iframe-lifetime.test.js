import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('removed iframe realms stop queued and newly requested work before the next paint', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize', 320, 200, 1);
    await host.call('loadDocument', {url:'https://example.test/',contentType:'text/html',source:'<body></body>'});
    expect(await host.call('evaluate', `
      globalThis.calls = [];
      globalThis.frame = document.createElement('iframe');
      document.body.append(frame);
      globalThis.child = frame.contentWindow;
      globalThis.saved = child.document.createElement('div');
      saved.id = 'saved'; child.document.body.append(saved);
      // Layout queues an asynchronous child resize; removal must cancel its
      // effects as well as ordinary page tasks.
      globalThis.frameWidth = frame.getBoundingClientRect().width;
      child.setTimeout(() => calls.push('queued timeout'), 0);
      child.setInterval(() => calls.push('queued interval'), 10);
      child.requestAnimationFrame(() => calls.push('queued animation'));
      child.requestIdleCallback(() => calls.push('queued idle'), {timeout:1});
      child.addEventListener('message', () => calls.push('queued message'));
      child.postMessage('queued', '*');
      frame.remove();
      globalThis.handles = [
        child.setTimeout(() => calls.push('late timeout'), 0),
        child.setInterval(() => calls.push('late interval'), 10),
        child.requestAnimationFrame(() => calls.push('late animation')),
        child.requestIdleCallback(() => calls.push('late idle'), {timeout:1})
      ];
      child.postMessage('late', '*');
      globalThis.inactiveFrame = child.document.createElement('iframe');
      child.document.body.append(inactiveFrame);
      // Visibility is not lifetime: a connected hidden document still runs.
      globalThis.hidden = document.createElement('iframe');
      hidden.style.display = 'none'; document.body.append(hidden);
      hidden.contentWindow.setTimeout(() => calls.push('connected timeout'), 0);
      [frame.contentWindow === null, handles.every(id => typeof id === 'number'), inactiveFrame.contentWindow === null, frameWidth > 0];
    `)).toEqual([true, true, true, true]);
    await Bun.sleep(180);
    expect(await host.call('evaluate', 'calls')).toEqual(['connected timeout']);
    expect(await host.call('evaluate', `saved.isConnected && child.document.getElementById('saved') === saved &&
      saved.parentElement === child.document.body`)).toBe(true);
  } finally { host.close(); }
}, 20000);

test('reinsertion gets a fresh child and stale tasks/load events cannot revive the old child', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize', 320, 200, 1);
    await host.call('loadDocument', {url:'https://example.test/',contentType:'text/html',source:'<body></body>'});
    expect(await host.call('evaluate', `
      globalThis.calls = []; globalThis.loads = 0;
      globalThis.holder = document.createElement('div'); document.body.append(holder);
      globalThis.frame = document.createElement('iframe');
      frame.onload = () => loads++;
      holder.append(frame);
      globalThis.firstLoads = loads;
      globalThis.old = frame.contentWindow;
      const before = [old.closed, old.opener, window.closed];
      old.opener = null;
      const retainedSetter = typeof Object.getOwnPropertyDescriptor(old, 'opener').set;
      old.opener = 'assigned';
      old.marker = 'old';
      old.document.body.textContent = 'old';
      old.setTimeout(() => calls.push('old'), 0);
      holder.remove(); document.body.append(holder);
      globalThis.bothLoads = loads;
      globalThis.fresh = frame.contentWindow;
      fresh.document.body.textContent = 'fresh';
      fresh.document.body.style.background = 'rgb(0, 255, 0)';
      fresh.setTimeout(() => calls.push('fresh'), 0);
      [old !== fresh, old.marker, fresh.document.body.textContent, before, retainedSetter, old.closed, old.opener, fresh.closed, fresh.opener];
    `)).toEqual([true, 'old', 'fresh', [false, null, false], 'function', true, 'assigned', false, null]);
    await Bun.sleep(180);
    // Each new browsing context already fired its initial load on insertion.
    expect(await host.call('evaluate', '[firstLoads, bothLoads]')).toEqual([1, 2]);
    expect(await host.call('evaluate', '[calls, loads, frame.contentWindow === fresh]'))
      .toEqual([['fresh'], 2, true]);
  } finally { host.close(); }
}, 20000);

test('removing an outer iframe disposes descendants in the same DOM operation', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize', 320, 200, 1);
    await host.call('loadDocument', {url:'https://example.test/',contentType:'text/html',source:'<body></body>'});
    expect(await host.call('evaluate', `
      globalThis.calls = [];
      globalThis.outer = document.createElement('iframe'); document.body.append(outer);
      globalThis.child = outer.contentWindow;
      globalThis.inner = child.document.createElement('iframe'); child.document.body.append(inner);
      globalThis.grandchild = inner.contentWindow;
      grandchild.setTimeout(() => calls.push('queued'), 0);
      outer.remove();
      grandchild.requestIdleCallback(() => calls.push('late'));
      child.setTimeout(() => calls.push('parent'), 0);
      typeof grandchild.setInterval(() => calls.push('interval'), 10);
    `)).toBe('number');
    await Bun.sleep(180);
    expect(await host.call('evaluate', 'calls')).toEqual([]);
  } finally { host.close(); }
}, 20000);

test('destroying a frame does not dispatch custom element reactions into its discarded realm', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://example.test/',contentType:'text/html',source:'<body></body>'});
    expect(await host.call('evaluate', `(() => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const child = frame.contentWindow, seen = [];
      child.customElements.define('x-lifetime', class extends child.HTMLElement {
        disconnectedCallback() { seen.push(this.id); }
      });
      const first = child.document.createElement('x-lifetime');
      first.id = 'removed';
      child.document.body.append(first);
      first.remove();
      first.id = 'discarded';
      child.document.body.append(first);
      frame.remove();
      return seen;
    })()`)).toEqual(['removed']);
  } finally { host.close(); }
}, 20000);

test('explicit blank frame navigations replace the document but relayout and masked src changes keep it', async () => {
  const host = new RendererHost({timeout:12000});
  try {
    await host.call('loadDocument', {url:'https://example.test/',contentType:'text/html',source:'<body><iframe id="child"></iframe>'});
    await host.call('whenLoaded');
    const observed = await host.call('evaluate', `(async()=>{
      const frame=document.getElementById('child');
      const proxy=frame.contentWindow;
      const next=async(name,src)=>{
        const old=frame.contentDocument;
        const ready = new Promise(resolve=>{frame.onload=()=>resolve(true)});
        frame.setAttribute(name,src);
        const ok=await Promise.race([ready,new Promise(r=>setTimeout(()=>r(false),1800))]);
        return [ok,frame.contentDocument!==old,proxy===frame.contentWindow];
      };
      const values=[await next('src','about:blank'),await next('src','about:blank'),await next('srcdoc','<p>hi</p>')];
      const doc=frame.contentDocument;
      let fired=0;
      frame.onload=()=>fired++;
      frame.src='about:blank#masked';
      frame.style.width='240px';
      frame.title='new';
      frame.getBoundingClientRect();
      await new Promise(r=>setTimeout(r,80));
      return [values,doc===frame.contentDocument,fired];
    })()`);
    expect(observed).toEqual([[[true,true,true],[true,true,true],[true,true,true]],true,0]);
  } finally {host.close();}
},16000);

test('closing a replacement document stream fires load on the owning iframe once',async()=>{
  const host=new RendererHost({timeout:18000});
  try{
    await host.call('loadDocument',{url:'https://frame.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const f=document.createElement('iframe'),events=[];
      await new Promise(resolve=>{f.onload=resolve;document.body.append(f)});
      f.onload=()=>events.push(f.contentDocument.body.textContent);
      f.contentDocument.write('<body><p>new document</p>');
      f.contentDocument.addEventListener('DOMContentLoaded',()=>events.push('ready'));
      f.contentWindow.addEventListener('load',()=>events.push('inner'));
      f.contentDocument.close();
      f.contentDocument.close();
      await new Promise(resolve=>setTimeout(resolve,60));
      return events;
    })()`)).toEqual(['ready','inner','new document']);
  }finally{await host.close()}
},25000);

test('initial blank iframes synchronously expose the complete document, without late window events', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://frame.test/path/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async()=>{
      const events = [];
      for (const src of [null, '', 'about:blank', 'about:blank#anchor', 'about:blank?key']) {
        const f = document.createElement('iframe');
        if (src !== null) f.src = src;
        f.onload = () => events.push([f.contentDocument.location.href, f.contentDocument.readyState,
          f.contentDocument.baseURI, f.contentWindow.origin]);
        document.body.append(f);
        events.push('returned');
        for (const type of ['load', 'pageshow']) f.contentWindow.addEventListener(type, () => events.push(type));
      }
      await new Promise(r => setTimeout(r, 75));
      return events;
    })()`);
    expect(result).toEqual(['about:blank','about:blank','about:blank','about:blank#anchor','about:blank?key']
      .flatMap(url => [[url, 'complete', 'https://frame.test/path/', 'https://frame.test'], 'returned']));
  } finally { host.close(); }
}, 24000);

test('an onload listener assigned after insertion observes the replacement Blob document only', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://frame.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async()=>{
      const f = document.createElement('iframe'), events = [];
      f.hidden = true;
      document.body.append(f);
      const url = URL.createObjectURL(new Blob(['<!doctype html><p>new</p>'], {type:'text/html'}));
      const loaded = new Promise(resolve => f.onload = () => {
        events.push(f.contentDocument.body.textContent);
        if (f.contentWindow.location.href === url) resolve();
      });
      f.src = url;
      await Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 2500))]);
      URL.revokeObjectURL(url);
      return events;
    })()`);
    expect(result).toEqual(['new']);
  } finally { host.close(); }
}, 24000);

test('document.open during iframe load does not recursively fire another iframe load', async () => {
  const host = new RendererHost({timeout:16000});
  try {
    await host.call('loadDocument', {url:'https://frame.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(async()=>{
      const f = document.createElement('iframe');
      let count = 0;
      f.onload = () => {
        if (++count !== 1) return;
        const doc = f.contentDocument;
        doc.open();
        doc.write('<p>replacement</p>');
        doc.close();
      };
      document.body.append(f);
      await new Promise(resolve => setTimeout(resolve, 75));
      return [count, f.contentDocument.body.textContent, f.contentDocument.readyState];
    })()`)).toEqual([1,'replacement','complete']);
  } finally { host.close(); }
}, 20000);

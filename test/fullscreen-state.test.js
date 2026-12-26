import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('only active documents enable fullscreen and state accessors enforce their brands', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://fullscreen.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const inert = document.implementation.createHTMLDocument();
      const root = document.createElement('div').attachShadow({mode:'open'});
      const check = (receiver, proto, key, expected, writable) => {
        const d = Object.getOwnPropertyDescriptor(proto,key);
        if (!d?.configurable || !d.enumerable || !!d.set !== writable) return false;
        if (writable) d.set.call(receiver, 1);
        for (const fn of [d.get,d.set]) {
          if (!fn) continue;
          try { fn.call(document.createDocumentFragment()); return false; }
          catch (e) { if (!(e instanceof TypeError)) return false; }
        }
        return receiver[key] === expected;
      };
      for (const doc of [document,inert]) {
        for (const name of ['fullscreenEnabled','fullscreen','fullscreenElement','webkitFullscreenEnabled',
          'webkitFullscreenElement','webkitIsFullScreen','webkitCurrentFullScreenElement']) {
          const expected = name.endsWith('Element') ? null : doc === document && name.endsWith('Enabled');
          if (!check(doc, Document.prototype, name, expected, !name.startsWith('webkit'))) return name;
        }
        if (doc.webkitExitFullscreen() !== undefined || doc.webkitCancelFullScreen() !== undefined) return 'legacy exit';
        for (const receiver of [doc,{}]) {
          const result = doc.exitFullscreen.call(receiver);
          if (!(result instanceof Promise)) return 'promise';
          try { await result; return 'resolved'; } catch (e) { if (!(e instanceof TypeError)) return 'rejection'; }
        }
      }
      return Document.prototype[Symbol.unscopables].fullscreen === true &&
        check(root, ShadowRoot.prototype, 'fullscreenElement', null, true) && !('webkitFullscreenElement' in root);
    })()`);
    expect(result).toBe(true);
  } finally { host.close(); }
}, 15000);

test('fullscreen uses the top layer, consumes real activation and restores viewport paint and hits', async () => {
  const host = new RendererHost();
  const call = (...args) => host.call(...args);
  const evaluate = code => call('evaluate',code);
  try {
    await call('resize',400,230,1);
    await call('loadDocument', {url:'https://fullscreen.test/',source:`<!doctype html>
      <style>
        body{margin:0;background:#283047}
        #surface{position:absolute;left:14px;top:12px;width:180px;height:78px;background:#067}
        #surface:fullscreen{background:#2355b8}
        #sheet{width:120px;height:64px;padding:0}
      </style>
      <main id="surface"><button>Enter</button></main><dialog id="sheet">OK</dialog>
      <script>
        const events=[];
        for(const type of ['fullscreenchange','fullscreenerror'])document.addEventListener(type,e=>{
          events.push([e.type,e.target.id,e.isTrusted,e.bubbles,e.composed,e.cancelable]);
        });
        surface.onclick=()=>{ window.pending=surface.requestFullscreen().then(()=>events.push('resolved')); };
        onkeydown=e=>{if(e.key==='Escape')e.preventDefault()};
      </script>`});
    await call('whenLoaded');
    const initial = await call('screenshot');
    expect(await evaluate(`(async()=>{
      const error=new Promise(resolve=>document.onfullscreenerror=()=>resolve(true));
      const rejected=await surface.requestFullscreen().catch(e=>e instanceof TypeError);
      return [rejected,await error,document.fullscreenElement];
    })()`)).toEqual([true,true,null]);
    for (const phase of ['down','up']) await call('click',110,40,{phase});
    await evaluate('pending');
    const opened = await call('screenshot');
    expect(opened).not.toBe(initial);
    expect(await evaluate(`[document.fullscreenElement===surface, document.fullscreen, surface.matches(':fullscreen:modal'),
      surface.offsetWidth, surface.offsetHeight,document.elementFromPoint(370,180)===surface,
      navigator.userActivation.isActive]`)).toEqual([true,true,true,400,230,true,false]);
    await evaluate('sheet.showModal()');
    expect(await evaluate('document.elementFromPoint(200,115)===sheet')).toBe(true);
    await evaluate('sheet.close()');
    await call('press','Escape');
    expect(await evaluate('document.fullscreenElement')).toBeNull();
    expect(await call('screenshot')).toBe(initial);
    expect(await evaluate('events.slice(0,3)')).toEqual([
      ['fullscreenerror','surface',true,true,true,false],
      'resolved', ['fullscreenchange','surface',true,true,true,false],
    ]);
  } finally { host.close(); }
}, 16000);

test('fullscreen retargets a closed shadow root and clears flags on removal', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://fullscreen.test/',source:'<!doctype html><div id="host"></div>'});
    await host.call('evaluate',`
      const root=host.attachShadow({mode:'closed'}),inner=document.createElement('main');
      root.appendChild(inner);
      onkeydown=e=>{ if(e.key==='f')window.pending=inner.requestFullscreen({keyboardLock:'browser'}); };
    `);
    await host.call('press','f');
    expect(await host.call('evaluate',`pending.then(()=>[root.fullscreenElement===inner,document.fullscreenElement===host,
      host.matches(':fullscreen'),inner.matches(':fullscreen')])`)).toEqual([true,true,true,true]);
    await host.call('press','Escape',{eventType:'keydown'});
    await host.call('press','Escape',{eventType:'keyup'});
    expect(await host.call('evaluate',`[document.fullscreen, !!host.remove(), document.fullscreen, root.fullscreenElement]`))
      .toEqual([true,false,false,null]);
  } finally { host.close(); }
},15000);

test('iframe fullscreen changes arrive in tree order and discarded documents keep their last state', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://fullscreen.test/',source:'<!doctype html><iframe id=f></iframe>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`
      const child = f.contentDocument, target = child.body, log = [];
      document.onfullscreenchange = e => log.push(['parent', e.isTrusted, document.fullscreen]);
      child.onfullscreenchange = e => log.push(['child', e.isTrusted, child.fullscreen]);
      onkeydown = () => {
        window.pending = new Promise(resolve => child.addEventListener('fullscreenchange', resolve, {once:true}));
        window.request = target.requestFullscreen();
      };
    `);
    await host.call('press','f');
    expect(await host.call('evaluate',`Promise.all([request,pending]).then(() =>
      [log, document.fullscreenElement===f,child.fullscreenElement===target])`))
      .toEqual([[['parent',true,true],['child',true,true]],true,true]);
    expect(await host.call('evaluate',`(async () => {
      const changed = new Promise(resolve => document.addEventListener('fullscreenchange', resolve, {once:true}));
      f.remove();
      await changed;
      return [log, document.fullscreen, child.fullscreenElement===target, child.body===target,child.fullscreenEnabled];
    })()`)).toEqual([[['parent',true,true],['child',true,true],['parent',true,false]],false,true,true,false]);
  } finally { host.close(); }
}, 15000);

test('a pending fullscreen request rejects when the iframe is removed', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://fullscreen.test/',source:'<!doctype html><iframe id=f></iframe>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`
      onkeydown = () => {
        const child = f.contentDocument;
        window.pending = child.body.requestFullscreen().then(()=>'resolved', e=>e.name);
        f.remove();
      };
    `);
    await host.call('press','f');
    expect(await host.call('evaluate','pending')).toBe('TypeError');
    expect(await host.call('evaluate','document.fullscreen')).toBe(false);
  } finally { host.close(); }
}, 15000);

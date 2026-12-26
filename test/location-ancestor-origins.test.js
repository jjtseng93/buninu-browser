import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Location ancestor origins preserve snapshots, frame order, interface realms and lifetime', async () => {
  const source = readFileSync(new URL('./fixtures/location-ancestor-origins-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/location-ancestor-origins-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://ancestor-origins.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 300; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      // Keep the raw Chromium oracle, including existing platform differences.
      const separate = new Set(['index-writes']);
      expect(result.filter(row => !separate.has(row.name))).toEqual(oracle.filter(row => !separate.has(row.name)));
      const value = name => result.find(row => row.name === name).value;
      // Preserve Web IDL readonly indexed-property rejection. This Chromium
      // build instead returns true for Reflect writes but ignores the values.
      expect(value('index-writes')).toEqual([false,false,false,false,false,true,['self']]);
      return;
    }
    throw Error('Ancestor origins fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('snapshots use authoritative ancestor origins despite author replacements', async () => {
  const host = new RendererHost();
  try {
    for (const url of ['https://ancestor-origins.test/first', 'http://ancestor-origins.test/next']) {
      await host.call('loadDocument', {url, source:'<!doctype html><body>'});
      expect(await host.call('evaluate', `(()=>{
        const list=location.ancestorOrigins, origin=location.origin;
        window.parent={location:{origin:'author'}};
        location.origin='author';
        const f=document.createElement('iframe');document.body.appendChild(f);
        const child=f.contentWindow.location, kept=child.ancestorOrigins;
        const values=[...kept];f.remove();
        return [list.length,list===location.ancestorOrigins,values[0]===origin,
          kept.length,child.ancestorOrigins.length,kept===child.ancestorOrigins];
      })()`)).toEqual([0,true,true,1,0,false]);
    }
  } finally { host.close(); }
}, 15000);

test('host mode creates unforgeable ancestor origins on each navigation', async () => {
  const host = new RendererHost({args:['--dangerously-allow-host-js']});
  try {
    for (const url of ['https://ancestor-origins.test/one', 'http://ancestor-origins.test/two']) {
      await host.call('loadDocument', {url, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const a=location.ancestorOrigins,d=Object.getOwnPropertyDescriptor(location,'ancestorOrigins');
        return [a.length,a===location.ancestorOrigins,a instanceof DOMStringList,
          d.enumerable,d.configurable,Reflect.set(location,'ancestorOrigins','author')];
      })()`)).toEqual([0,true,true,true,false,false]);
    }
  } finally { host.close(); }
}, 15000);

test('WorkerLocation exposes its own interface prototype and brand',async()=>{
  const script=`
    const proto=WorkerLocation.prototype, read=Object.getOwnPropertyDescriptor(proto,'href').get;
    const rejects=fn=>{try{fn()}catch(e){return e instanceof TypeError}};
    postMessage([location instanceof WorkerLocation,location instanceof Object,
      Object.getPrototypeOf(location)===proto,Object.getPrototypeOf(proto)===Object.prototype,
      Object.prototype.toString.call(location),String(location),read.call(location),
      rejects(()=>read.call({})),rejects(()=>new WorkerLocation()),Reflect.set(location,'href','x'),
      location===self.location,location.origin,location.search,location.hash]);
  `;
  const host=new RendererHost({fetch:async()=>new Response(script,{headers:{'content-type':'text/javascript'}})});
  try{
    const url='https://ancestor-origins.test/worker.js?q=1#test';
    await host.call('loadDocument',{url:'https://ancestor-origins.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const w=new Worker('${url}');w.onerror=e=>resolve(e.message);
      w.onmessage=e=>{resolve(e.data);w.terminate()};
    })`)).toEqual([true,true,true,true,'[object WorkerLocation]',url,url,true,true,false,true,
      'https://ancestor-origins.test','?q=1','#test']);
  }finally{await host.close();}
},15000);

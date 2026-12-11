import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Navigator languages match Chromium FrozenArray ownership, identity and borrowing', async () => {
  const source = readFileSync(new URL('./fixtures/navigator-languages-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/navigator-languages-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://languages.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('Navigator languages fixture did not finish');
  } finally { host.close(); }
}, 15000);

test('Workers use trusted language data and navigation isolates the mutable Array prototype', async () => {
  const host = new RendererHost();
  try {
    for (const path of ['first','next']) {
      await host.call('loadDocument', {url:'https://languages.test/'+path, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(async()=>{
        const a=navigator.languages,language=navigator.language,clean=a.languageMarker===undefined;
        Object.getPrototypeOf(a).languageMarker='document';
        Object.defineProperty(navigator,'languages',{value:['author']});
        Object.defineProperty(navigator,'language',{value:'author'});
        const workers=[];
        for(const type of ['classic','module'])workers.push(await new Promise((resolve,reject)=>{
          const url=URL.createObjectURL(new Blob(["postMessage([navigator.languages[0],Object.getPrototypeOf(navigator.languages)===Array.prototype,navigator.languages.languageMarker===undefined]);"],{type:'text/javascript'}));
          const worker=new Worker(url,{type});
          worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve([e.data[0]===language,...e.data.slice(1)])};
          worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message))};
        }));
        return [clean,a.languageMarker,workers];
      })()`)).toEqual([true,'document',[[true,true,true],[true,true,true]]]);
    }
  } finally { host.close(); }
}, 15000);

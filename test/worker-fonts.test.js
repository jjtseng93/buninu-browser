import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const source=`
(async()=>{
  const ctx=new OffscreenCanvas(32,32).getContext('2d');
  ctx.font='20px WorkerMono, sans-serif';
  const width=()=>Math.round(ctx.measureText('iiiiiiii').width);
  const before=width(),size=fonts.size;
  const face=new FontFace('WorkerMono','url(./mono.ttf)');
  fonts.add(face);
  try {
    await face.load();
    await fonts.ready;
    const loaded=width();
    const family=[];
    fonts.forEach(entry=>family.push(entry.family));
    fonts.clear();
    postMessage([size,self.fonts===fonts,fonts instanceof FontFaceSet,face instanceof FontFace,
      family,loaded>before,width()===before]);
  } catch(e){postMessage([size,e.name,face.status,fonts.size])}
})().catch(e=>postMessage(String(e)))`;

for(const isolated of [false,true])test('worker fonts stay local, obey font-src and invalidate canvas metrics, isolated='+isolated,async()=>{
  const requests=[];
  const host=new RendererHost({timeout:25000,fetch:async url=>{
    const path=new URL(url).pathname;
    if(path.endsWith('.ttf')){
      requests.push(path);
      return new Response(Bun.file(new URL('../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url)),
        {headers:{'content-type':'font/ttf'}});
    }
    const csp=path.includes('blocked')?"font-src 'none'":"connect-src 'none'; font-src 'self'";
    return new Response(source,{headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp',
      'content-security-policy':csp}});
  }});
  try {
    await host.call('loadDocument',{url:'https://fonts.test/',source:'<!doctype html><p>text</p>',
      isolation:{isolated,embedder:isolated?'require-corp':'unsafe-none'}});
    await host.call('whenLoaded');
    const result=await host.call('evaluate',`(async()=>{
      const run=path=>new Promise(resolve=>{
        const w=new Worker(path);
        w.onmessage=e=>{w.terminate();resolve(e.data)};
        w.onerror=e=>{w.terminate();resolve(e.message)};
      });
      return [await run('/dir/w.js'),await run('/blocked/w.js'),document.fonts.size];
    })()`);
    expect(result).toEqual([[0,true,true,true,['WorkerMono'],true,true],[0,'NetworkError','error',1],0]);
    expect(requests).toEqual(['/dir/mono.ttf']);
  }finally{host.close()}
},30000);

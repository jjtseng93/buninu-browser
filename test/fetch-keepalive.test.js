import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withPage(fetch,run,head=''){
  const host=new RendererHost({timeout:12000,fetch});
  try{
    await host.call('loadDocument',{url:'https://keep.test/',source:'<!doctype html>'+head+'<body>'});
    await run(script=>host.call('evaluate',script));
  }finally{await host.close();}
}

test('keepalive and beacon reserve encoded bytes in the same fetch group and release them at completion',async()=>{
  const gate=Promise.withResolvers(),calls=[];
  await withPage(async(url,init)=>{
    calls.push(new URL(url).pathname);
    if(url.endsWith('/hold'))await gate.promise;
    return new Response('done');
  },async evaluate=>{
    expect(await evaluate(`(async()=>{
      const r=new Request('/hold',{keepalive:true,method:'POST',body:'é'.repeat(32767)});
      window.pending=fetch(r.clone());
      const fits=navigator.sendBeacon('/ok','é');
      const full=navigator.sendBeacon('/full','x');
      const big=await fetch('/limit',{keepalive:true,method:'POST',body:'xyz'}).then(()=>false,e=>e instanceof TypeError);
      return [fits,full,big];
    })()`)).toEqual([true,false,true]);
    gate.resolve();
    expect(await evaluate(`pending.then(r=>r.text())`)).toBe('done');
    expect(await evaluate(`navigator.sendBeacon('/again',new Uint8Array(65536))`)).toBe(true);
    for(let i=0;!calls.includes('/again')&&i<60;i++)await Bun.sleep(10);
    expect(calls.sort()).toEqual(['/again','/hold','/ok']);
  });
});

test('beacons validate arguments, use the document origin policy, and survive removal of their frame',async()=>{
  const seen=[];
  await withPage(async(url,init)=>{
    seen.push([new URL(url).pathname,new Headers(init.headers).get('origin')]);
    return new Response('');
  },async evaluate=>{
    expect(await evaluate(`(()=>{
      const errors=[];
      for(const fn of [()=>navigator.sendBeacon(),()=>navigator.sendBeacon('data:,test'),()=>navigator.sendBeacon('/stream',new ReadableStream())]){
        try{fn()}catch(e){errors.push(e instanceof TypeError)}
      }
      const f=document.body.appendChild(document.createElement('iframe'));
      const sent=f.contentWindow.navigator.sendBeacon('/frame','x');
      f.remove();
      return [errors,sent,navigator.sendBeacon('https://other.test/ping','x')];
    })()`)).toEqual([[true,true,true],true,true]);
    for(let i=0;seen.length<2&&i<60;i++)await Bun.sleep(10);
    expect(seen.sort()).toEqual([['/frame','https://keep.test'],['/ping','null']]);
  },'<meta name=referrer content=same-origin>');
});

test('beacons respect connect-src even after being accepted into the queue',async()=>{
  const calls=[];
  await withPage(async url=>{calls.push(url);return new Response('ok')},async evaluate=>{
    expect(await evaluate(`new Promise(resolve=>{
      document.addEventListener('securitypolicyviolation',e=>resolve(e.effectiveDirective));
      navigator.sendBeacon('/blocked','x');
    })`)).toBe('connect-src');
    expect(calls).toEqual([]);
  },"<meta http-equiv=Content-Security-Policy content=\"connect-src 'none'\">");
});

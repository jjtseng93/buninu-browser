import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const page='https://example.test/private?x=1', origin='https://example.test/';
async function withPage(source, run, referrerPolicy='origin') {
  const requests = new Map();
  const network=new NetworkService({fetch:async (url,init)=>{
    const {pathname} = new URL(url);
    const header = new Headers(init.headers).get('referer');
    requests.set(pathname,header);
    const headers={'access-control-allow-origin':'*'};
    if(pathname.endsWith('.js')) {
      headers['content-type']='text/javascript';
      if (pathname.startsWith('/worker-')) {
        headers['referrer-policy']=pathname.includes('module')?'no-referrer':'same-origin';
        return new Response('fetch("/inside").then(r=>r.text()).then(text=>postMessage(text))',{headers});
      }
      return new Response('void 0',{headers});
    }
    if(pathname==='/child')return new Response('<script>fetch("/in-frame").then(r=>r.text()).then(text=>parent.postMessage([document.referrer,text],"*"))</script>',
      {headers:{'content-type':'text/html','referrer-policy':'same-origin'}});
    return new Response(header||'missing',{headers});
  }});
  const host = new RendererHost({network,timeout:30000});
  try{
    await host.call('loadDocument',{url:page,source,referrerPolicy});
    await run(js=>host.call('evaluate',js),requests);
  }finally{await host.close()}
}

test('a changed meta applies to subsequent requests even after removal, outside the head and in insertion order',async()=>{
  await withPage('<meta name=referrer content=never><body><meta name=referrer content=origin>',async evaluate=>{
    expect(await evaluate(`(async()=>{
      const read=async()=>await (await fetch('/result')).text();
      const out=[await read()];
      const meta=document.createElement('meta');
      meta.name='referrer';meta.content='no-referrer';document.head.prepend(meta);
      out.push(await read());meta.remove();out.push(await read());
      document.querySelector('meta').content='unsafe-url';
      out.push(await read());
      document.querySelector('meta').content='invalid';
      out.push(await read());return out;
    })()`)).toEqual([origin,'missing','missing',page,page]);
  });
});

test('Request slots survive cloning, enforce enum values and use the controller origin',async()=>{
  await withPage('<body>',async evaluate=>{
    expect(await evaluate(`(async()=>{
      const r=new Request('/result',{referrer:'/somewhere#hash',referrerPolicy:'unsafe-url'});
      const copy=r.clone();
      Object.defineProperty(copy,'referrer',{value:'https://elsewhere.test/'});
      const out=[r.referrer,r.referrerPolicy,copy.referrerPolicy,(new Request(copy)).referrer];
      out.push(await (await fetch(copy)).text(),await (await fetch(copy,{referrer:''})).text());
      out.push(new Request('/result',{referrer:'https://other.test/'}).referrer);
      for(const options of [{referrerPolicy:'ORIGIN'},{referrerPolicy:'always'},{referrer:'https://['}]) {
        try { await fetch('/result',options);out.push('accepted') } catch(e){out.push(e.name)}
      }
      return out;
    })()`)).toEqual([origin+'somewhere#hash','unsafe-url','unsafe-url',origin+'somewhere#hash',origin+'somewhere','missing','about:client','TypeError','TypeError','TypeError']);
  });
});

test('policy overrides reach script preloads, reflected attributes and same-origin child documents',async()=>{
  await withPage('<script src="/main.js" referrerpolicy=no-referrer></script><body>',async (evaluate,requests)=>{
    expect(requests.get('/main.js')).toBeNull();
    expect(await evaluate(`['a','area','iframe','img','link','script'].every(tag=>{
      let el=document.createElement(tag);
      el.referrerPolicy='ORIGIN';
      if(el.getAttribute('referrerpolicy')!=='ORIGIN'||el.referrerPolicy!=='origin')return false;
      el.referrerPolicy='invalid';
      return el.referrerPolicy==='';
    })`)).toBe(true);
    expect(await evaluate(`new Promise(resolve=>{
      addEventListener('message',e=>resolve(e.data),{once:true});
      const f=document.createElement('iframe');f.referrerPolicy='unsafe-url';f.src='/child';document.body.append(f)
    })`)).toEqual([page,origin+'child']);
  });
});

test('classic and module workers start with the creator policy and adopt their own response policy',async()=>{
  await withPage('<body>',async(evaluate,requests)=>{
    for (const type of ['classic','module']) {
      expect(await evaluate(`new Promise(resolve=>{
        const w=new Worker('/worker-${type}.js',{type:'${type}'});
        w.onmessage=e=>{resolve(e.data);w.terminate()};w.onerror=e=>resolve(e.message)
      })`)).toEqual(type==='classic'?origin+'worker-classic.js':'missing');
      expect(requests.get('/worker-'+type+'.js')).toBe(origin);
    }
  });
});

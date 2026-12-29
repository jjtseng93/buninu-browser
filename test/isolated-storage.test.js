import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {isolationPolicy} from '../lib/network/isolation-policy.js';
import {NetworkService} from '../lib/network/network-service.js';

const coop='cross-origin-opener-policy',coep='cross-origin-embedder-policy',corp='cross-origin-resource-policy';
const page='https://a.example.test/';
const remote='https://b.example.test/';
const isolated={[coop]:'same-origin',[coep]:'require-corp'};
test('only a trustworthy origin with both enforced policies and permission gets isolation',()=>{
  for(const url of ['http://a.test','http://127.example.test','data:,','file:///test.html'])
    expect(isolationPolicy(url,isolated)).toBeNull();
  for(const headers of [{}, {[coop]:'same-origin'}, {[coep]:'require-corp'},
    {...isolated,[coop]:'same-origin-allow-popups'}, {...isolated,[coep]:'require-corp, credentialless'},
    {...isolated,[coep]:'"require-corp"'}, {...isolated,'permissions-policy':'geolocation=(), cross-origin-isolated=()'}])
    expect(isolationPolicy(page,headers).isolated).toBeFalse();
  for(const url of [page,'http://localhost/','http://127.0.0.1/'])
    for(const mode of ['require-corp','credentialless'])
      expect(isolationPolicy(url,{...isolated,[coep]:mode+'; report-to="endpoints"'}).isolated).toBeTrue();
});

test('opaque subresources enforce CORP on cache reuse and revalidation across different policies',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async(url,init)=>{
    count++;
    const path=new URL(url).pathname;
    if(path==='/validate'){
      if(new Headers(init.headers).has('if-none-match'))
        return new Response(null,{status:304,headers:{[corp]:'same-origin'}});
      return new Response('ok',{headers:{etag:'"v1"','cache-control':'no-cache',[corp]:'cross-origin'}});
    }
    const headers={'cache-control':'max-age=90'};
    if(path!=='/')headers[corp]=path.slice(1);
    return new Response('ok',{headers});
  }});
  const load=(url,doc=page,embedderPolicy='require-corp')=>network.subresource(url,doc,'image',{embedderPolicy});
  expect((await load(remote,page,'')).ok).toBeTrue();
  await expect(load(remote)).rejects.toThrow('policy');
  expect(count).toBe(2);
  expect((await load(remote+'same-site')).ok).toBeTrue();
  await expect(load('https://a.github.io/same-site','https://b.github.io/')).rejects.toThrow('policy');
  await expect(load(remote+'same-origin',page,'')).rejects.toThrow('policy');
  expect((await load(remote+'validate')).ok).toBeTrue();
  await expect(load(remote+'validate')).rejects.toThrow('revalidated');
});

test('credentialless strips opaque credentials and Set-Cookie even upon redirect back home',async()=>{
  const sent=[];
  const network=new NetworkService({fetch:async(url,init)=>{
    sent.push([url,new Headers(init.headers).get('cookie')]);
    const target=url===page?remote:url===remote?page+'final':null;
    return target?new Response(null,{status:302,headers:{location:target}})
      :new Response('ok',{headers:{'set-cookie':'new=1; Secure; SameSite=None'}});
  }});
  for(const origin of [page,remote])network.cookies.store(origin,['id=1; Secure; SameSite=None']);
  await network.subresource(page,page,'image',{embedderPolicy:'credentialless'});
  expect(sent).toEqual([[page,'id=1'],[remote,null],[page+'final',null]]);
  expect(network.cookies.header(page,{site:page})).not.toContain('new=1');
  sent.length=0;
  await expect(network.pageFetch({url:remote,mode:'no-cors',credentials:'include'},page,
    {embedderPolicy:'require-corp'})).rejects.toThrow('policy');
  expect(sent).toEqual([[remote,'id=1']]);
});

test('isolated navigation exposes shared memory to inherited frames and compatible workers only',async()=>{
  const network=new NetworkService({fetch:async url=>{
    const path=new URL(url).pathname;
    if(path.endsWith('.js'))return new Response('postMessage([crossOriginIsolated,typeof SharedArrayBuffer,crossOriginEmbedderPolicy])',{
      headers:{'content-type':'text/javascript',...(path==='/ok.js'?{[coep]:'require-corp'}:{})}});
    return new Response('<!doctype html><body>',{headers:{'content-type':'text/html',...(path==='/'?isolated:{})}});
  }});
  const browser=await createBrowser({network,spareRenderer:false,rendererTimeout:15000});
  try{
    await browser.context.navigate(page);
    // Each evaluate call can await a promise for five seconds. Four cold
    // thread starts can outlast that on a busy machine. Keep awaiting the
    // same operation, without re-running any worker or extending the test.
    let actual=await browser.context.evaluate(`globalThis.checks=(async()=>{
      const frame=document.createElement('iframe');
      await new Promise(resolve=>{frame.onload=resolve;frame.srcdoc='<!doctype html>';document.body.appendChild(frame)});
      const child=frame.contentWindow,sab=new SharedArrayBuffer(5);
      const result=[crossOriginIsolated,crossOriginEmbedderPolicy,sab.byteLength,child.crossOriginIsolated,child.crossOriginEmbedderPolicy,typeof child.SharedArrayBuffer,
        structuredClone(sab) instanceof SharedArrayBuffer];
      for(const type of ['classic','module']){
        for(const file of ['ok.js','blocked.js']){
          const worker=new Worker(file,{type});
          result.push(await new Promise(resolve=>{
            worker.onmessage=e=>resolve(e.data);
            worker.onerror=e=>{e.preventDefault();resolve('blocked')};
          }));
          worker.terminate();
        }
      }
      return result;
    })()`);
    for(let i=0;i<3&&actual===undefined;i++)actual=await browser.context.evaluate('globalThis.checks');
    expect(actual).toEqual([true,'require-corp',5,true,'require-corp','function',true,
      [true,'function','require-corp'],'blocked',[true,'function','require-corp'],'blocked']);
    await browser.context.navigate(page+'plain');
    expect(await browser.context.evaluate('[crossOriginIsolated,typeof SharedArrayBuffer]')).toEqual([false,'undefined']);
  }finally{await browser.close()}
},25000);

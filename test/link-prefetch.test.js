import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const page='https://site.test/page';
const url='https://site.test/hint';
const text=result=>new TextDecoder().decode(result.body);

test('prefetch reports completed HTTP responses, CSP failures and link timings without adding style rules',async()=>{
  const seen=[];
  const host=new RendererHost({fetch:async (url,{headers})=>{
    seen.push([String(url),headers.get('sec-purpose'),headers.get('sec-fetch-dest')]);
    return new Response('html {color: red}',{status:404,headers:{'content-type':'text/css'}});
  }});
  try {
    await host.call('loadDocument',{url:page,contentType:'text/html',source:`<!doctype html>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'">
      <body>hello`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const link=document.createElement('link');
      link.rel='PREFETCH';
      const load=href=>new Promise(resolve=>{
        link.onload=link.onerror=e=>resolve(e.type);
        link.href=href;
        if(!link.isConnected)document.head.append(link);
        for(let i=0;i<3;i++)document.body.getBoundingClientRect();
      });
      const events=[await load('/hint'),await load('https://blocked.test/other')];
      return [link.relList.supports('prefetch'),events,document.styleSheets.length,
        performance.getEntriesByType('resource').map(e=>[e.initiatorType,e.responseStatus,e.decodedBodySize])];
    })()`)).toEqual([true,['load','error'],0,[['link',404,17],['link',0,0]]]);
    expect(seen).toEqual([[url,'prefetch','empty']]);
  } finally {host.close();}
});

test('hint reuse requires the same origin, partition, cookie, freshness and Vary match',async()=>{
  for (const [control,vary] of [['max-age=600',''],['max-age=0',''],['no-store',''],['max-age=600','Sec-Purpose']]) {
    let requests=0;
    const network=new NetworkService({fetch:async()=>new Response(String(++requests),{headers:{'cache-control':control,vary}})});
    await network.pageFetch({url,mode:'no-cors',credentials:'include'},page,{prefetch:true});
    const fresh=control==='max-age=600'&&!vary;
    expect(text(await network.subresource(url,page,'script'))).toBe(fresh?'1':'2');
    if(!fresh)continue;
    expect(text(await network.subresource(url,page,'script',{topLevelURL:'https://other.test/'}))).toBe('2');
    expect(text(await network.subresource(url,'https://other.test/','image'))).toBe('3');
    expect(text(await network.navigate(url,{referrer:page}))).toBe('1');
    expect(text(await network.navigate(url,{referrer:page,reusePrefetch:false}))).toBe('4');
    network.setDocumentCookie(page,'changed=1');
    expect(text(await network.navigate(url,{referrer:page}))).toBe('5');
  }
});

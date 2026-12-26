import {test,expect} from 'bun:test';
import {NetworkService} from '../lib/network/network-service.js';
import {RendererHost} from '../lib/renderer/host.js';

const parent='https://page.test/source', insecure='http://assets.test/path';
const fixture=()=>{
  const seen=[];
  const network=new NetworkService({
    fetch:async(url,init)=>{
      seen.push([String(url),init.method]);
      if(String(url).endsWith('/bounce'))return new Response(null,{status:302,headers:{location:insecure}});
      return new Response('ok',{headers:{'access-control-allow-origin':'*','cache-control':'max-age=60'}});
    },
    webSocket:url=>{seen.push([url,'ws']);return Object.assign(new EventTarget(),{url,close(){}})},
  });
  return {network,seen};
};

test('active mixed content is blocked before cache lookup, preflight or socket creation',async()=>{
  const {network,seen}=fixture();
  const request={url:insecure,method:'PUT',headers:[['x-test','1']],referrer:''};
  await expect(network.pageFetch(request,parent)).rejects.toThrow('mixed content');
  await expect(network.pageFetch({...request,mode:'cors'},'data:,',{clientURL:parent})).rejects.toThrow('mixed content');
  for(const dest of ['iframe','script','stylesheet','metadata'])
    await expect(network.subresource(insecure,parent,dest)).rejects.toThrow('mixed content');
  expect(()=>network.webSocket('ws://socket.test/',[],parent)).toThrow('mixed content');
  expect(()=>network.webSocket('ws://socket.test/',[],'data:,',parent)).toThrow('mixed content');
  expect(seen).toEqual([]);
  expect((await network.subresource(insecure,'data:,','script')).status).toBe(200);
  await expect(network.subresource(insecure,'data:,','script',{clientURL:parent})).rejects.toThrow('mixed content');
  expect(seen).toEqual([[insecure,'GET']]);
});

test('HTTP downgrade redirects are checked at every hop, including frame and streaming requests',async()=>{
  const {network,seen}=fixture(),bounce='https://page.test/bounce';
  await expect(network.pageFetch({url:bounce},parent)).rejects.toThrow('mixed content');
  await expect(network.subresource(bounce,parent,'iframe')).rejects.toThrow('mixed content');
  await network.streamSubresource(bounce,parent,'audio',()=>{});
  expect(seen).toEqual([[bounce,'GET'],[bounce,'GET'],[bounce,'GET'],['https://assets.test/path','GET']]);
});

test('media destinations upgrade before choosing a cache key, keep explicit ports and reject external IP literals',async()=>{
  const {network,seen}=fixture();
  for(const kind of ['image','audio','video']){
    const path='//assets.test:8500/'+kind;
    await network.subresource('http:'+path,parent,kind);
    await network.subresource('https:'+path,parent,kind);
    expect(seen.at(-1)).toEqual(['https:'+path,'GET']);
  }
  for(const target of ['http://192.0.2.9/','http://[2001:db8::1]/'])
    await expect(network.subresource(target,parent,'image')).rejects.toThrow('mixed content');
  expect(seen).toHaveLength(3);
});

test('loopback, unprotected clients and top-level navigations retain their original URLs',async()=>{
  const {network,seen}=fixture();
  await network.pageFetch({url:'http://127.0.0.1:8000/'},parent);
  await network.subresource('http://test.localhost/asset',parent,'script');
  network.webSocket('ws://[::1]/',[],parent);
  await network.subresource(insecure,'http://page.test/','script');
  await network.navigate(insecure,{referrer:parent});
  expect(seen.map(([url])=>url)).toEqual(['http://127.0.0.1:8000/','http://test.localhost/asset','ws://[::1]/',insecure,insecure]);
});

test('opaque frame fetches cannot drop the HTTPS ancestor restriction',async()=>{
  const {network,seen}=fixture();
  const host=new RendererHost({network,timeout:15000});
  try{
    await host.call('loadDocument',{url:parent,source:`<!doctype html>
      <script>window.outcome=new Promise(r=>onmessage=e=>r(e.data))</script>
      <iframe sandbox="allow-scripts" srcdoc="<script>
        fetch('${insecure}').then(()=>parent.postMessage('loaded','*'),e=>parent.postMessage(e.name,'*'))
      </script>"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','outcome')).toBe('TypeError');
    expect(seen).toEqual([]);
  }finally{host.close()}
},20000);

test('insecure request upgrades precede origin checks and redirects without weakening plain requests',async()=>{
  const {network,seen}=fixture();
  const upgrade={upgradeInsecure:true};
  await network.pageFetch({url:'http://page.test/self',mode:'same-origin'},parent,upgrade);
  await network.pageFetch({url:'https://page.test/bounce'},parent,upgrade);
  await network.subresource('http://assets.test:8080/item',parent,'script',upgrade);
  await expect(network.subresource('http://assets.test:8080/item',parent,'script')).rejects.toThrow('mixed content');
  expect(seen.map(r=>r[0])).toEqual(['https://page.test/self','https://page.test/bounce','https://assets.test/path','https://assets.test:8080/item']);
});

test('upgrade-insecure-requests applies to sockets and inherited subresources, but ignores report-only policies',async()=>{
  const {network,seen}=fixture();
  const host=new RendererHost({network,timeout:20000});
  try{
    const policy='upgrade-insecure-requests';
    await host.call('loadDocument',{url:parent,source:'<body>',reportPolicies:[policy]});
    expect(await host.call('evaluate',`fetch('http://assets.test/plain').then(()=>true,()=>false)`)).toBe(false);
    expect(seen).toEqual([]);
    await host.call('loadDocument',{url:parent,source:'<head><meta http-equiv="Content-Security-Policy" content="'+policy+'"></head><body>'});
    expect(await host.call('evaluate',`(async()=>{
      new WebSocket('ws://assets.test:8989/chat');
      const frame=document.createElement('iframe');
      await new Promise(r=>{frame.onload=r;document.body.append(frame)});
      const r=await frame.contentWindow.fetch('http://assets.test/inherited');
      return r.url;
    })()`)).toBe('https://assets.test/inherited');
    expect(seen).toContainEqual(['wss://assets.test:8989/chat','ws']);
    expect(seen).toContainEqual(['https://assets.test/inherited','GET']);
  }finally{await host.close()}
},30000);

test('CORS images retain their destination and upgrade without exempting author fetches',async()=>{
  const seen=[];
  const host=new RendererHost({fetch:async(url,init)=>{
    seen.push([url,init.headers.get('sec-fetch-dest')]);
    return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      {headers:{'content-type':'image/svg+xml','access-control-allow-origin':'*'}});
  }});
  try{
    await host.call('loadDocument',{url:parent,source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const url='http://assets.test:8900/picture.svg';
      const blocked=await fetch(url,{destination:'image'}).then(()=>false,e=>e instanceof TypeError);
      const loaded=await new Promise(resolve=>{
        const img=new Image(); img.crossOrigin='anonymous';
        img.onload=()=>resolve(true);img.onerror=()=>resolve(false);img.src=url;
        document.body.append(img);
      });
      return [blocked,loaded];
    })()`)).toEqual([true,true]);
    expect(seen).toEqual([['https://assets.test:8900/picture.svg','image']]);
  }finally{await host.close();}
},15000);

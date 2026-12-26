import {test,expect} from 'bun:test';
test('anchor search uses UTF-8 even in a legacy document and preserves other URL components',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://encoding.test/',encoding:'big5',source:'<a id=a href="/path#fragment"></a>'});
  expect(await host.call('evaluate',`(()=>{
   const a=document.getElementById('a');a.search='?中文 #';const result=[a.search,a.hash];
   a.search='?';result.push(a.href);a.search='';result.push(a.href);return result;
  })()`)).toEqual(['?%E4%B8%AD%E6%96%87%20%23','#fragment','https://encoding.test/path?#fragment','https://encoding.test/path#fragment']);
 }finally{await host.close();}
},30000);

test('legacy reflected URLs encode only queries and keep UTF-8 documents unchanged',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');const host=new RendererHost({timeout:20000});
 try{
  for(const encoding of ['big5','UTF-8']){
   await host.call('loadDocument',{url:'https://encoding.test/',encoding,source:'<a href="/中文?q=中文#中文"></a><img src="/image?q=中文"><form action="/submit?q=中文"></form>'});
   const query=encoding==='big5'?'%A4%A4%A4%E5':'%E4%B8%AD%E6%96%87';
   expect(await host.call('evaluate',`[document.querySelector('a').href,document.querySelector('img').src,document.querySelector('form').action]`)).toEqual([
    `https://encoding.test/%E4%B8%AD%E6%96%87?q=${query}#%E4%B8%AD%E6%96%87`,
    `https://encoding.test/image?q=${query}`,`https://encoding.test/submit?q=${query}`
   ]);
  }
 }finally{await host.close();}
},30000);

test('a base URL and Worker resolved by the document encode their query independently of nested worker URLs',async()=>{
 const {RendererHost}=await import('../lib/renderer/host.js');
 const host=new RendererHost({timeout:15000,fetch:async url=>new Response(
   new URL(url).pathname.endsWith('/nested.js')?'postMessage(location.search)':
   "const next=new Worker('nested.js?\\u00e5');next.onmessage=e=>postMessage([location.search,e.data]);",
   {headers:{'content-type':'text/javascript'}})});
 try{
  await host.call('loadDocument',{url:'https://encoding.test/',encoding:'windows-1252',
   source:'<!doctype html><base href="/root/?å"><a href=""></a>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
    const w=new Worker("start.js?å");
    w.onerror=()=>reject(Error('worker failed'));
    w.onmessage=e=>{resolve([document.baseURI,document.links[0].href,...e.data]);w.terminate()};
  })`)).toEqual(['https://encoding.test/root/?%E5','https://encoding.test/root/?%E5','?%E5','?%C3%A5']);
 }finally{await host.close()}
},20000);

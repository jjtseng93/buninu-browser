import {expect,test} from 'bun:test';
import {NetworkService} from '../lib/network/network-service.js';

const page='https://site.test/page';
const url='https://site.test/data';
const text=result=>new TextDecoder().decode(result.body);

test('Fetch cache partitions Vary, credentials, cookies and the trusted top-level site',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async()=>new Response(String(++count),{headers:{
    'cache-control':'private, max-age=900',vary:'X-Test','no-vary-search':'params=("track")',
  }})});
  const read=async (value='a',topLevelURL=page,credentials='same-origin',query='')=>text(await network.pageFetch(
    {url:url+query,credentials,headers:[['x-test',value]]},page,{topLevelURL}));
  expect(await read()).toBe('1');
  expect(await read('a',page,'same-origin','?track=2')).toBe('1');
  expect(await read('b')).toBe('2');
  expect(await read('a','https://other.test/')).toBe('3');
  expect(await read('a',page,'omit')).toBe('4');
  expect(await read()).toBe('1');
  network.setDocumentCookie(page,'version=2');
  expect(await read()).toBe('5');
  expect(await read('a',page,'omit')).toBe('4');
});

test('streamed Fetch buffers only completed bodies and never replays Set-Cookie',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async()=>{
    const n=++count;
    if(n===1)return new Response(new ReadableStream({start(c){c.error(Error('interrupted'));}}),
      {headers:{'cache-control':'max-age=60'}});
    return new Response('body'+n,{headers:{'cache-control':'max-age=60','set-cookie':'key=first'}});
  }});
  const read=async()=>{
    const timing={},values=[];
    await network.pageFetch({url},page,{timing,onChunk(event){
      if(event.type==='chunk'){values.push(...event.data);event.data.fill(0);}
    }});
    return [new TextDecoder().decode(Uint8Array.from(values)),timing.cached];
  };
  await expect(read()).rejects.toThrow('interrupted');
  expect(await read()).toEqual(['body2',undefined]);
  network.setDocumentCookie(page,'key=; Max-Age=0');
  expect(await read()).toEqual(['body2',true]);
  expect(network.documentCookie(page)).toBe('');
  expect(await read()).toEqual(['body2',true]);
  expect(count).toBe(2);
});

test('cache hits, validation and bypass each take their own transport path',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async(_,init)=>{
    count++;
    if(init.headers.get('if-none-match')==='"tag"')return new Response(null,{status:304,headers:{'X-Version':'two'}});
    return new Response('content'+count,{headers:{etag:'"tag"','cache-control':'max-age=300'}});
  }});
  const request={url,mode:'same-origin'};
  await expect(network.pageFetch({...request,cache:'only-if-cached'},page)).rejects.toThrow();
  expect(count).toBe(0);
  const initial=await network.pageFetch(request,page);
  initial.body.fill(0);
  const phases={};
  const result=await network.pageFetch({...request,cache:'no-cache'},page,{timing:phases});
  expect(text(result)).toBe('content1');
  expect(new Headers(result.headers).get('x-version')).toBe('two');
  expect([phases.cached,phases.validated]).toEqual([true,true]);
  expect(text(await network.pageFetch({...request,cache:'no-store'},page))).toBe('content3');
  expect(text(await network.pageFetch({...request,cache:'only-if-cached'},page))).toBe('content1');
  expect(text(await network.pageFetch({...request,cache:'reload'},page))).toBe('content4');
  await network.pageFetch({url,method:'DELETE'},page);
  await expect(network.pageFetch({...request,cache:'only-if-cached'},page)).rejects.toThrow();
  expect(count).toBe(5);
});

test('Fetch serves only byte ranges it has and never upgrades partial content into a complete response',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async()=>{
    count++;
    return new Response('cdef',{status:206,headers:{'cache-control':'max-age=60','content-range':'bytes 2-5/8'}});
  }});
  const query=(range,cache='only-if-cached')=>network.pageFetch({url,mode:'same-origin',cache,headers:range?[['range',range]]:[]},page);
  expect(text(await query('bytes=2-5','default'))).toBe('cdef');
  const part=await query('bytes=3-4');
  expect(part.status).toBe(206);
  expect(text(part)).toBe('de');
  expect(new Headers(part.headers).get('content-range')).toBe('bytes 3-4/8');
  await expect(query('bytes=4-7')).rejects.toThrow();
  await expect(query()).rejects.toThrow();
  expect(count).toBe(1);
});

test('cached redirect hops recheck policy and isolate the final response',async()=>{
  let count=0;
  const network=new NetworkService({fetch:async target=>{
    count++;
    const headers={'cache-control':'max-age=600'};
    if(target===url)return new Response(null,{status:302,headers:{...headers,location:'/final'}});
    const body=new ReadableStream({start(c){for(const n of [97,98,99])c.enqueue(Uint8Array.of(n));c.close()}});
    return new Response(body,{headers});
  }});
  const init={url,mode:'same-origin'};
  const chunks=[];
  await network.pageFetch(init,page,{onChunk:event=>{if(event.data)chunks.push(...event.data);}});
  expect(chunks).toEqual([97,98,99]);
  const cached={...init,cache:'only-if-cached'};
  expect(text(await network.pageFetch(cached,page))).toBe('abc');
  await expect(network.pageFetch(cached,page,{checkRedirect:()=>false})).rejects.toThrow();
  await expect(network.pageFetch({...cached,redirect:'error'},page)).rejects.toThrow();
  expect(count).toBe(2);
});

test('partial or oversized responses cannot poison a subsequent whole-body read',async()=>{
  let count=0;
  const network=new NetworkService({maxSubresourceCacheBytes:1024,fetch:async()=>{
    count++;
    const headers={'cache-control':'max-age=60'};
    if(count===1)return new Response('abc',{status:206,headers:{...headers,'content-range':'bytes 1-4/6'}});
    return new Response(new Uint8Array(1024),{headers});
  }});
  const init={url,mode:'same-origin'};
  await network.pageFetch({...init,headers:[['range','bytes=1-4']]},page);
  await expect(network.pageFetch({...init,headers:[['range','bytes=1-2']],cache:'only-if-cached'},page)).rejects.toThrow();
  await network.pageFetch(init,page);
  await expect(network.pageFetch({...init,cache:'only-if-cached'},page)).rejects.toThrow();
  expect(count).toBe(2);
});

test('POST and PATCH representations require explicit freshness and a matching Content-Location',async()=>{
  for(const method of ['POST','PATCH']){
    let count=0;
    const network=new NetworkService({fetch:async target=>new Response('content'+(++count),{headers:{
      'content-location':target,'cache-control':'private, max-age=60',
    }})});
    const body=await network.pageFetch({url,method,body:Uint8Array.of(1)},page);
    expect(text(body)).toBe('content1');
    expect(text(await network.pageFetch({url},page))).toBe('content1');
    expect(text(await network.pageFetch({url,method,body:Uint8Array.of(2)},page))).toBe('content2');
    expect(text(await network.pageFetch({url},page))).toBe('content2');
    expect(count).toBe(2);
  }
});

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

test('POST to a named iframe preserves the parent and bypasses GET caches and POST coalescing',async()=>{
 const requests=[],navigations=[];
 const host=new RendererHost({timeout:15000,onNavigate:(...args)=>navigations.push(args),network:new NetworkService({fetch:async(url,init)=>{
  requests.push({url:String(url),method:init.method,body:init.body,headers:new Headers(init.headers)});
  return new Response('<p>response</p>',{headers:{'content-type':'text/html','cache-control':'max-age=3600'}});
 }})});
 try{
  await host.call('loadDocument',{url:'https://forms.test/',source:'<iframe name=result src="/target"></iframe><form id=f target=result action="/target" method=post accept-charset=big5><input name=q value="中文"></form>'});
  await host.call('whenLoaded');
  for(const enctype of ['application/x-www-form-urlencoded','text/plain','multipart/form-data']){
   expect(await host.call('evaluate',`new Promise(resolve=>{
    document.querySelector('iframe').onload=()=>resolve(location.href);
    f.enctype=${JSON.stringify(enctype)};f.submit();
   })`)).toBe('https://forms.test/');
   expect(navigations.length).toBe(0);
   expect(requests.at(-1).method).toBe('POST');
   expect(requests.at(-1).headers.get('origin')).toBe('https://forms.test');
   expect(requests.at(-1).headers.get('sec-fetch-dest')).toBe('iframe');
   expect(requests.at(-1).headers.get('content-type')).toStartWith(enctype);

  }
  expect(requests.map(r=>r.method)).toEqual(['GET','POST','POST','POST']);
  expect(new TextDecoder().decode(requests[1].body)).toBe('q=%A4%A4%A4%E5');
  expect(Buffer.from(requests[2].body).toString('latin1')).toBe('q=\xa4\xa4\xa4\xe5\r\n');
  expect(Buffer.from(requests[3].body).toString('latin1')).toContain('\r\n\r\n\xa4\xa4\xa4\xe5\r\n');
 }finally{await host.close();}
},30000);

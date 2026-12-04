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
  // This also runs on native Termux. Encoding must still read its preopened
  // index after seccomp; an unsandboxed renderer would hide startup omissions.
  if(['linux','android'].includes(process.platform)&&['x64','arm64'].includes(process.arch))
   expect(host.sandbox.seccomp.installed).toBe(true);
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

test('same-origin text responses expose their iframe document without interpreting markup or fetching resources',async()=>{
 const requests=[],navigations=[];
 const text='<script>parent.injected=true</script><script src="/script.js"></script>'
  +'<link rel="stylesheet" href="/sheet.css"><img src="/image.png">'
  +'<style>body{background:url(/background.png)}</style>literal &amp; 中文';
 const host=new RendererHost({timeout:15000,onNavigate:(...args)=>navigations.push(args),network:new NetworkService({fetch:async(url,init)=>{
  requests.push([new URL(url).pathname,init.method]);
  return new Response(new URL(url).pathname==='/initial'?'<p>initial</p>':text,{headers:{
   'content-type':new URL(url).pathname==='/initial'?'text/html':'text/plain; charset=UTF-8',
  }});
 }})});
 try{
  await host.call('loadDocument',{url:'https://forms.test/',source:'<iframe id=frame name=result src=/initial></iframe><form id=form target=result action=/plain method=post enctype=multipart/form-data><input name=q value=x></form>'});
  await host.call('whenLoaded');
  for(const operation of ['form.submit()','frame.src="/plain-get"']){
   expect(await host.call('evaluate',`new Promise(resolve=>{
    frame.onload=()=>{
     const d=frame.contentDocument,w=frame.contentWindow;let sameDocument;
     try{sameDocument=w.document===d && d.defaultView===w}catch(error){sameDocument=error.name}
     resolve({exists:!!d,text:d?.body?.textContent??null,scripts:d?.querySelectorAll('script').length??null,
      sameDocument,readyState:d?.readyState??null,parentURL:location.href,injected:typeof globalThis.injected});
    };
    ${operation};
   })`)).toEqual({exists:true,text,scripts:0,sameDocument:true,readyState:'complete',parentURL:'https://forms.test/',injected:'undefined'});
  }
  expect(navigations).toEqual([]);
  expect(requests).toEqual([['/initial','GET'],['/plain','POST'],['/plain-get','GET']]);
 }finally{await host.close();}
},30000);

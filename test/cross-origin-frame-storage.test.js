import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {framePost} from '../lib/renderer/context-tree.js';

const parent='https://parent.test',remote='https://foreign.test';
function fixture(){
  const requests=[];
  const host=new RendererHost({timeout:20000,indexedDBDirectory:null,memoryScope:Symbol('foreign'),fetch:async(url,init)=>{
    const target=new URL(url);
    requests.push([target.origin+target.pathname,init.method,new Headers(init.headers).get('origin'),
      init.body?new TextDecoder().decode(init.body):null]);
    if(target.pathname==='/redirect')return new Response(null,{status:303,headers:{location:remote+'/posted'}});
    return new Response(`<!doctype html><body><script>
      (async()=>{
        let result;
        try { result=(await indexedDB.databases()).length; } catch(e){ result=e.name; }
        parent.postMessage([location.pathname,origin,result],'*');
      })()
    </script>`,{headers:{'content-type':'text/html','cache-control':'no-store',
      ...(target.pathname==='/limited'?{'content-security-policy':'sandbox allow-scripts'}:{})}});
  }});
  return {host,requests};
}
async function setup(host){
  await host.call('loadDocument',{url:parent+'/page',source:`<!doctype html>
  <iframe id="target" name="target"></iframe>
  <form id="form" method="post" target="target"><input name="q" value="a b"></form>`});
  await host.call('whenLoaded');
}
function send(host,script){
  return host.call('evaluate',`new Promise(resolve=>{
    const f=document.getElementById('target'),form=document.getElementById('form');
    addEventListener('message',e=>resolve([e.origin,e.source===f.contentWindow,f.contentDocument===null,...e.data]),{once:true});
    ${script}
  })`);
}
test('cross-origin iframe navigation applies sandbox and response flags to the child IndexedDB origin',async()=>{
 const {host,requests}=fixture();
 try{
   await setup(host);
   for(const [path,flags,origin] of [
    ['/sandbox','allow-scripts','null'],
    ['/named','allow-scripts allow-same-origin',remote],
    ['/limited','allow-scripts allow-same-origin','null'],
   ]){
     expect(await send(host,`f.sandbox='${flags}'; f.src='${remote+path}'`))
       .toEqual([origin,true,true,path,origin,origin==='null'?'SecurityError':0]);
   }
   expect(requests.map(r=>r[0])).toEqual(['/sandbox','/named','/limited'].map(path=>remote+path));
 }finally{host.close()}
},45000);

test('a form POST is sent once to a foreign sandboxed target and a 303 is handed off without replaying it',async()=>{
 const {host,requests}=fixture();
 try{
   await setup(host);
   expect(await send(host,`f.sandbox='allow-scripts';form.action='${remote}/submit';form.submit()`))
     .toEqual(['null',true,true,'/submit','null','SecurityError']);
   expect(await send(host,`f.removeAttribute('sandbox');form.action='/redirect';form.submit()`))
     .toEqual([remote,true,true,'/posted',remote,0]);
   expect(requests).toEqual([[remote+'/submit','POST',parent,'q=a+b'],[parent+'/redirect','POST',parent,'q=a+b'],
     [remote+'/posted','GET',null,null]]);
   expect(await host.call('evaluate','location.href')).toBe(parent+'/page');
 }finally{host.close()}
},40000);

test('the frame submission boundary accepts only HTML form encodings with a bounded byte body',()=>{
 const body=new Uint8Array([123]);
 for(const contentType of ['text/plain','application/x-www-form-urlencoded','multipart/form-data; boundary=sample-42'])
   expect(framePost({body,contentType,method:'PUT',headers:{},referrer:'other'})).toEqual({body,contentType});
 for(const contentType of ['application/json','text/plain\r\n','multipart/form-data; boundary=a b',null])
   expect(framePost({body,contentType})).toBeNull();
 expect(framePost({body:'string',contentType:'text/plain'})).toBeNull();
});

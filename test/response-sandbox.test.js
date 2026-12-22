import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {responseSandbox,combineSandbox} from '../lib/header-policy.js';

const csp='Content-Security-Policy';
test('enforced sandbox restrictions combine across headers and inherited iframe flags',()=>{
 expect(responseSandbox([[csp+'-Report-Only','sandbox']])).toBeNull();
 expect(responseSandbox([[csp,'script-src sandbox; sandbox']])).toEqual([]);
 expect(responseSandbox([[csp,'SANDBOX ALLOW-SCRIPTS; sandbox allow-same-origin']])).toEqual(['allow-scripts']);
 const allowed=responseSandbox([[csp,'sandbox allow-forms allow-same-origin allow-scripts, sandbox allow-scripts allow-forms'],
   [csp.toLowerCase(),'sandbox allow-popups allow-scripts']]);
 expect(allowed).toEqual(['allow-scripts']);
 expect(combineSandbox(new Set(['allow-forms']),allowed)).toEqual([]);
});

const site='https://same.test';
async function withPage(body){
 const host=new RendererHost({timeout:15000,fetch:async()=>new Response(`<!doctype html><script>
    (async()=>{
      const result=[];
      for(const access of [()=>indexedDB.open('a'),()=>navigator.storageBuckets.keys(),()=>navigator.storage.getDirectory(),
        ()=>document.cookie,()=>localStorage.length,()=>sessionStorage.length]){
        try{await access();result.push('access')}catch(e){result.push(e.name)}
      }
      for(const method of ['estimate','persist','persisted']){
        try{await navigator.storage[method]();result.push('access')}
        catch(e){result.push(e instanceof TypeError?e.name:'invalid error')}
      }
      (opener||parent).postMessage([origin,...result],'*')
    })();
    </script>`,{headers:{'content-type':'text/html',[csp]:'sandbox allow-scripts'}})});
 try{
  await host.call('loadDocument',{url:site+'/',source:'<!doctype html><body>'});
  return await body(host);
 }finally{host.close()}
}
test('a response sandbox makes popups and same-site frames opaque before storage APIs are installed',async()=>{
 await withPage(async host=>{
  const denied=['null','null',...Array(6).fill('SecurityError'),...Array(3).fill('TypeError')];
  for(const create of [
   "window.open('/popup')",
   "const f=document.createElement('iframe');f.src='/frame';f.sandbox='allow-scripts allow-same-origin';document.body.append(f)",
  ]){
   const result=await host.call('evaluate',`new Promise(resolve=>{
     addEventListener('message',e=>resolve([e.origin,...e.data]),{once:true});${create}
   })`);
   expect(result).toEqual(denied);
  }
 });
},30000);

test('a new top document gets its own sandbox policy and normal script and storage access on the next navigation',async()=>{
 await withPage(async host=>{
  const source='<!doctype html><body><script>document.body.id="ran";</script>';
  await host.call('loadDocument',{url:site+'/restricted',source,sandbox:['allow-scripts']});
  expect(await host.call('evaluate','[origin,document.body.id,typeof indexedDB,typeof navigator.serviceWorker]'))
    .toEqual(['null','ran','object','undefined']);
  await host.call('loadDocument',{url:site+'/next',source});
  expect(await host.call('evaluate','indexedDB.databases().then(entries=>[origin,document.body.id,entries.length])'))
    .toEqual([site,'ran',0]);
 });
},30000);

test('an enforced header can disable scripts on same-origin frames without changing their origin',async()=>{
 const host=new RendererHost({timeout:15000,fetch:async()=>new Response('<!doctype html><body id="before"><script>document.body.id="after"</script>',
   {headers:{'content-type':'text/html',[csp]:'sandbox allow-same-origin'}})});
 try{
   await host.call('loadDocument',{url:site+'/',source:'<!doctype html><body>'});
   const result=await host.call('evaluate',`new Promise(resolve=>{
     const frame=document.createElement('iframe');
     frame.src='/child';
     frame.onload=()=>{
       const doc=frame.contentDocument;
       const script=doc.createElement('script');
       script.textContent='document.body.id="dynamic"';
       doc.body.append(script);
       doc.body.setAttribute('onclick','document.body.id="inline"');
       doc.body.click();
       resolve(doc.body.id);
     };
     document.body.append(frame);
   })`);
   expect(result).toBe('before');
 }finally{host.close()}
},20000);

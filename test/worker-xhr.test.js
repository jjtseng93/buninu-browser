import {afterAll,beforeAll,expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// The real SES renderer and controller exercise the same CORS/IPC paths as
// production. No external website or worker-specific fake XHR is involved.
const routes=new Map(),requests=[],active=new Map(),aborted=[];
const bytes=new Uint8Array([0,255,17]);
let renderer,network;
beforeAll(async()=>{
 network=new NetworkService({fetch:async(url,init)=>{
  url=String(url);const headers=new Headers(init.headers),path=new URL(url).pathname;
  requests.push({url,method:init.method,origin:headers.get('origin'),referer:headers.get('referer'),cookie:headers.get('cookie')});
  const route=routes.get(path);if(route)return typeof route==='function'?route(url,init):new Response(route,{headers:{'content-type':'text/javascript'}});
  if(path.startsWith('/pending-headers/'))return new Promise((resolve,reject)=>{
   active.set(url,true);
   init.signal.addEventListener('abort',()=>{active.delete(url);aborted.push(url);reject(init.signal.reason);},{once:true});
  });
  if(path.startsWith('/pending-body/'))return new Response(new ReadableStream({start(controller){
   active.set(url,true);controller.enqueue(new TextEncoder().encode('first'));
   init.signal.addEventListener('abort',()=>{active.delete(url);aborted.push(url);controller.error(init.signal.reason);},{once:true});
  }}));
  if(path.endsWith('/binary'))return new Response(bytes,{headers:{'content-type':'application/octet-stream'}});
  if(path.endsWith('/json'))return Response.json({ok:true});
  if(path.endsWith('/echo'))return new Response(await new Response(init.body).arrayBuffer(),{headers:{'content-type':headers.get('content-type')??'text/plain'}});
  return new Response(path,{headers:path.endsWith('/allow')?{'access-control-allow-origin':'*'}:{}});
 }});
 renderer=new RendererHost({network,timeout:20000});await renderer.start();
});
afterAll(()=>renderer?.close());
const evaluate=source=>renderer.call('evaluate',source);
const load=(source='')=>renderer.call('loadDocument',{url:'https://worker.test/page/index.html',contentType:'text/html',
 source:'<!doctype html><title>worker network</title><script>'+source+'</script>'});
async function until(predicate){
 const deadline=Date.now()+5000;
 while(Date.now()<deadline){if(await predicate())return;await Bun.sleep(10);}
 throw Error('Worker network condition timed out');
}
function runWorker(source,{data=false,url=null}={}){
 const target=url?JSON.stringify(url):data?JSON.stringify('data:text/javascript,'+encodeURIComponent(source)):
  `URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}))`;
 return evaluate(`new Promise((resolve,reject)=>{
  const w=globalThis.worker=new Worker(${target});
  w.onmessage=e=>resolve(e.data);w.onerror=e=>reject(new Error(e.message));
 })`);
}
const capture=`.catch(error=>postMessage({error:error.name,message:error.message}))`;

test('worker async XHR owns its events, Blob interfaces and final script base URL',async()=>{
 await load(`Blob.prototype.parentMarker=true;Headers.prototype.parentMarker=true;`);
 const source=`(async()=>{
  const read=(path,type='')=>new Promise((resolve,reject)=>{
   const x=new XMLHttpRequest(),events=[];x.open('GET',path);x.responseType=type;
   x.addEventListener('loadstart',e=>events.push([e.type,e instanceof ProgressEvent,e instanceof Event,e.target===x,e.isTrusted]));
   x.onload=()=>resolve({value:x.response,status:x.status,url:x.responseURL,events});x.onerror=()=>reject(Error('XHR failed'));x.send();
  });
  const binary=await read('binary','blob'),array=await read('binary','arraybuffer'),json=await read('json','json');
  const text=await read('text'),xml=new XMLHttpRequest();xml.responseType='document';
  let sync;try{xml.open('GET','text',false)}catch(e){sync=[e.name,e instanceof DOMException]}
  let invalid;try{xml.open('bad method','text')}catch(e){invalid=[e.name,e instanceof DOMException]}
  let typeError;try{xml.open(Symbol(), 'text')}catch(e){typeError=e instanceof TypeError}
  const probe=fn=>{try{return fn('return typeof Bun')()}catch(e){return 'blocked:'+e.name}};
  onmessage=async()=>postMessage(await(await fetch('after-base')).text());
  postMessage({href:location.href,request:new Request('relative').url,fetch:await(await fetch('fetch')).text(),
   bytes:[...await binary.value.bytes()],blob:[binary.value instanceof Blob,Object.getPrototypeOf(binary.value)===Blob.prototype,binary.value.parentMarker===undefined],
   array:array.value instanceof ArrayBuffer,json:[json.value.ok,Object.getPrototypeOf(json.value)===Object.prototype],
   text:text.value,status:text.status,url:text.url,events:text.events,
   xml:['responseXML' in xml,'responseXML' in XMLHttpRequest.prototype,xml.responseType],sync,invalid,typeError,
   headers:new Headers().parentMarker===undefined,
   globals:[probe(XMLHttpRequest.constructor),probe(binary.value.text.constructor)]});
 })()${capture};`;
 routes.set('/scripts/main.js',()=>new Response(null,{status:302,headers:{location:'/final/worker.js'}}));
 routes.set('/final/worker.js',source);
 try{
  const result=await runWorker(source,{url:'/scripts/main.js'});
  expect(result.error).toBeUndefined();
  for(const value of result.globals)expect(['undefined','blocked:TypeError']).toContain(value);
  const {globals,...data}=result;
  expect(data).toEqual({href:'https://worker.test/final/worker.js',request:'https://worker.test/final/relative',fetch:'/final/fetch',
   bytes:[...bytes],blob:[true,true,true],array:true,json:[true,true],text:'/final/text',status:200,url:'https://worker.test/final/text',
   events:[['loadstart',true,true,true,true]],xml:[false,false,''],sync:['InvalidAccessError',true],invalid:['SyntaxError',true],
   typeError:true,headers:true});
  // Updating the creator's <base> must never retarget a running worker.
  expect(await evaluate(`new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);document.head.innerHTML='<base href="https://worker.test/changed/">';worker.postMessage('again');})`)).toBe('/final/after-base');
  await evaluate('worker.terminate()');
  expect(await evaluate(`fetch('/parent').then(r=>r.text())`)).toBe('/parent');
 }finally{routes.delete('/scripts/main.js');routes.delete('/final/worker.js');await evaluate('worker?.terminate()');}
},30000);

test('worker Blob URL XHR and POST retain bytes and MIME; worker URLs expire without revoking parent URLs',async()=>{
 await load(`globalThis.parentURL=URL.createObjectURL(new Blob(['parent'],{type:'text/plain'}));`);
 const parentURL=await evaluate('parentURL');
 const source=`(async()=>{
  const send=(url,body)=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open(body?'POST':'GET',url);x.onload=()=>resolve([x.response,x.getResponseHeader('content-type')]);x.onerror=()=>reject(Error('XHR failed'));x.send(body);});
  const blob=new Blob(['mulder','scully'],{type:'x-files/trust-no-one'}),url=URL.createObjectURL(blob);
  postMessage({url,blob:await send(url),post:await send('https://worker.test/echo',blob),parent:await(await fetch(${JSON.stringify(parentURL)})).text()});
 })()${capture};`;
 const result=await runWorker(source);
 expect(result.error).toBeUndefined();expect(result.blob).toEqual(['mulderscully','x-files/trust-no-one']);
 expect(result.post).toEqual(result.blob);expect(result.parent).toBe('parent');
 expect(await evaluate(`fetch(${JSON.stringify(result.url)}).then(r=>r.text())`)).toBe('mulderscully');
 await evaluate('worker.terminate()');
 expect(await evaluate(`fetch(${JSON.stringify(result.url)}).then(()=>false,e=>e instanceof TypeError)`)).toBe(true);
 expect(await evaluate(`fetch(parentURL).then(r=>r.text())`)).toBe('parent');
},30000);

test('data worker uses an opaque network and Blob origin instead of creator privileges',async()=>{
 await load(`globalThis.parentURL=URL.createObjectURL(new Blob(['globalThis.secret=true;'],{type:'text/javascript'}));`);
 network.setDocumentCookie('https://worker.test/','secret=parent; Secure; SameSite=None');
 const parentURL=await evaluate('parentURL'),start=requests.length;
 const source=`(async()=>{
  const denied=[];
  for(const url of ['https://worker.test/deny',${JSON.stringify(parentURL)},'file:///etc/passwd']){
   try{await fetch(url);denied.push(false)}catch(e){denied.push(e instanceof TypeError)}
  }
  let imported=false;try{importScripts(${JSON.stringify(parentURL)});imported=true}catch{}
  const allow=await(await fetch('https://worker.test/allow')).text();
  const xhr=await new Promise(resolve=>{const x=new XMLHttpRequest();x.open('GET','https://worker.test/deny');x.onerror=()=>resolve(x.status===0);x.onload=()=>resolve(false);x.send();});
  const own=URL.createObjectURL(new Blob(['opaque']));
  postMessage({denied,imported,secret:typeof globalThis.secret,allow,xhr,own,text:await(await fetch(own)).text()});
 })()${capture};`;
 const result=await runWorker(source,{data:true});
 expect(result.error).toBeUndefined();expect(result.denied).toEqual([true,true,true]);expect(result.imported).toBe(false);
 expect(result.secret).toBe('undefined');expect(result.allow).toBe('/allow');expect(result.xhr).toBe(true);expect(result.text).toBe('opaque');
 expect(await evaluate(`fetch(${JSON.stringify(result.own)}).then(()=>false,e=>e instanceof TypeError)`)).toBe(true);
 for(const entry of requests.slice(start)){
  expect(entry.origin).toBe('null');expect(entry.cookie).toBeNull();expect(entry.referer).toBeNull();
 }
 await evaluate('worker.terminate()');
},30000);

test('worker terminate, self.close and document navigation cancel XHR/fetch before headers and during bodies',async()=>{
 for(const action of ['terminate','close','navigate']){
  await load();
  const source=`const x=new XMLHttpRequest();x.open('POST','https://worker.test/pending-body/${action}');x.send('upload');
   fetch('https://worker.test/pending-headers/${action}').then(r=>r.text()).catch(()=>{});
   onmessage=()=>close();postMessage('started');`;
  expect(await runWorker(source)).toBe('started');
  await until(()=>active.size===2);
  if(action==='navigate')await load();
  else await evaluate(action==='close'?`worker.postMessage('close')`:'worker.terminate()');
  await until(()=>active.size===0);
  expect(aborted).toContain('https://worker.test/pending-body/'+action);
  expect(aborted).toContain('https://worker.test/pending-headers/'+action);
 }
},30000);

test('terminating a worker also aborts its initial and imported script downloads',async()=>{
 await load();
 routes.set('/scripts/import-pending.js',`importScripts('/pending-headers/import.js');postMessage('unexpected');`);
 try{
  for(const url of ['/pending-headers/initial.js','/scripts/import-pending.js']){
   await evaluate(`globalThis.worker=new Worker(${JSON.stringify(url)});undefined;`);
   await until(()=>active.size===1);await evaluate('worker.terminate()');await until(()=>active.size===0);
  }
  expect(aborted).toContain('https://worker.test/pending-headers/initial.js');
  expect(aborted).toContain('https://worker.test/pending-headers/import.js');
 }finally{routes.delete('/scripts/import-pending.js');}
},30000);

test('worker main script redirects cannot grant a cross-origin script execution',async()=>{
 await load();
 routes.set('/scripts/cross-origin.js',()=>new Response(null,{status:302,headers:{location:'https://other.test/unsafe.js'}}));
 routes.set('/unsafe.js',`postMessage('executed');`);
 try{
  expect(await evaluate(`new Promise(resolve=>{const w=globalThis.worker=new Worker('/scripts/cross-origin.js');w.onmessage=e=>resolve(e.data);w.onerror=()=>resolve('blocked');})`)).toBe('blocked');
 }finally{await evaluate('worker?.terminate()');routes.delete('/scripts/cross-origin.js');routes.delete('/unsafe.js');}
},30000);

test('worker XHR uploads force CORS preflight and retain the shared upload event order',async()=>{
 await load();const start=requests.length;
 routes.set('/cors-upload',async(_url,init)=>{
  const headers={'access-control-allow-origin':'https://worker.test','access-control-allow-methods':'POST'};
  if(init.method==='OPTIONS')return new Response(null,{headers});
  return new Response(await new Response(init.body).text(),{headers});
 });
 try{
  const result=await runWorker(`const x=new XMLHttpRequest(),events=[];
   for(const type of ['loadstart','progress','load','loadend'])x.upload.addEventListener(type,e=>events.push([type,e instanceof ProgressEvent,e.target===x.upload]));
   x.open('POST','https://other.test/cors-upload');x.onload=()=>postMessage({status:x.status,text:x.response,events});x.onerror=()=>postMessage({error:true});x.send('upload');`);
  expect(result).toEqual({status:200,text:'upload',events:[['loadstart',true,true],['progress',true,true],['load',true,true],['loadend',true,true]]});
  expect(requests.slice(start).map(entry=>entry.method)).toEqual(['OPTIONS','POST']);
 }finally{routes.delete('/cors-upload');await evaluate('worker?.terminate()');}
},30000);

test('worker XHR timeout and explicit abort release transfers without a later load',async()=>{
 await load();
 for(const action of ['abort','timeout']){
  const result=await runWorker(`const x=new XMLHttpRequest(),events=[];x.timeout=${action==='timeout'?200:10000};
   for(const type of ['load','abort','timeout','error','loadend'])x.addEventListener(type,()=>events.push(type));
   x.onloadend=()=>queueMicrotask(()=>postMessage({events,status:x.status}));
   x.onreadystatechange=()=>{if(x.readyState===3&&${action==='abort'})x.abort();};
   x.open('GET','https://worker.test/pending-body/explicit-${action}');x.send();`);
  expect(result).toEqual({events:[action,'loadend'],status:0});
  await until(()=>active.size===0);expect(aborted).toContain('https://worker.test/pending-body/explicit-'+action);
  await evaluate('worker.terminate()');
 }
},30000);

test('data workers cannot inherit a file document permission through importScripts',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'worker-opaque-script-'));
 const script=join(directory,'secret.js');writeFileSync(script,'globalThis.secret=true;');
 const regular=join(directory,'regular.js'),style=join(directory,'style.css'),image=join(directory,'image.png');
 const paths=[script,regular,style,image].map(path=>new URL(pathToFileURL(path)).pathname);
 routes.set(paths[0],'globalThis.secret=true;');
 routes.set(paths[1],'globalThis.localScriptLoaded=true;');
 routes.set(paths[2],()=>new Response('#target{width:19px}',{headers:{'content-type':'text/css'}}));
 routes.set(paths[3],()=>new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64'),{headers:{'content-type':'image/png'}}));
 try{
  await renderer.call('loadDocument',{url:pathToFileURL(join(directory,'index.html')).href,contentType:'text/html',source:
   '<!doctype html><script src="regular.js"></script><link rel="stylesheet" href="style.css"><div id="target"></div><img id="localImage" src="image.png">'});
  await renderer.call('whenLoaded');
  expect(await evaluate(`(async()=>{await localImage.decode();return [globalThis.localScriptLoaded,getComputedStyle(target).width,localImage.naturalWidth];})()`)).toEqual([true,'19px',1]);
  const start=requests.length;
  expect(await runWorker(`let loaded=false;try{importScripts(${JSON.stringify(pathToFileURL(script).href)});loaded=true}catch{}postMessage([loaded,typeof globalThis.secret]);`,{data:true})).toEqual([false,'undefined']);
  expect(requests.slice(start).some(entry=>entry.url===pathToFileURL(script).href)).toBe(false);
  await evaluate('worker.terminate()');
 }finally{for(const path of paths)routes.delete(path);rmSync(directory,{recursive:true,force:true});}
},30000);

test('messages and response bodies expose Blob/File through worker-owned prototypes',async()=>{
 await load();
 const source=`onmessage=async e=>{
  try{
   const {blob,file}=e.data,form=new FormData();form.append('file',file);
   const parsed=await new Response(form).formData(),received=parsed.get('file');
   postMessage({brands:[blob instanceof Blob,file instanceof File,file instanceof Blob,received instanceof File],
    prototypes:[Object.getPrototypeOf(blob)===Blob.prototype,Object.getPrototypeOf(file)===File.prototype],
    text:await blob.text(),name:received.name,body:await received.text()});
  }catch(error){postMessage({error:error.name,message:error.message})}
 };postMessage('ready');`;
 expect(await runWorker(source)).toBe('ready');
 const result=await evaluate(`new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage({blob:new Blob(['blob']),file:new File(['body'],'file.txt')});})`);
 expect(result).toEqual({brands:[true,true,true,true],prototypes:[true,true],text:'blob',name:'file.txt',body:'body'});
 await evaluate('worker.terminate()');
},30000);

test('srcdoc Blob workers inherit their document origin, including opaque sandboxed documents',async()=>{
 for(const sandbox of [false,true]){
  const workerCode=`postMessage([typeof XMLHttpRequest,location.href]);`;
  const child=`<script>const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(workerCode)}])));w.onmessage=e=>{parent.postMessage(e.data,'*');w.terminate()};w.onerror=e=>parent.postMessage({error:e.message},'*');</script>`;
  await renderer.call('loadDocument',{url:'https://worker.test/frame-parent.html',contentType:'text/html',source:
   `<script>globalThis.received=new Promise(resolve=>addEventListener('message',e=>resolve(e.data)));</script><iframe ${sandbox?'sandbox="allow-scripts"':''} srcdoc="${Bun.escapeHTML(child)}"></iframe>`});
  const result=await evaluate('received');
  expect(result.error).toBeUndefined();expect(result[0]).toBe('function');
  expect(result[1].startsWith(sandbox?'blob:null/':'blob:https://worker.test/')).toBe(true);
 }
},30000);

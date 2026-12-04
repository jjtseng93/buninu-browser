import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RendererHost} from '../lib/renderer/host.js';

// This function is sent to a real SES page (and dedicated worker), never run
// against the host Blob/File constructors used by the lower-level codec tests.
async function fileScenario(name,mode='both') {
 const probe=(fn,body)=>{
  if(typeof fn!=='function')return 'invalid:'+typeof fn;
  let generated;
  try{generated=fn(body);}catch(error){return 'blocked:'+error.name;}
  if(typeof generated!=='function')return 'invalid-result:'+typeof generated;
  try{return generated();}catch(error){return 'execution-error:'+error.name;}
 };
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const complete=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error??Error('transaction aborted'));});
 const opening=indexedDB.open(name);
 opening.onupgradeneeded=()=>{const s=opening.result.createObjectStore('files',{keyPath:'id',autoIncrement:true});s.createIndex('name','file.name');};
 const db=await request(opening);
 try {
  if(mode!=='read') {
   const blob=new Blob(['body'],{type:'text/plain'});
   const file=new File([new Uint8Array([0,255,17])],'檔案.bin',{type:'application/octet-stream',lastModified:42});
   const data={blob,file,again:blob,map:new Map([[blob,file]]),set:new Set([file]),error:new Error('nested',{cause:{blob,file}})};
   data.self=data;
   const tx=db.transaction('files','readwrite'),finished=complete(tx);
   tx.objectStore('files').put(data);
   await finished;
   if(mode==='write')return {written:true};
  }
  const tx=db.transaction('files'),finished=complete(tx),store=tx.objectStore('files');
  const reads=[request(store.get(1)),request(store.index('name').get('檔案.bin')),
   request(store.openCursor()),request(store.index('name').openCursor()),request(store.getAll())];
  const values=await Promise.all(reads);
  await finished;
  const rows=[values[0],values[1],values[2]?.value,values[3]?.value,values[4][0]];
  return {rows:await Promise.all(rows.map(async value=>({
   exists:!!value,
   bytes: [...await value.file.bytes()],text:await value.blob.text(),
   metadata:[value.blob.type,value.blob.size,value.file.name,value.file.type,value.file.lastModified],
   brands:[value.blob instanceof Blob,value.file instanceof File,value.file instanceof Blob],
   prototypes:[Object.getPrototypeOf(value.blob)===Blob.prototype,Object.getPrototypeOf(value.file)===File.prototype,
    value.error.cause.blob.constructor===Blob,value.error.cause.file.constructor===File],
   graph:[value.self===value,value.again===value.blob,value.map.get(value.blob)===value.file,value.set.has(value.file),
    value.error.cause.blob===value.blob,value.error.cause.file===value.file],
   globals:[probe(value.blob.constructor.constructor,'return typeof Bun'),probe(value.file.constructor.constructor,'return typeof process'),
    probe(value.error.cause.file.text.constructor,'return typeof Bun')],
  })))};
 } finally {db.close();}
}

const expected={exists:true,bytes:[0,255,17],text:'body',metadata:['text/plain',4,'檔案.bin','application/octet-stream',42],
 brands:[true,true,true],prototypes:[true,true,true,true],graph:[true,true,true,true,true,true]};
function expectRows(value){
 expect(value.error).toBeUndefined();expect(value.rows).toHaveLength(5);
 for(const row of value.rows){
  const {globals,...data}=row;expect(data).toEqual(expected);expect(globals).toHaveLength(3);
  for(const result of globals)expect(['undefined','blocked:TypeError']).toContain(result);
 }
}
async function result(renderer) {
 const end=Date.now()+12000;
 while(Date.now()<end){const value=await renderer.call('evaluate','globalThis.result??null');if(value)return value;await Bun.sleep(20);}
 throw Error('Blob IndexedDB page timed out');
}
async function load(renderer,source) {
 await renderer.call('loadDocument',{url:'https://idb-blobs.test/',contentType:'text/html',source:'<!doctype html><script>'+source+'</script>'});
 await renderer.call('whenLoaded');
 return result(renderer);
}
const script=(name,mode='both')=>`(${fileScenario})(${JSON.stringify(name)},${JSON.stringify(mode)}).then(value=>globalThis.result=value,error=>globalThis.result={error:error.name,message:error.message});`;

test('page IndexedDB Blob and File values survive indexes, cursors and bulk reads with safe page prototypes',async()=>{
 const renderer=new RendererHost({timeout:20000});
 try{expectRows(await load(renderer,script('blob-'+crypto.randomUUID())));}
 finally{renderer.close();}
},30000);

test('worker IndexedDB Blob and File use the worker-visible interfaces',async()=>{
 const renderer=new RendererHost({timeout:20000}),name='blob-worker-'+crypto.randomUUID();
 const worker=`(${fileScenario})(${JSON.stringify(name)}).then(postMessage,error=>postMessage({error:error.name,message:error.message}));`;
 try{
  const source=`const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}])));w.onmessage=e=>{globalThis.result=e.data;w.terminate();};w.onerror=e=>{globalThis.result={error:e.message};w.terminate();};`;
  expectRows(await load(renderer,source));
 }finally{renderer.close();}
},30000);

test('page-created Blob and File persist across independent browser processes',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'idb-blob-profile-'));
 const hostURL=new URL('../lib/renderer/host.js',import.meta.url).href;
 const code=`import {RendererHost} from ${JSON.stringify(hostURL)};
  const renderer=new RendererHost({timeout:20000,indexedDBDirectory:process.argv[1]});
  const source=process.argv[2];
  try{
   await renderer.call('loadDocument',{url:'https://idb-blobs.test/',contentType:'text/html',source:'<!doctype html><script>'+source+'</script>'});
   await renderer.call('whenLoaded');
   const value=await (${result})(renderer);console.log(JSON.stringify(value));
  }finally{renderer.close();}`;
 const run=async mode=>{
  const child=Bun.spawn([process.execPath,'-e',code,directory,script('persisted-files',mode)],{stdout:'pipe',stderr:'pipe'});
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{child.kill();reject(Error('IndexedDB persistence subprocess timed out'));},25000);});
   const [exit,out,err]=await Promise.race([Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]),deadline]);
   if(exit!==0)throw Error(err+'\n'+out);return JSON.parse(out.trim());
  }finally{clearTimeout(timer);child.kill();await child.exited;}
 };
 try{expect(await run('write')).toEqual({written:true});expectRows(await run('read'));}
 finally{rmSync(directory,{recursive:true,force:true});}
},60000);

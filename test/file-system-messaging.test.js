import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(code,isolation=null){
 const host=new RendererHost({timeout:15000,fetch:url=>new Response(new URL(url).pathname==='/worker.js'
   ?'onmessage=async ({data:f})=>postMessage([f instanceof FileSystemFileHandle,await (await f.getFile()).text(),f]);'
   :'<script>window.onmessage=e=>parent.postMessage("leaked","*");window.onmessageerror=e=>parent.postMessage("blocked","*");<\/script>',
   {headers:{'content-type':new URL(url).pathname==='/worker.js'?'text/javascript':'text/html'}})});
 try{
   await host.call('loadDocument',{url:'https://files.test/',isolation,source:'<!doctype html><body>'});
   return await host.call('evaluate',`(async()=>{
     const root=await navigator.storage.getDirectory(),f=await root.getFileHandle('test',{create:true});
     const writer=await f.createWritable();
     await writer.write('content');
     await writer.close();
     ${code}
   })()`);
 }finally{host.close()}
}

test('structured clone preserves private file handles, graph identity and transfer atomicity',async()=>{
 const result=await run(`
   Object.defineProperty(f,'name',{enumerable:true,get(){throw Error('expando')}})
   const buffer=new Uint8Array([42]).buffer;
   let count=0,err;
   const sentinel={};
   try{structuredClone({f,get bad(){throw sentinel}},{transfer:[buffer]})}catch(e){err=e}
   const graph={get file(){count++;return f}, map:new Map([[f,root]]), data:buffer, set:new Set([f])};
   graph.self=graph;
   const value=structuredClone(graph,{transfer:[buffer]});
   return [err===sentinel,count,value.file!==f,value.self===value,await f.isSameEntry(value.file),
     await root.isSameEntry(value.map.get(value.file)),value.set.has(value.file),value.file.name,
     new Uint8Array(value.data)[0],buffer.byteLength,await (await value.file.getFile()).text()];
 `);
 expect(result).toEqual([true,1,true,true,true,true,true,'test',42,0,'content']);
});

test('message ports, broadcast channels and dedicated workers hydrate file handles before delivery',async()=>{
 const result=await run(`
   const {port1,port2}=new MessageChannel();
   const reply=new Promise(resolve=>port2.onmessage=({data})=>resolve(data));
   const {port1:a,port2:b}=new MessageChannel();
   port1.postMessage([f,f,a],[a]);
   const [x,y,p]=await reply;
   const done=new Promise(resolve=>b.onmessage=e=>resolve(e.data));
   p.postMessage(x);
   const second=await done;
   const from=new BroadcastChannel('test'),to=new BroadcastChannel('test');
   const next=new Promise(resolve=>to.onmessage=e=>resolve(e.data));
   from.postMessage({f:x});
   const z=await next;
   from.close();to.close();
   const worker=new Worker('/worker.js');
   const rec=new Promise(resolve=>worker.onmessage=e=>resolve(e.data));
   worker.postMessage(z.f);
   const [branded,text,file]=await rec;
   worker.terminate();
   return [x===y,x!==f,await x.isSameEntry(second),await z.f.isSameEntry(x),branded,text,await f.isSameEntry(file)];
 `);
 expect(result).toEqual([true,true,true,true,true,'content',true]);
});

test('a cross-origin recipient gets messageerror and no file handle',async()=>{
 const result=await run(`
   const frame=document.createElement('iframe');
   frame.src='https://other.test/target';
   const received=new Promise(resolve=>window.onmessage=e=>resolve(e.data));
   frame.onload=()=>frame.contentWindow.postMessage({nested:[f]},'*');
   document.body.append(frame);
   return received;
 `);
 expect(result).toBe('blocked');
},20000);

test('opening OPFS preserves shared Wasm memory in structured clones and CPU workers',async()=>{
 const result=await run(`
   const m=new WebAssembly.Memory({initial:1,maximum:1,shared:true});
   const words=new Int32Array(m.buffer);
   Atomics.store(words,37,42);
   Object.setPrototypeOf(m,null);
   Object.defineProperty(m,'buffer',{enumerable:true,get(){throw Error('expando')}});
   const copy=structuredClone({m,again:m,f});
   let rejected;
   try{structuredClone(new WebAssembly.Memory({initial:1}))}catch(e){rejected=e.name}
   const url=URL.createObjectURL(new Blob(['onmessage=({data})=>{const a=new Int32Array(data.buffer);postMessage([a.length,Atomics.add(a,37,1)])}'],{type:'text/javascript'}));
   const worker=new Worker(url);
   try{
     const reply=await new Promise((resolve,reject)=>{
       worker.onmessage=e=>resolve(e.data);
       worker.onerror=e=>reject(Error(e.message));
       worker.postMessage(m);
     });
     return [copy.m===copy.again,copy.m instanceof WebAssembly.Memory,await f.isSameEntry(copy.f),
       rejected,reply,Atomics.load(words,37),new Int32Array(copy.m.buffer)[37]];
   }finally{worker.terminate();URL.revokeObjectURL(url)}
 `,{isolated:true,embedder:'require-corp'});
 expect(result).toEqual([true,true,true,'DataCloneError',[16384,42],43,43]);
},20000);

test('OPFS clone preparation preserves native rejections and skips platform expandos',async()=>{
 const result=await run(`
   const bad=[new WeakRef({}),new FinalizationRegistry(()=>{}),[].values(),new Map().keys(),
     (function*(){})(),new URL(location),new URLSearchParams(),new FormData(),
     new Request(location.href),new Response(),new Headers(),new AbortController(),
     new AbortController().signal,new Event('test'),new EventTarget(),new ReadableStream(),
     new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]))),
     new WebAssembly.Global({value:'i32'}),new WebAssembly.Table({element:'anyfunc',initial:1}),
     new WebAssembly.Tag({parameters:[]}),new TextEncoder(),new TextDecoder()];
   let reads=0;
   for(const item of bad.slice(-2).concat(bad.slice(13,15)))
     Object.defineProperty(item,'expando',{enumerable:true,get(){reads++}});
   const errors=bad.map(value=>{
     try{structuredClone({f,value})}catch(e){return e.name}
   });
   const empty={},cloned=structuredClone({f,empty,get later(){empty.added=1},again:empty});
   return [errors,reads,cloned.empty===cloned.again,'added' in cloned.empty];
 `);
 expect(result).toEqual([Array(22).fill('DataCloneError'),0,true,false]);
},20000);

for(const isolated of [false,true])test(`${isolated?'isolated':'ordinary'} dedicated worker flushes OPFS synchronously and holds its lease through flush`,async()=>{
 const result=await run(`
   const url=URL.createObjectURL(new Blob([\`
     onmessage=async({data:f})=>{
       try{
         const h=await f.createSyncAccessHandle(),out=[];
         out.push(crossOriginIsolated,h instanceof FileSystemSyncAccessHandle,h.mode,h.getSize());
         h.truncate(2);
         h.write(new Uint8Array([1,65,66]).subarray(1),{at:3});
         h.write(new Uint8Array([67]));
         const bytes=crossOriginIsolated?new Uint8Array(new SharedArrayBuffer(8)):new Uint8Array(8);
         out.push(h.read(bytes.subarray(1),{at:0}),...bytes);
         h.flush();
         try{await f.createWritable()}catch(e){out.push(e.name)}
         out.push((await f.getFile()).size);
         h.truncate(1);
         h.close();h.close();
         try{h.read(bytes)}catch(e){out.push(e.name)}
         postMessage(out);
       }catch(e){postMessage([e.name,e.message])}
     }
   \`],{type:'text/javascript'}));
   const worker=new Worker(url);
   const reply=new Promise(resolve=>worker.onmessage=e=>resolve(e.data));
   worker.postMessage(f);
   const out=await reply;
   worker.terminate();URL.revokeObjectURL(url);
   return [typeof f.createSyncAccessHandle,typeof FileSystemSyncAccessHandle,...out,await (await f.getFile()).text()];
 `,isolated?{isolated:true,embedder:'require-corp'}:null);
 expect(result).toEqual(['undefined','undefined',isolated,true,'readwrite',7,6,0,99,111,0,65,66,67,0,
   'NoModificationAllowedError',6,'InvalidStateError','c']);
});

for(const isolated of [false,true])test(`OPFS shared access keeps independent cursors and coherent bytes (isolated=${isolated})`,async()=>{
 const result=await run(`
   const url=URL.createObjectURL(new Blob([\`
     onmessage=async({data:f})=>{
       try{
         const out=[],open=mode=>f.createSyncAccessHandle({mode});
         const a=await open('readwrite-unsafe'),b=await open('readwrite-unsafe');
         const buf=new Uint8Array(4);
         b.write(new Uint8Array([66]),{at:1});
         a.write(new Uint8Array([65]));
         b.truncate(3);
         out.push(a.getSize(),a.read(buf),...buf);
         a.close();
         try{await open('read-only')}catch(e){out.push(e.name)}
         b.write(new Uint8Array([67]));
         b.close();
         const x=await open('read-only'),y=await open('read-only');
         out.push(y.read(buf),...buf);
         for(const op of [()=>x.truncate(1),()=>x.write(buf),()=>x.flush()]){
           try{op()}catch(e){out.push(e.name)}
         }
         x.close();y.close();
         const bucket=await navigator.storageBuckets.open('tiny',{quota:1024});
         const small=await (await bucket.getDirectory()).getFileHandle('test',{create:true});
         const h=await small.createSyncAccessHandle();
         h.write(buf);
         try{h.truncate(4096)}catch(e){out.push(e.name)}
         out.push(h.getSize());
         h.close();
         postMessage(out);
       }catch(e){postMessage([e.name,e.message])}
     }
   \`],{type:'text/javascript'}));
   const worker=new Worker(url);
   const reply=new Promise(resolve=>worker.onmessage=e=>resolve(e.data));
   worker.postMessage(f);
   const out=await reply;
   worker.terminate();URL.revokeObjectURL(url);
   return [...out,await (await f.getFile()).text()];
 `,isolated?{isolated:true,embedder:'require-corp'}:null);
 const denied='NoModificationAllowedError';
 expect(result).toEqual([3,2,66,110,0,0,denied,3,65,66,67,0,denied,denied,denied,'QuotaExceededError',4,'ABC']);
});

test('a deleted OPFS source cannot be rebound by name and a failed stream releases its lock',async()=>{
 expect(await run(`
   const snapshot=await f.getFile();
   const destination=await root.getFileHandle('copy',{create:true});
   const stream=await destination.createWritable({mode:'exclusive'});
   await f.remove();
   await root.getFileHandle(f.name,{create:true});
   const out=[];
   try{await stream.write(snapshot)}catch(e){out.push(e.name)}
   try{await stream.close()}catch(e){out.push(e.name)}
   const other=await root.getFileHandle('copy');
   const a=await destination.createWritable(),b=await other.createWritable();
   await a.write('first');await b.write('last');
   await a.close();await b.close();
   return [...out,await (await destination.getFile()).text()];
 `)).toEqual(['NotFoundError','TypeError','last']);
});

test('OPFS observation follows writes across dedicated workers, with path filtering and disconnect',async()=>{
 const result=await run(`
   const dir=await root.getDirectoryHandle('nested',{create:true});
   const file=await dir.getFileHandle('target',{create:true});
   const url=URL.createObjectURL(new Blob([\`
     let h;
     onmessage=async({data})=>{
       if(data==='write')h.write(new Uint8Array([120]));
       else if(data==='close')h.close();
       else h=await data.createSyncAccessHandle();
       postMessage('ok');
     }
   \`],{type:'text/javascript'}));
   const worker=new Worker(url);
   const command=value=>new Promise(resolve=>{
     worker.onmessage=resolve;worker.postMessage(value);
   });
   try{
     await command(file);
     const received=[];
     const done=Promise.withResolvers();
     const observer=new FileSystemObserver((records,self)=>{
       for(const record of records)received.push([self===observer,record.root===root,
         record.relativePathComponents.join('/'),record.type,record.changedHandle?.name]);
       self.disconnect();
       done.resolve();
     });
     await observer.observe(root,{recursive:true});
     await command('write');
     await done.promise;
     await command('close');
     await file.remove();
     await new Promise(r=>setTimeout(r,10));
     return received;
   }finally{worker.terminate();URL.revokeObjectURL(url)}
 `,{isolated:true,embedder:'require-corp'});
 expect(result).toEqual([[true,true,'nested/target','modified','target']]);
},20000);

test('OPFS observers distinguish moves within a subtree and across its boundary',async()=>{
 expect(await run(`
   const dir=await root.getDirectoryHandle('dir',{create:true});
   const changes=[];
   const done=Promise.withResolvers();
   const observer=new FileSystemObserver(records=>{
     for(const r of records)changes.push([r.type,r.relativePathComponents.join('/'),
       r.relativePathMovedFrom?.join('/')??null,r.changedHandle?.kind??null]);
     if(changes.length>=3)done.resolve();
   });
   await observer.observe(dir);
   await f.move(dir,'in');
   await f.move('renamed');
   await f.move(root,'out');
   await done.promise;
   observer.unobserve(dir);
   await f.move(dir,'again');
   await new Promise(r=>setTimeout(r,10));
   return changes;
 `)).toEqual([['appeared','in',null,'file'],['moved','renamed','in','file'],['disappeared','renamed',null,null]]);
},20000);

test('OPFS directory moves preserve subtree contents, parent indexes, locks and identities',async()=>{
 const result=await run(`
   const name='資料夾📁_%',source=await root.getDirectoryHandle(name,{create:true});
   const sibling=await root.getDirectoryHandle(name+'x',{create:true});
   const nested=await source.getDirectoryHandle('nested',{create:true});
   const dest=await root.getDirectoryHandle('dest',{create:true});
   await sibling.getFileHandle('unrelated',{create:true});
   const file=await nested.getFileHandle('payload',{create:true}),id=await file.getUniqueId();
   const stream=await file.createWritable(),out=[];
   await stream.write('payload');
   for(const op of [()=>source.move(dest),()=>source.move(nested),()=>root.move('x'),()=>source.move('test')]){
     try{await op();out.push('unexpected')}catch(e){out.push(e.name)}
   }
   await stream.close();
   const event=Promise.withResolvers(),observer=new FileSystemObserver(records=>event.resolve(records[0].type));
   await observer.observe(file);
   await source.move(dest,'新📁');
   const child=await source.getDirectoryHandle('nested'),moved=await child.getFileHandle('payload');
   out.push(await event.promise,await root.resolve(moved),id===await moved.getUniqueId(),
     await (await moved.getFile()).text(),await Array.fromAsync(sibling.keys()),await Array.fromAsync(child.keys()));
   try{await file.getFile()}catch(e){out.push(e.name)}
   return out;
 `);
 expect(result).toEqual(['NoModificationAllowedError','InvalidModificationError','InvalidModificationError',
   'InvalidModificationError','disappeared',['dest','新📁','nested','payload'],true,'payload',['unrelated'],['payload'],'NotFoundError']);
});

test('picker validation and data transfer snapshots never grant host file access',async()=>{
 const result=await run(`
   const out=[],cause={};
   for(const [method,options] of [
       ['showDirectoryPicker',{startIn:root}],
       ['showOpenFilePicker',{types:[{accept:{'image/png':['.png']}}]}],
       ['showSaveFilePicker',{id:'a'.repeat(33)}],
       ['showOpenFilePicker',{types:[{accept:{'text/plain':['bad']}}]}],
       ['showDirectoryPicker',{get mode(){throw cause}}]]){
     try{await window[method](options);out.push('opened')}
     catch(e){out.push(e===cause?'author':e instanceof DOMException||e instanceof TypeError?e.name:'foreign')}
   }
   const dt=new DataTransfer();
   const item=dt.items.add(await f.getFile());
   out.push(await item.getAsFileSystemHandle(),await item.getAsFile().text());
   const frame=document.createElement('iframe');
   frame.src='data:text/html,'+encodeURIComponent(\`<script>
     navigator.storage.getDirectory().catch(e=>parent.postMessage(
       [origin,isSecureContext,typeof showDirectoryPicker,typeof FileSystemDirectoryHandle,e.name],'*'));
     </script>\`);
   const reply=new Promise(resolve=>addEventListener('message',e=>resolve(e.data),{once:true}));
   document.body.append(frame);
   return [...out,await reply];
 `);
 expect(result).toEqual(['SecurityError','SecurityError','TypeError','TypeError','author',null,'content',
   ['null',true,'function','function','SecurityError']]);
});

import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(code){
 const host=new RendererHost({timeout:15000,fetch:url=>new Response(new URL(url).pathname==='/worker.js'
   ?'onmessage=async ({data:f})=>postMessage([f instanceof FileSystemFileHandle,await (await f.getFile()).text(),f]);'
   :'<script>window.onmessage=e=>parent.postMessage("leaked","*");window.onmessageerror=e=>parent.postMessage("blocked","*");<\/script>',
   {headers:{'content-type':new URL(url).pathname==='/worker.js'?'text/javascript':'text/html'}})});
 try{
   await host.call('loadDocument',{url:'https://files.test/',source:'<!doctype html><body>'});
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

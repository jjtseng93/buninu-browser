import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
const source=`(async()=>{
 const read=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const channel=new MessageChannel(),closed=new MessageChannel(),moved=new MessageChannel(),sink=new MessageChannel();
 closed.port1.close();sink.port1.postMessage(0,[moved.port1]);
 const event=new Event('kept'),target=new EventTarget();let reads=0;
 Object.setPrototypeOf(event,Object.prototype);
 for(const value of [event,target,channel])Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw Error('author getter');}});
 const open=indexedDB.open('platform-'+crypto.randomUUID());let failures=[],names=[],fake,active;
 open.onupgradeneeded=()=>{
  const db=open.result,tx=open.transaction,store=db.createObjectStore('s');
  const values=[event,target,channel,channel.port1,closed.port1,moved.port1,db,tx,open];
  for(const value of values){try{store.add({nested:new Map([[1,new Set([value])]])},1);failures.push('accepted');}catch(e){failures.push(e.name);}}
  // A visible prototype alone does not create platform internal slots.
  fake=Object.create(Event.prototype);fake.answer=42;store.add(fake,2);
  try{store.add(new Error('outer',{cause:event}),3);failures.push('accepted');}catch(e){failures.push(e.name);}
  store.add('still active',4);active=tx.mode;
 };
 const db=await read(open),values=await read(db.transaction('s').objectStore('s').getAll());db.close();
 for(const c of [channel,closed,moved,sink]){c.port1.close();c.port2.close();}
 return {failures,reads,active,values};
})()`;
for(const worker of [false,true])test(`IndexedDB rejects Events, EventTargets and messaging objects in ${worker?'Worker':'Window'}`,async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://idb-rejection.test/',source:'<!doctype html><body>'});
  const code=worker?`new Promise(resolve=>{const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source+'.then(postMessage,e=>postMessage({error:e.name,message:e.message}))')}])));w.onmessage=e=>{resolve(e.data);w.terminate();};w.onerror=e=>{resolve({error:e.message});w.terminate();};})`:source;
  expect(await host.call('evaluate',code)).toEqual({failures:Array(10).fill('DataCloneError'),reads:0,active:'versionchange',values:[{answer:42},'still active']});
 }finally{await host.close();}
},25000);

test('IndexedDB recognizes foreign-realm Event brands without trusting prototype names',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://idb-rejection.test/',source:'<!doctype html><iframe></iframe>'});
  expect(await host.call('evaluate',`new Promise(resolve=>{
   const foreign=document.querySelector('iframe').contentWindow,event=new foreign.Event('x');Object.setPrototypeOf(event,null);
   const open=indexedDB.open('foreign-'+crypto.randomUUID());let result;
   open.onupgradeneeded=()=>{try{open.result.createObjectStore('s').add(event,1);result='accepted';}catch(e){result=e.name;}};
   open.onsuccess=()=>{open.result.close();resolve(result);};open.onerror=()=>resolve(open.error.name);
  })`)).toBe('DataCloneError');
 }finally{await host.close();}
},25000);

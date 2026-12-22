// Run from the checkout to measure. Uses the production SES renderer and
// controller with an isolated, in-memory SQLite backing store.
import {resolve} from 'node:path';
import {strictEqual} from 'node:assert';
const {RendererHost}=await import(resolve('lib/renderer/host.js'));
const iterations=Number(process.argv[2]??8);
if(!Number.isSafeInteger(iterations)||iterations<1)throw Error('Expected a positive iteration count');
const host=new RendererHost({timeout:30000,indexedDBDirectory:null,memoryScope:Symbol('benchmark')});
try{
  await host.call('loadDocument',{url:'https://idb.test/page',source:'<!doctype html><body>'});
  await host.call('whenLoaded');
  strictEqual(await host.call('evaluate',`new Promise((resolve,reject)=>{
    const open=indexedDB.open('writes');
    open.onupgradeneeded=()=>open.result.createObjectStore('data',{autoIncrement:true}).createIndex('byName','name');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      window.writeBatch=n=>new Promise((done,fail)=>{
        const tx=db.transaction('data','readwrite'),store=tx.objectStore('data');
        const start=performance.now();
        let delivered=0;
        const check=e=>{if(++delivered!==e.target.result)throw Error('Unexpected key order')};
        for(let i=0;i<n;i++){
          const request=store.put({name:'user-'+i,count:i,value:[1,2,3]},i+1);
          request.onsuccess=check;
        }
        tx.onabort=()=>fail(tx.error||Error('Transaction aborted'));
        tx.oncomplete=()=>done([performance.now()-start,delivered]);
      });
      window.readIndex=()=>new Promise((done,fail)=>{
        const r=db.transaction('data').objectStore('data').index('byName').count();
        r.onerror=()=>fail(r.error);
        r.onsuccess=()=>done(r.result);
      });
      resolve(true);
    }
  })`),true);
  const times=[];
  for(let i=-1;i<iterations;i++){
    const size=i<0?64:400;
    const out=await host.call('evaluate',`writeBatch(${size})`);
    strictEqual(out?.[1],size,'Missing success events: '+JSON.stringify(out));
    if(i>=0)times.push(out[0]);
  }
  strictEqual(await host.call('evaluate','readIndex()'),400);
  const sorted=times.toSorted((a,b)=>a-b);
  const median=(sorted[(iterations-1)>>1]+sorted[iterations>>1])/2;
  console.log(JSON.stringify({bun:Bun.version,revision:Bun.revision,rows:400,medianMs:median,times}));
}finally{host.close()}

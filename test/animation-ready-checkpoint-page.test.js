import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function checkpoint(foreign) {
  const probe=document.createElement('div').animate(null,100000);
  const available='ready' in probe&&'pending' in probe;probe.cancel();
  if(!available)return {missing:'Animation ready/pending'};
  const owner=foreign?document.querySelector('iframe').contentWindow:globalThis;
  const db=await new Promise((resolve,reject)=>{
    const request=owner.indexedDB.open('ready-checkpoint-'+crypto.randomUUID());
    request.onupgradeneeded=()=>request.result.createObjectStore('s');
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  const animation=document.getElementById('box').animate(null,100000),events=[],times=[];
  let completed;
  try {
    const frame=await new Promise((resolve,reject)=>{
      animation.ready.then(()=>{
        try {
          events.push('ready');times.push(animation.currentTime);
          const transaction=db.transaction('s','readwrite'),store=transaction.objectStore('s');
          completed=new Promise((yes,no)=>{transaction.oncomplete=yes;transaction.onabort=()=>no(transaction.error);});
          store.put('sync',1);
          let nested=false;
          const target=new EventTarget();
          target.addEventListener('nested',()=>Promise.resolve().then(()=>{nested=true;events.push('synthetic-microtask');}));
          target.addEventListener('nested',()=>events.push('listener:'+nested));
          target.dispatchEvent(new Event('nested'));events.push('returned:'+nested);
          Promise.resolve().then(()=>{try{events.push('microtask');times.push(animation.currentTime);store.put('microtask',2);}catch(error){reject(error);}});
          requestAnimationFrame(()=>{
            events.push('raf');times.push(animation.currentTime);
            let error;try{store.put('late',3);}catch(failure){error=failure;}
            resolve({inactive:error?.name==='TransactionInactiveError',localError:!!error&&Object.getPrototypeOf(error)===owner.DOMException.prototype});
          });
        }catch(error){reject(error);}
      },reject);
    });
    await completed;
    const values=await new Promise((resolve,reject)=>{
      const request=db.transaction('s').objectStore('s').getAll();
      request.onsuccess=()=>resolve(Array.from(request.result));request.onerror=()=>reject(request.error);
    });
    return {...frame,events,times,values};
  }finally{animation.cancel();db.close();}
}

for(const foreign of [false,true])test(`ready reactions finish transaction cleanup before rAF across ${foreign?'different page realms':'one page realm'}`,async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://ready-checkpoint.test/',source:'<!doctype html><body><div id="box"></div><iframe srcdoc="child"></iframe>'});
    await host.call('whenLoaded');
    const result=await host.call('evaluate',`(${checkpoint})(${foreign}).catch(error=>({error:error.name,message:error.message}))`);
    expect(result).toEqual({inactive:true,localError:true,events:['ready','listener:false','returned:false','synthetic-microtask','microtask','raf'],times:[0,0,0],values:['sync','microtask']});
  }finally{await host.close();}
},30000);

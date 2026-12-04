import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body) {
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://registry-clone.test/',source:'<!doctype html><body><iframe></iframe>'});
  return await host.call('evaluate',`(async()=>{const other=document.querySelector('iframe').contentWindow;${body}})()`);
 } finally {await host.close();}
}

test('registry instances and subclasses reject cloning and postMessage across same-origin realms',async()=>{
 const value=await page(`
  const channel=new MessageChannel(),caught=fn=>{try{fn();return 'accepted';}catch(e){return e.name;}};
  class Derived extends CustomElementRegistry {#token=53;read(){return this.#token;}}
  const derived=new Derived(),values=[customElements,new CustomElementRegistry(),derived,other.customElements,new other.CustomElementRegistry()];
  let reads=0;const failures=[];
  for(const value of values) {
   Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw Error('author getter');}});
   failures.push(caught(()=>structuredClone({nested:[value]})),caught(()=>other.structuredClone(value)),caught(()=>channel.port1.postMessage({value})),caught(()=>window.postMessage(value,'*')));
  }
  class Author extends HTMLElement{};derived.define('scope-subclass',Author);
  const element=document.createElement('scope-subclass',{customElementRegistry:derived});
  const lookalike=Object.create(CustomElementRegistry.prototype);lookalike.answer=59;
  const cloned=structuredClone(lookalike),buffer=new ArrayBuffer(19);
  const transfer=caught(()=>channel.port1.postMessage({registry:derived},[buffer]));channel.port1.close();channel.port2.close();
  return {failures,reads,subclass:[derived instanceof Derived,derived.read()===53,element instanceof Author,element.customElementRegistry===derived],lookalike:cloned.answer,transfer:[transfer,buffer.byteLength]};
 `);
 expect(value).toEqual({failures:Array(20).fill('DataCloneError'),reads:0,subclass:[true,true,true,true],lookalike:59,transfer:['DataCloneError',19]});
},30000);

test('IndexedDB rejects registry internal slots while retaining transaction usability and author lookalikes',async()=>{
 const value=await page(`
  const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const registry=new other.CustomElementRegistry(),plain=new CustomElementRegistry();Object.setPrototypeOf(plain,null);
  let reads=0;for(const value of [registry,plain,customElements])Object.defineProperty(value,'trap',{enumerable:true,get(){reads++;throw Error('author getter');}});
  const open=indexedDB.open('registry-clone-'+crypto.randomUUID()),failures=[];let mode;
  open.onupgradeneeded=()=>{
   const store=open.result.createObjectStore('s');
   const graphs=[customElements,registry,plain,{nested:new Map([[registry,new Set([customElements])]])},new Error('cause',{cause:registry})];
   graphs.forEach((value,i)=>{try{store.add(value,i);failures.push('accepted');}catch(e){failures.push(e.name);}});
   const lookalike=Object.create(CustomElementRegistry.prototype);lookalike.answer=61;store.add(lookalike,20);store.add('active',21);mode=open.transaction.mode;
  };
  const db=await read(open),stored=await read(db.transaction('s').objectStore('s').getAll());db.close();
  return {failures,reads,mode,stored};
 `);
 expect(value).toEqual({failures:Array(5).fill('DataCloneError'),reads:0,mode:'versionchange',stored:[{answer:61},'active']});
},30000);

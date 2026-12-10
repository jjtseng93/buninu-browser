import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RendererHost} from '../lib/renderer/host.js';
import {webLocksCases,webLocksWorkerCases} from './fixtures/web-locks-cases.js';
import expected from './fixtures/web-locks-results.json' with {type:'json'};
import workerExpected from './fixtures/web-locks-worker-results.json' with {type:'json'};

const load=(host,url='https://web-locks.test/')=>host.call('loadDocument',{url,source:'<!doctype html>'});
test('Web Locks match Chromium IDL, lifetimes, FIFO/shared fairness, cancellation, stealing and realms',async()=>{
  const host=new RendererHost();
  try {await load(host);expect(await host.call('evaluate',`(${webLocksCases})()`)).toEqual(expected);}
  finally {host.close();}
},20000);

test('classic and module workers have independent navigators, share locks and release them on termination',async()=>{
  const host=new RendererHost();
  try {await load(host);expect(await host.call('evaluate',`(${webLocksWorkerCases})()`)).toEqual(workerExpected);}
  finally {host.close();}
},20000);

test('same-origin renderer hosts coordinate locks within a profile and release on navigation or exit',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'buninu-locks-'));
  const a=new RendererHost({indexedDBDirectory:directory}),b=new RendererHost({indexedDBDirectory:directory});
  const otherOrigin=new RendererHost({indexedDBDirectory:directory}),otherProfile=new RendererHost({indexedDBDirectory:directory+'/other'});
  try {
    await load(a);await load(b);await load(otherOrigin,'https://other-locks.test/');await load(otherProfile);
    const hold=`new Promise(resolve=>{navigator.locks.request('shared-resource',()=>{resolve(true);return new Promise(()=>{});});})`;
    expect(await a.call('evaluate',hold)).toBe(true);
    const available=`navigator.locks.request('shared-resource',{ifAvailable:true},lock=>lock!==null)`;
    expect(await b.call('evaluate',available)).toBe(false);
    expect(await otherOrigin.call('evaluate',available)).toBe(true);
    expect(await otherProfile.call('evaluate',available)).toBe(true);
    await b.call('evaluate',`globalThis.next=navigator.locks.request('shared-resource',()=>23);'queued'`);
    await load(a);
    expect(await b.call('evaluate','next')).toBe(23);
    expect(await a.call('evaluate',hold)).toBe(true);
    await b.call('evaluate',`globalThis.next=navigator.locks.request('shared-resource',()=>24);'queued'`);
    a.close();expect(await b.call('evaluate','next')).toBe(24);
  } finally {
    for(const host of [a,b,otherOrigin,otherProfile])host.close();
    await Promise.resolve();rmSync(directory,{recursive:true,force:true});
  }
},30000);

test('abort uses internal signal state, author exceptions retain identity, and intrinsic replacements do not break locks',async()=>{
  const host=new RendererHost();
  try {
    await load(host);
    expect(await host.call('evaluate',`(async()=>{
      const originalPromise=Promise,sentinel={};let release,entered;
      const ready=new originalPromise(r=>entered=r),hold=new originalPromise(r=>release=r);
      const owner=navigator.locks.request('abort',()=>{entered();return hold;});await ready;
      const signal=new AbortController();signal.signal.addEventListener('abort',e=>e.stopImmediatePropagation());
      Object.defineProperties(signal.signal,{aborted:{get(){throw sentinel;}},reason:{get(){throw sentinel;}}});
      let called=false;const waiting=navigator.locks.request('abort',{signal:signal.signal},()=>called=true);
      const before=(await navigator.locks.query()).pending.length;
      signal.abort(sentinel);const reason=await waiting.then(()=>false,e=>e===sentinel);
      release();await owner;
      const bad={get mode(){throw sentinel;}};
      const conversion=await navigator.locks.request('x',bad,()=>{}).then(()=>false,e=>e===sentinel);
      globalThis.Promise=function(){throw sentinel;};
      const result=navigator.locks.request('saved-intrinsics',()=>7);
      const intrinsic=Object.getPrototypeOf(result)===originalPromise.prototype;
      const value=await result;globalThis.Promise=originalPromise;
      return [before,reason,called,conversion,intrinsic,value];
    })()`)).toEqual([1,true,false,true,true,7]);
  } finally {host.close();}
},20000);

test('insecure contexts omit Web Locks and opaque secure frames reject storage access',async()=>{
  const host=new RendererHost();
  try {
    await load(host,'http://insecure-locks.test/');
    expect(await host.call('evaluate',`[typeof navigator.locks,typeof Lock,typeof LockManager]`)).toEqual(['undefined','undefined','undefined']);
    await load(host);
    expect(await host.call('evaluate',`new Promise(resolve=>{
      addEventListener('message',event=>resolve(event.data),{once:true});
      const frame=document.createElement('iframe');frame.sandbox='allow-scripts';
      frame.srcdoc='<script>Promise.all([navigator.locks.request("x",()=>{}),navigator.locks.query()].map(p=>p.then(()=>"allowed",e=>e.name))).then(value=>parent.postMessage(value,"*"));<\\/script>';
      document.body.appendChild(frame);
    })`)).toEqual(['SecurityError','SecurityError']);
  } finally {host.close();}
},20000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {eventPathCases} from './fixtures/event-path-cases.js';
import expected from './fixtures/event-path-results.json' with {type:'json'};

// Captured in Chromium: shared dispatch paths, closed-tree filtering, related
// targets, mutation snapshots and result ownership in pages/frames/workers.
test('event paths and related targets match Chromium across DOM trees and realms',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://event-path.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${eventPathCases})()`)).toEqual(expected);
  }finally{host.close();}
},20000);

test('IndexedDB request paths preserve their target across transaction and database parents',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://event-path.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
      const open=indexedDB.open(${JSON.stringify('event-path-'+crypto.randomUUID())});
      open.onupgradeneeded=()=>open.result.createObjectStore('s');open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('s','readwrite'),store=tx.objectStore('s'),seen=[];
        store.add(1,1);const request=store.add(2,1);let captured;
        const label=t=>t===request?'request':t===tx?'transaction':t===db?'database':'unknown';
        for(const target of [request,tx,db])target.addEventListener('error',event=>{
          captured=event;seen.push([label(event.currentTarget),label(event.target),event.eventPhase,event.composedPath().map(label)]);
          event.preventDefault();
        });
        tx.oncomplete=()=>{db.close();resolve([seen,captured.composedPath().length]);};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    })`)).toEqual([[
      ['request','request',2,['request','transaction','database']],
      ['transaction','request',3,['request','transaction','database']],
      ['database','request',3,['request','transaction','database']],
    ],0]);
  }finally{host.close();}
},20000);

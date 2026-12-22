import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('storage access queries use the active receiver document and its promise realm', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://storage.test/',source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const child = frame.contentDocument, childPromise = frame.contentWindow.Promise;
      const detached = document.implementation.createHTMLDocument();
      const rows = [];
      for (const key of ['hasStorageAccess','hasUnpartitionedCookieAccess']) {
        const method = Document.prototype[key];
        const a = method.call(document), b = method.call(document), c = method.call(child);
        const row = [method.length,a !== b,a instanceof Promise,await a,c instanceof childPromise,await c];
        for (const target of [detached,{}]) {
          const promise = method.call(target);
          try { await promise; } catch (e) { row.push([promise instanceof Promise,e.name,e instanceof TypeError,e instanceof DOMException]); }
        }
        rows.push(row);
      }
      frame.remove();
      try { await document.hasStorageAccess.call(child); } catch (e) { rows.push(e.name); }
      return rows;
    })()`);
    const row = [0,true,true,true,true,true,[true,'InvalidStateError',false,true],[true,'TypeError',true,false]];
    expect(result).toEqual([row,row,'InvalidStateError']);
  } finally { await host.close(); }
},20000);

test('storage access excludes insecure and opaque documents, even if the public flag is overwritten', async () => {
  const host = new RendererHost();
  try {
    for (const url of ['http://storage.test/','about:blank']) {
      await host.call('loadDocument',{url,source:'<!doctype html><body>'});
      expect(await host.call('evaluate', `(async () => {
        Object.defineProperty(window,'isSecureContext',{value:true});
        return [await document.hasStorageAccess(),await document.hasUnpartitionedCookieAccess()];
      })()`)).toEqual([false,false]);
    }
  } finally { await host.close(); }
},20000);

test('an opaque sandbox cannot report unpartitioned access under a secure parent', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://storage.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      addEventListener('message', e => resolve([e.origin,e.data]), {once:true});
      frame.srcdoc = "<script>document.hasStorageAccess().then(v => parent.postMessage(v, '*'))</script>";
      document.body.append(frame);
    })`)).toEqual(['null',false]);
  } finally { await host.close(); }
},20000);

test('storage access requests validate their dictionary, active document and handle realm',async()=>{
 const host=new RendererHost({memoryScope:Symbol('storage access')});
 try{
   await host.call('loadDocument',{url:'https://storage.test/',source:'<!doctype html><body>'});
   expect(await host.call('evaluate',`(async()=>{
     const out=[document.requestStorageAccess.length,await document.requestStorageAccess()===undefined];
     for(const option of [{},{all:false},1]){
       try{await document.requestStorageAccess(option)}catch(e){out.push(e.name)}
     }
     const child=document.createElement('iframe');document.body.append(child);
     const win=child.contentWindow;
     const p=document.requestStorageAccess.call(child.contentDocument,{indexedDB:true});
     const h=await p;
     out.push(p instanceof win.Promise,h instanceof win.StorageAccessHandle,h.indexedDB instanceof win.IDBFactory,
       h.indexedDB===h.indexedDB,h.indexedDB!==win.indexedDB);
     try{(await document.requestStorageAccess({cookies:true})).indexedDB}catch(e){out.push(e.name)}
     try{await document.requestStorageAccess.call({})}catch(e){out.push(e instanceof TypeError)}
     const doc=child.contentDocument;child.remove();
     try{await doc.requestStorageAccess()}catch(e){out.push(e.name)}
     return out;
   })()`)).toEqual([0,true,'InvalidStateError','InvalidStateError','TypeError',true,true,true,true,true,
      'InvalidStateError',true,'InvalidStateError']);
 }finally{host.close()}
},25000);

const topSite='https://first.test',otherSite='https://third.test';
const storageHost=()=>new RendererHost({timeout:20000,memoryScope:Symbol('grant'),indexedDBDirectory:null,
 fetch:async url=>new Response('<!doctype html><body><script>parent.postMessage("ready","*")</script>',
  {headers:{'content-type':'text/html',...(new URL(url).pathname==='/blocked'?{'permissions-policy':'storage-access=()'}:{})}})});
async function loadFrame(parent,url,attributes={}){
 await parent.call('evaluate',`new Promise(resolve=>{
   const frame=document.createElement('iframe');
   for(const [key,value] of Object.entries(${JSON.stringify(attributes)}))frame.setAttribute(key,value);
   addEventListener('message',e=>{if(e.data==='ready')resolve(true)},{once:true});
   frame.src=${JSON.stringify(url)};document.body.append(frame);
 })`);
 return parent.targetForDocument(url);
}
const accessError=`document.requestStorageAccess({indexedDB:true}).then(()=>null,e=>e.name)`;
test('an explicitly granted nested frame sees first-party databases only through its revocable handle',async()=>{
 const host=storageHost();
 try{
   await host.call('loadDocument',{url:topSite+'/',source:'<!doctype html><body>'});
   await host.call('evaluate',`new Promise(resolve=>{
     const req=indexedDB.open('first');req.onsuccess=()=>{req.result.close();resolve(true)};
   })`);
   const foreign=await loadFrame(host,otherSite+'/embed');
   const inner=await loadFrame(foreign,topSite+'/nested');
   expect(await inner.call('evaluate',accessError)).toBe('NotAllowedError');
   const grant={name:'storage-access',state:'granted'};
   foreign.setPermission(grant);
   expect(await inner.call('evaluate',accessError)).toBe('NotAllowedError');
   inner.setPermission(grant);
   expect(await inner.call('evaluate',`(async()=>{
    globalThis.handle=await document.requestStorageAccess({indexedDB:true});
    globalThis.db=handle.indexedDB;
    await new Promise(resolve=>{
      const req=db.open('through-handle');
      req.onupgradeneeded=()=>req.result.createObjectStore('items');
      req.onsuccess=()=>{req.result.close();resolve()};
    });
    return [(await db.databases()).map(x=>x.name).sort(),await indexedDB.databases()];
   })()`)).toEqual([['first','through-handle'],[]]);
   expect(await host.call('evaluate',`indexedDB.databases().then(v=>v.map(x=>x.name).sort())`))
     .toEqual(['first','through-handle']);
   inner.setPermission({...grant,state:'denied'});
   expect(await inner.call('evaluate',`db.databases().then(()=>null,e=>e.name)`)).toBe('SecurityError');
   inner.setPermission(grant);
   expect(await inner.call('evaluate',`db.databases().then(()=>null,e=>e.name)`)).toBe('SecurityError');
 }finally{host.close()}
},30000);

test('sandbox, credentialless and Permissions Policy constrain storage access despite a grant',async()=>{
 const host=storageHost();
 try{
   await host.call('loadDocument',{url:topSite+'/',source:'<!doctype html><body>'});
   host.setPermission({name:'storage-access',state:'granted',origin:otherSite});
   for(const [path,attrs,expected] of [
      ['/allowed',{},null],['/blocked',{},'NotAllowedError'],['/restricted',{allow:"storage-access 'none'"},'NotAllowedError'],
      ['/no-grant',{sandbox:'allow-scripts allow-same-origin'},'NotAllowedError'],
      ['/sandbox',{sandbox:'allow-scripts allow-same-origin allow-storage-access-by-user-activation'},null],
      ['/credentialless',{credentialless:''},'NotAllowedError'],
   ]){
     const frame=await loadFrame(host,otherSite+path,attrs);
     expect([path,await frame.call('evaluate',accessError)]).toEqual([path,expected]);
     await host.call('evaluate',"document.querySelector('iframe').remove()");
   }
 }finally{host.close()}
},45000);

test('granted OPFS access keeps the frame partition intact and revokes derived file handles',async()=>{
 const host=storageHost();
 try{
   await host.call('loadDocument',{url:topSite+'/',source:'<!doctype html><body>'});
   await host.call('evaluate',`navigator.storage.getDirectory().then(r=>r.getFileHandle('private',{create:true})).then(()=>true)`);
   const foreign=await loadFrame(host,otherSite+'/embed');
   const inner=await loadFrame(foreign,topSite+'/nested');
   const grant={name:'storage-access',state:'granted'};
   inner.setPermission(grant);
   expect(await inner.call('evaluate',`(async()=>{
     const result=[];
     try{await (await document.requestStorageAccess({indexedDB:true})).getDirectory()}catch(e){result.push(e.name)}
     globalThis.access=await document.requestStorageAccess({getDirectory:true});
     const p=access.getDirectory();
     globalThis.dir=await p;
     globalThis.saved=await dir.getFileHandle('private');
     try{await (await navigator.storage.getDirectory()).getFileHandle('private')}catch(e){result.push(e.name)}
     try{structuredClone(saved)}catch(e){result.push(e.name)}
     return [...result,p instanceof Promise,dir instanceof FileSystemDirectoryHandle,saved.name];
   })()`)).toEqual(['InvalidStateError','NotFoundError','DataCloneError',true,true,'private']);
   const stale=`Promise.all([access.getDirectory(),dir.getFileHandle('private'),saved.getFile()]
     .map(p=>p.then(()=>null,e=>e.name)))`;
   inner.setPermission({...grant,state:'denied'});
   expect(await inner.call('evaluate',stale)).toEqual(Array(3).fill('SecurityError'));
   inner.setPermission(grant);
   expect(await inner.call('evaluate',stale)).toEqual(Array(3).fill('SecurityError'));
   expect(await inner.call('evaluate',`(async()=>{
     const r=await (await document.requestStorageAccess({all:true})).getDirectory();
     return (await r.getFileHandle('private')).name;
   })()`)).toBe('private');
 }finally{host.close()}
},30000);

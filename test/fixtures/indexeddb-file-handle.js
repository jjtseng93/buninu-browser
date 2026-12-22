import {RendererHost} from '../../lib/renderer/host.js';
const [directory,mode]=process.argv.slice(2);
if(!directory||!['write','read','stale'].includes(mode))throw Error('Expected profile path and mode');
const host=new RendererHost({timeout:20000,indexedDBDirectory:directory});
try{
  await host.call('loadDocument',{url:'https://saved.test/',source:'<!doctype html>'});
  const result=await host.call('evaluate',`(async()=>{
    const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    const r=indexedDB.open('test',9);
    r.onupgradeneeded=()=>r.result.createObjectStore('s').createIndex('name','name');
    const db=await request(r);
    if(${mode==='write'}){
      const bucket=await navigator.storageBuckets.open('photos');
      const root=await bucket.getDirectory(),dir=await root.getDirectoryHandle('相簿',{create:true});
      const f=await dir.getFileHandle('a.txt',{create:true}),writer=await f.createWritable();
      await writer.write('v1');
      await writer.close();
      const graph={name:'test',root,dir,f,alias:f,map:new Map([[f,dir]]),blob:new Blob(['snapshot'])};
      Object.defineProperty(f,'name',{enumerable:true,get(){throw Error('Unexpected expando read')}});
      graph.self=graph;
      const tx=db.transaction('s','readwrite');
      tx.objectStore('s').put(graph,1);
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
      db.close();
      const replacement=await f.createWritable();
      await replacement.write('v2');
      await replacement.close();
      return true;
    }
    const tx=db.transaction('s');
    const req=tx.objectStore('s').index('name').get('test');
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
    db.close();
    const value=req.result,{f,root,dir}=value;
    if(${mode==='stale'}){
      try{await f.getFile();return 'rebound'}catch(e){return e.name}
    }
    const file=await f.getFile();
    const row=[f instanceof FileSystemFileHandle,f instanceof FileSystemHandle,root instanceof FileSystemDirectoryHandle,
      file instanceof File,file.name,await file.text(),await value.blob.text(),value.self===value,
      f===value.alias,value.map.get(f)===dir,await root.resolve(f),await f.isSameEntry(await dir.getFileHandle('a.txt'))];
    await navigator.storageBuckets.delete('photos');
    await navigator.storageBuckets.open('photos');
    return row;
  })()`);
  console.log(JSON.stringify(result));
}finally{host.close()}

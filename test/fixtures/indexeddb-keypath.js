// Literal source avoids host transpiler substitutions in Window/Worker code.
export const identitySource=String.raw`(async()=>{
 const result=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const finish=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 const r=indexedDB.open('keypath-identity-'+crypto.randomUUID());
 r.onupgradeneeded=()=>{const s=r.result.createObjectStore('s',{keyPath:['a','b']});s.createIndex('i',['c','d']);s.createIndex('text','id');r.result.createObjectStore('text',{keyPath:'id'});r.result.createObjectStore('plain');};
 const db=await result(r);
 try{
  const tx1=db.transaction(['s','text','plain']),done1=finish(tx1),s1=tx1.objectStore('s'),i1=s1.index('i');
  const tx2=db.transaction('s'),done2=finish(tx2),s2=tx2.objectStore('s'),i2=s2.index('i');
  const a=s1.keyPath,b=i1.keyPath,c=s2.keyPath,d=i2.keyPath;
  const same=[s1.keyPath===a,i1.keyPath===b],distinct=[a!==c,b!==d];
  const realms=[Object.getPrototypeOf(a)===Array.prototype,Object.getPrototypeOf(b)===Array.prototype];
  a[0]='public-store';b[0]='public-index';
  const values=[...c,...d],mutable=[s1.keyPath[0],i1.keyPath[0]];
  const primitives=[tx1.objectStore('text').keyPath,tx1.objectStore('plain').keyPath,s1.index('text').keyPath];
  let touches=0;const brands=[];
  const trap={get(){touches++;throw Error('author trap');},getPrototypeOf(){touches++;throw Error('author trap');}};
  for(const [Interface,object]of [[IDBObjectStore,s1],[IDBIndex,i1]]){
   const get=Object.getOwnPropertyDescriptor(Interface.prototype,'keyPath').get;
   const revoked=Proxy.revocable(object,{});revoked.revoke();
   for(const receiver of [{},Interface.prototype,new Proxy(object,trap),revoked.proxy]){
    let caught;try{get.call(receiver);}catch(error){caught=error;}
    brands.push(Object.getPrototypeOf(caught)===TypeError.prototype);
   }
  }
  await Promise.all([done1,done2]);return {same,distinct,realms,values,mutable,primitives,brands,touches};
 }finally{db.close();}
})()`;
export const identityExpected={same:[true,true],distinct:[true,true],realms:[true,true],values:['a','b','c','d'],mutable:['public-store','public-index'],primitives:['id',null,'id'],brands:Array(8).fill(true),touches:0};

export const mutationSource=String.raw`(async()=>{
 const result=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const finish=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 const reports=[];
 for(const mode of ['upgrade','write']){
  const name='keypath-metadata-'+crypto.randomUUID(),open=indexedDB.open(name);
  const value={a:1,b:2,wrong:9,tag:'real',category:'c',wrongTag:'fake'};
  const mutate=s=>{s.keyPath[0]='wrong';s.index('i').keyPath[0]='wrongTag';};
  open.onupgradeneeded=()=>{
   const s=open.result.createObjectStore('s',{keyPath:['a','b']});s.createIndex('i',['tag','category']);
   if(mode==='upgrade'){mutate(s);s.put(value);}
  };
  const db=await result(open);
  try{
   if(mode==='write'){const tx=db.transaction('s','readwrite'),done=finish(tx),s=tx.objectStore('s');mutate(s);s.put(value);await done;}
  }finally{db.close();}
  const reopened=await result(indexedDB.open(name));
  try{
   const tx=reopened.transaction('s'),done=finish(tx),s=tx.objectStore('s'),i=s.index('i');
   const keys=result(s.getAllKeys()),cursor=result(i.openKeyCursor());
   const all=await keys,first=await cursor;await done;
   reports.push({mode,storePath:[...s.keyPath],indexPath:[...i.keyPath],keys:all,indexKey:first.key});
  }finally{reopened.close();}
 }
 return reports;
})()`;
export const mutationExpected=['upgrade','write'].map(mode=>({mode,storePath:['a','b'],indexPath:['tag','category'],keys:[[1,2]],indexKey:['real','c']}));

export const rollbackSource=String.raw`(async()=>{
 const result=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const finish=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 const name='keypath-rollback-'+crypto.randomUUID(),first=indexedDB.open(name);
 first.onupgradeneeded=()=>{const s=first.result.createObjectStore('s',{keyPath:['a']});s.createIndex('i',['tag']);};
 (await result(first)).close();
 let cached,observed;
 const upgrade=indexedDB.open(name,2);
 upgrade.onupgradeneeded=()=>{
  const s=upgrade.transaction.objectStore('s'),i=s.index('i'),a=s.keyPath,b=i.keyPath;
  a[0]='public-store';b[0]='public-index';s.name='renamed';i.name='renamed-index';
  upgrade.transaction.abort();cached=[s.keyPath===a,i.keyPath===b];observed=[s.keyPath[0],i.keyPath[0]];
 };
 let error;try{await result(upgrade);}catch(e){error=e.name;}
 const db=await result(indexedDB.open(name));
 try{
  const tx=db.transaction('s'),done=finish(tx),s=tx.objectStore('s'),i=s.index('i');
  const schema={storePath:[...s.keyPath],indexPath:[...i.keyPath],version:db.version};await done;
  return {cached,observed,error,schema};
 }finally{db.close();}
})()`;
export const rollbackExpected={cached:[true,true],observed:['public-store','public-index'],error:'AbortError',schema:{storePath:['a'],indexPath:['tag'],version:1}};

export const iframeSource=String.raw`(async()=>{
 const frame=document.createElement('iframe');document.body.append(frame);
 const other=frame.contentWindow,nativeArray=other.Array;
 const request=other.indexedDB.open('keypath-intrinsics-'+crypto.randomUUID());
 request.onupgradeneeded=()=>{const s=request.result.createObjectStore('s',{keyPath:['a']});s.createIndex('i',['tag']);};
 const db=await new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
 try{
  const tx=db.transaction('s'),done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);}),s=tx.objectStore('s'),i=s.index('i');
  let called=0;other.Array=function(){called++;throw Error('author Array constructor');};
  let values;
  try{values=[s.keyPath,i.keyPath];}finally{other.Array=nativeArray;}
  const reflection=Object.getOwnPropertyDescriptor(other.IDBObjectStore.prototype,'keyPath').get.constructor('return typeof Bun + ":" + typeof process + ":" + typeof require')();
  const realms=values.map(value=>Object.getPrototypeOf(value)===nativeArray.prototype);
  await done;return {called,realms,values,reflection};
 }finally{db.close();frame.remove();}
})()`;
export const iframeExpected={called:0,realms:[true,true],values:[['a'],['tag']],reflection:'undefined:undefined:undefined'};

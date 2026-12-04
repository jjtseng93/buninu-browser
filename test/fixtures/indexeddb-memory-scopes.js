export const scopeScenario=String.raw`(async()=>{
 const result=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const finished=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 const open=indexedDB.open('memory-scopes-'+crypto.randomUUID());
 open.onupgradeneeded=()=>{const a=open.result.createObjectStore('a'),b=open.result.createObjectStore('b');a.put(0,'key');b.put('stable','key');};
 const db=await result(open);
 try{
  const seen=[false,false],first=db.transaction('a'),second=db.transaction('a');
  const completed=Promise.all([finished(first),finished(second)]);
  const keepReading=(tx,index)=>{const r=tx.objectStore('a').get('key');r.onsuccess=()=>{seen[index]=true;if(!seen[1-index])keepReading(tx,index);};};
  keepReading(first,0);keepReading(second,1);await completed;
  const order=[],writer=db.transaction('a','readwrite'),writerDone=finished(writer).then(()=>order.push('first'));
  writer.objectStore('a').put(1,'key');let release=false;
  const keepWriter=()=>{const r=writer.objectStore('a').get('key');r.onsuccess=()=>{if(!release)keepWriter();};};keepWriter();
  const later=db.transaction('a','readwrite'),laterDone=finished(later).then(()=>order.push('second'));
  later.objectStore('a').put(2,'key');later.commit();
  const reader=db.transaction('b'),readerDone=finished(reader).then(()=>{order.push('reader');release=true;});
  const stable=await result(reader.objectStore('b').get('key'));await Promise.all([writerDone,laterDone,readerDone]);
  const check=db.transaction('a'),checkDone=finished(check),value=await result(check.objectStore('a').get('key'));await checkDone;
  return {seen,order,stable,value};
 }finally{db.close();}
})()`;
export const scopeExpected={seen:[true,true],order:['reader','first','second'],stable:'stable',value:2};

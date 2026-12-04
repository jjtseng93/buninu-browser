import {RendererHost} from '../../lib/renderer/host.js';
const [directory,mode]=process.argv.slice(2);
if(!directory||!['write','read'].includes(mode))throw Error('Expected directory and write/read');
const renderer=new RendererHost({timeout:20000,indexedDBDirectory:directory});
try{
 const source=`
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 (async()=>{
  const open=indexedDB.open('geometry-persistent');open.onupgradeneeded=()=>open.result.createObjectStore('s');
  const db=await request(open),kinds=['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly'];
  if(${mode==='write'}){
   const tx=db.transaction('s','readwrite'),s=tx.objectStore('s');
   for(let i=0;i<kinds.length;i++)s.put(new globalThis[kinds[i]](),kinds[i]);
   s.put(DOMMatrixReadOnly.fromMatrix({e:23,f:24,is2D:false}),'matrix');
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();globalThis.result={written:true};return;
  }
  const tx=db.transaction('s'),s=tx.objectStore('s'),promises=kinds.map(kind=>request(s.get(kind))),matrixPromise=request(s.get('matrix'));
  const values=await Promise.all(promises),matrix=await matrixPromise;db.close();
  let readonly=false;try{DOMMatrix.prototype.translateSelf.call(matrix,1);}catch(e){readonly=Object.getPrototypeOf(e)===TypeError.prototype;}
  globalThis.result={brands:values.map((v,i)=>Object.getPrototypeOf(v)===globalThis[kinds[i]].prototype),matrix:[matrix.e,matrix.f,matrix.is2D],readonly};
 })().catch(e=>globalThis.result={error:e.name+': '+e.message,stack:e.stack});`;
 await renderer.call('loadDocument',{url:'https://idb-persistent-geometry.test/',source:'<!doctype html><script>'+source+'</script>',contentType:'text/html',status:200});
 const deadline=Date.now()+15000;let value;
 while(Date.now()<deadline){value=await renderer.call('evaluate','globalThis.result??null');if(value)break;await Bun.sleep(20);}
 if(!value)throw Error('Geometry persistence timed out');
 console.log(JSON.stringify(value));
}finally{renderer.close();}

import {RendererHost} from '../../lib/renderer/host.js';
const [directory,mode]=process.argv.slice(2);
if(!directory||!['write','read'].includes(mode))throw Error('Expected directory and write/read');
const host=new RendererHost({timeout:20000,indexedDBDirectory:directory,onDialog:async request=>{
 if(mode!=='write'||request.type!=='file')throw Error('Unexpected dialog');
 return {accept:true,files:[{name:'retained.txt',data:'cGVyc2lzdGVudA==',type:'text/plain',lastModified:9}]};
}});
try{
 await host.call('loadDocument',{url:'https://idb-filelist-persistent.test/',source:'<!doctype html><input type=file>'});
 const result=await host.call('evaluate',`(async()=>{
  const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const open=indexedDB.open('lists');open.onupgradeneeded=()=>open.result.createObjectStore('s');const db=await req(open);
  if(${mode==='write'}){
   const input=document.querySelector('input');await new Promise(resolve=>{input.onchange=resolve;input.click();});
   const list=input.files,tx=db.transaction('s','readwrite');tx.objectStore('s').put({list,again:list,file:list[0]},1);
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();return {written:true};
  }
  const out=await req(db.transaction('s').objectStore('s').get(1));db.close();
  return {brand:out.list instanceof FileList,fileBrand:out.file instanceof File,aliases:out.list===out.again&&out.list[0]===out.file,
   file:[out.list.length,out.file.name,out.file.type,out.file.lastModified,await out.file.text()],readonly:!Reflect.deleteProperty(out.list,'0')};
 })()`);console.log(JSON.stringify(result));
}finally{await host.close();}

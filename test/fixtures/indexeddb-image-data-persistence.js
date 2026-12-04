import {RendererHost} from '../../lib/renderer/host.js';
const [directory,mode]=process.argv.slice(2);
if(!directory||!['write','read'].includes(mode))throw Error('Expected directory and write/read');
const host=new RendererHost({timeout:20000,indexedDBDirectory:directory});
try{
 await host.call('loadDocument',{url:'https://idb-image-persistent.test/',source:'<!doctype html>'});
 const result=await host.call('evaluate',`(async()=>{
  const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const open=indexedDB.open('image-persistence');open.onupgradeneeded=()=>open.result.createObjectStore('s');const db=await request(open);
  if(${mode==='write'}){
   const tx=db.transaction('s','readwrite'),image=new ImageData(new Uint8ClampedArray([9,8,7,6]),1,1,{colorSpace:'display-p3'});
   tx.objectStore('s').put({image,again:image,pixels:image.data},1);
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();return {written:true};
  }
  const value=await request(db.transaction('s').objectStore('s').get(1));db.close();
  return {brand:value.image instanceof ImageData,pixels:Array.from(value.image.data),size:[value.image.width,value.image.height,value.image.colorSpace],alias:value.image===value.again,independent:value.image.data.buffer!==value.pixels.buffer};
 })()`);console.log(JSON.stringify(result));
}finally{await host.close();}

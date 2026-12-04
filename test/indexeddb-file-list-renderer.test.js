import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
const readCode=`(async()=>{const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});const db=await req(indexedDB.open('lists'));const out=await req(db.transaction('s').objectStore('s').get(1));db.close();return {brands:[out.list instanceof FileList,out.list[0] instanceof File],aliases:[out.list===out.again,out.list[0]===out.file,out.map.get(out.list)===out.file,out.cause.cause===out.list],files:[out.list.length,out.file.name,out.file.type,out.file.lastModified,await out.file.text()],readonly:!Reflect.deleteProperty(out.list,'0')};})()`;
const expected={brands:[true,true],aliases:[true,true,true,true],files:[1,'picked.txt','text/plain',42,'chosen'],readonly:true};
test('IndexedDB clones selected files into Window and Worker FileLists without reacquiring paths',async()=>{
 let picks=0;const host=new RendererHost({timeout:20000,onDialog:async request=>{if(request.type!=='file')throw Error('Unexpected dialog');picks++;return {accept:true,files:[{name:'picked.txt',data:'Y2hvc2Vu',type:'text/plain',lastModified:42}]};}});
 try{
  await host.call('loadDocument',{url:'https://idb-filelist.test/',source:'<!doctype html><input type=file>'});
  expect(await host.call('evaluate',`new Promise(resolve=>{const input=document.querySelector('input');input.onchange=async()=>{try{const list=input.files,file=list[0],req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}),open=indexedDB.open('lists');open.onupgradeneeded=()=>open.result.createObjectStore('s');const db=await req(open),tx=db.transaction('s','readwrite');tx.objectStore('s').put({list,again:list,file,map:new Map([[list,file]]),cause:new Error('list',{cause:list})},1);input.value='';await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error);});db.close();resolve(true);}catch(e){resolve({error:e.name,message:e.message});}};input.click();})`)).toBeTrue();
  expect(await host.call('evaluate',readCode)).toEqual(expected);
  const worker=`new Promise(resolve=>{const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(readCode+'.then(postMessage,e=>postMessage({error:e.name,message:e.message}))')}])));w.onmessage=e=>{resolve(e.data);w.terminate();};w.onerror=e=>{resolve(e.message);w.terminate();};})`;
  expect(await host.call('evaluate',worker)).toEqual(expected);expect(picks).toBe(1);
 }finally{await host.close();}
},30000);

test('foreign FileList survives global replacements and restores the receiving private brand',async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://idb-filelist.test/',source:'<!doctype html><iframe></iframe>'});
  expect(await host.call('evaluate',`(async()=>{const own=FileList,foreign=document.querySelector('iframe').contentWindow,el=foreign.document.createElement('input');el.type='file';const list=el.files;Object.setPrototypeOf(list,null);Object.defineProperty(list,'length',{get(){throw 'author'}});const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}),open=indexedDB.open('foreign');open.onupgradeneeded=()=>open.result.createObjectStore('s').put(list,1);const db=await req(open);globalThis.FileList=function(){throw 'replaced'};const out=await req(db.transaction('s').objectStore('s').get(1));db.close();return [out instanceof own,out instanceof foreign.FileList,out.length,Array.from(out)];})()`)).toEqual([true,false,0,[]]);
 }finally{await host.close();}
},25000);

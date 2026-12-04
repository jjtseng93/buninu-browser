import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
const common=`
 const names=['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError'];
 const constructors=names.map(name=>globalThis[name]),prototypes=constructors.map(C=>C.prototype);
 const input=constructors.map((C,i)=>new C('message-'+i));
 const inspect=values=>values.map((value,i)=>[Object.getPrototypeOf(value)===prototypes[i],value.name,value.message]);
 const expected=names.map((name,i)=>[true,name,'message-'+i]);
 const read=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
`;
async function page(code,worker=false){
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://clone-error.test/',source:'<!doctype html><body>'});
  if(worker)code=`new Promise(resolve=>{const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify('('+code+').then(postMessage,e=>postMessage({error:e.name,message:e.message}))') }])));w.onmessage=e=>{resolve(e.data);w.terminate();};w.onerror=e=>{resolve({error:e.message});w.terminate();};})`;
  return await host.call('evaluate',code);
 }finally{await host.close();}
}
const want=()=>['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError'].map((name,i)=>[true,name,'message-'+i]);

test('structuredClone exposes standard errors in the Window realm and ignores overwritten constructors',async()=>{
 expect(await page(`(()=>{${common}
  names.forEach(name=>globalThis[name]=function(){throw 'author constructor';});
  const value=structuredClone({input,again:input[5],map:new Map([[input[5],input[6]]]),set:new Set([input[6]])});
  return {values:inspect(value.input),graph:value.again===value.input[5]&&value.map.get(value.input[5])===value.input[6]&&value.set.has(value.input[6])};
 })()`)).toEqual({values:want(),graph:true});
},25000);

const idb=`(async()=>{${common}
 const root={input,again:input[5],map:new Map([[input[5],input[6]]]),set:new Set([input[6]])};root.self=root;
 Object.defineProperty(input[5],'cause',{value:input[6],writable:true,configurable:true});Object.defineProperty(input[6],'cause',{value:input[5],writable:true,configurable:true});
 const open=indexedDB.open('errors-'+crypto.randomUUID());open.onupgradeneeded=()=>open.result.createObjectStore('s').add(root,1);
 const db=await read(open);
 names.forEach(name=>globalThis[name]=function(){throw 'author constructor';});
 const value=await read(db.transaction('s').objectStore('s').get(1));db.close();
 return {values:inspect(value.input),graph:value.self===value&&value.again===value.input[5]&&value.map.get(value.input[5])===value.input[6]&&value.set.has(value.input[6])&&value.input[5].cause===value.input[6]&&value.input[6].cause===value.input[5]};
})()`;
test('IndexedDB restores every standard error prototype and shared cyclic causes in Window',async()=>{
 expect(await page(idb)).toEqual({values:want(),graph:true});
},25000);
test('Worker error deserialization retains its own realm and cyclic IndexedDB graph',async()=>{
 expect(await page(idb,true)).toEqual({values:want(),graph:true});
},25000);

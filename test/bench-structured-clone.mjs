// Run with bun test/bench-structured-clone.mjs. Compare fresh graphs to
// avoid reusing a detached buffer or any state from an earlier trial.
import {RendererHost} from '../lib/renderer/host.js';
function samples(){
  const sab=()=>new SharedArrayBuffer(16);
  const mod=()=>new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
  return {
    plain:()=>({a:1,nested:{v:false}}),nullProto:()=>Object.create(null),cycle:()=>{const a={};a.self=a;return a},
    aliased:()=>{const v={};return [v,v]},sparse:()=>[1,,3],bigint:()=>1n,
    boolBox:()=>new Boolean(false),numberBox:()=>new Number(5),bigBox:()=>Object(4n),stringBox:()=>Object('abc'),
    symbol:()=>Symbol(),symbolBox:()=>Object(Symbol()),fn:()=>()=>{},proxy:()=>new Proxy({},{}),
    date:()=>new Date(123),regexp:()=>/foo/gi,map:()=>new Map([[1,2]]),set:()=>new Set([1,2]),
    promise:()=>Promise.resolve(1),weakMap:()=>new WeakMap(),weakSet:()=>new WeakSet(),
    weakRef:()=>new WeakRef({}),finalizer:()=>new FinalizationRegistry(()=>{}),
    arrayIterator:()=>[1].values(),mapIterator:()=>new Map().keys(),generator:()=>function*(){}(),
    arrayBuffer:()=>new ArrayBuffer(5),resizable:()=>new ArrayBuffer(4,{maxByteLength:8}),
    shared:sab,sharedPair:()=>{const b=sab();return [b,b]},view:()=>new DataView(new ArrayBuffer(8),2,4),
    typed:()=>new Uint16Array([5,9]),sharedView:()=>new Uint32Array(sab(),4,2),
    error:()=>new TypeError('e',{cause:5}),domError:()=>new DOMException('msg','DataError'),
    aggregate:()=>new AggregateError([new Error('x')],'err'),
    url:()=>new URL('https://a.test/'),params:()=>new URLSearchParams('a=1'),
    blob:()=>new Blob(['hello']),file:()=>new File(['data'],'a'),formData:()=>new FormData(),
    request:()=>new Request('https://a.test/'),response:()=>new Response('a'),headers:()=>new Headers({a:1}),
    abort:()=>new AbortController(),signal:()=>new AbortController().signal,
    event:()=>new Event('test'),eventTarget:()=>new EventTarget(),stream:()=>new ReadableStream(),
    textEncoder:()=>new TextEncoder(),textDecoder:()=>new TextDecoder(),
    module:mod,instance:()=>new WebAssembly.Instance(mod()),wasmShared:()=>new WebAssembly.Memory({initial:1,maximum:1,shared:true}),
    wasmLocal:()=>new WebAssembly.Memory({initial:1}),wasmGlobal:()=>new WebAssembly.Global({value:'i32'},5),
    wasmTable:()=>new WebAssembly.Table({element:'anyfunc',initial:1}),
    wasmTag:()=>new WebAssembly.Tag({parameters:[]}),
    wasmPair:()=>{const m=new WebAssembly.Memory({initial:1,maximum:1,shared:true});return [m,m]},
    detached:()=>{const b=new ArrayBuffer(2);structuredClone(b,{transfer:[b]});return b},
    transfer:()=>new Uint8Array([8,9]).buffer,
  };
}
function describe(v){
 const brand=Object.prototype.toString.call(v).slice(8,-1);
 if(v===null||typeof v!=='object')return String(v);
 if(Array.isArray(v))return brand+' '+v.length+' '+Object.keys(v)+' same='+ (v[0]===v[1]);
 if(ArrayBuffer.isView(v))return brand+' '+[v.byteOffset,v.byteLength,v[0],v[1]];
 if(brand==='WebAssembly.Memory')return brand+' '+v.buffer.byteLength;
 if(brand.endsWith('ArrayBuffer'))return brand+' '+[v.byteLength,v.maxByteLength,new Uint8Array(v)[0]];
 if(brand==='Map'||brand==='Set')return brand+' '+JSON.stringify([...v]);
 if(brand==='Object')return v.self===v?'cycle':JSON.stringify(v);
 if(brand==='Error'||brand==='DOMException')return [v.name,v.message,v.cause].join('/');
 if(['Boolean','Number','BigInt','String','RegExp','Date'].includes(brand))return brand+' '+String(v.valueOf());
 return brand+' '+(v.size??'');
}
async function run(copy){
 const out={};
 for(const [name,make] of Object.entries(samples())){
  let v;try{v=make()}catch{out[name]='unavailable';continue}
  try{out[name]=await copy(v,name==='transfer'?[v]:[]);if(name==='transfer')out[name]+=' detached='+v.byteLength}
  catch(e){out[name]='throws '+e.name}
 }
 return out;
}
const source=[samples,describe,run].map(fn=>fn.toString()).join('\n');
const native=await run((v,transfer)=>describe(structuredClone(v,{transfer})));
const host=new RendererHost({timeout:30000});
try{
 await host.call('loadDocument',{url:'https://clone.test/',source:'<!doctype html>',isolation:{isolated:true,embedder:'require-corp'}});
 const [before,after,worker]=await host.call('evaluate',`(async()=>{
 ${source}
 const copy=(v,transfer)=>describe(structuredClone(v,{transfer}));
 const a=await run(copy);
 await navigator.storage.getDirectory();
 const b=await run(copy);
 const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(describe.toString()+';onmessage=e=>postMessage(describe(e.data))')}],{type:'text/javascript'})));
 try{
  const c=await run((v,transfer)=>new Promise((resolve,reject)=>{
   w.onmessage=e=>resolve(e.data);w.onerror=e=>reject(Error(e.message));w.onmessageerror=()=>resolve('messageerror');
   w.postMessage(v,transfer);
  }));
  return [a,b,c];
 }finally{w.terminate()}
 })()`);
 const rows=Object.keys(native).map(name=>({name,native:native[name],before:before[name],after:after[name],worker:worker[name]}));
 console.log(JSON.stringify(rows,null,1));
}finally{host.close()}

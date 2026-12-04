import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(run){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://files.test/',source:'<!doctype html><form><input id=a type=file><input id=b type=file></form><iframe></iframe>'});return await run(source=>host.call('evaluate',source));}finally{await host.close();}}

test('Window FileList exposes its actual interface, iterator and readonly properties',async()=>{
 await page(async run=>{
  expect(await run(`typeof FileList`)).toBe('function');
  expect(await run(`(()=>{const list=document.getElementById('a').files,errors=[];for(const f of [()=>new FileList(),()=>FileList(),()=>list.item(),()=>list.item(1n),()=>FileList.prototype.item.call({})]){try{f();errors.push(false);}catch(e){errors.push(e instanceof TypeError);}}return {brand:list instanceof FileList,tag:Object.prototype.toString.call(list),name:list.constructor.name,array:Array.isArray(list),length:list.length,keys:Object.keys(list),values:[...list],item:list.item(0),method:list.item instanceof Function,ownLength:Object.hasOwn(list,'length'),ownItem:Object.hasOwn(list,'item'),readonly:Reflect.set(list,'length',4),errors};})()`)).toEqual({brand:true,tag:'[object FileList]',name:'FileList',array:false,length:0,keys:[],values:[],item:null,method:true,ownLength:false,ownItem:false,readonly:false,errors:Array(5).fill(true)});
 });
},25000);

test('input.files shares branded lists and accepts nullable assignment without permitting forged lists',async()=>{
 await page(async run=>{
  expect(await run(`(()=>{const a=document.getElementById('a'),b=document.getElementById('b'),list=b.files;a.files=list;const same=a.files===list&&b.files===list;a.files=null;a.files=undefined;const nullable=a.files===list;const bad=[];for(const value of [[],{},Object.create(Object.getPrototypeOf(list)),new Proxy(list,{})]){try{a.files=value;bad.push(false);}catch(e){bad.push(e instanceof TypeError);}}const dt=new DataTransfer(),transfer=dt.files;a.files=transfer;const drag=a.files===transfer&&dt.files===transfer&&transfer instanceof FileList&&new DragEvent('drag',{dataTransfer:dt}).dataTransfer===dt&&Object.hasOwn(DataTransfer.prototype,'files');b.type='text';b.files=transfer;return {same,nullable,bad,drag,text:b.files};})()`)).toEqual({same:true,nullable:true,bad:[true,true,true,true],drag:true,text:null});
 });
},25000);

test('FileList is exposed in Workers and preserves defining Window and foreign selection identities',async()=>{
 await page(async run=>{
  expect(await run(`(async()=>{const f=document.querySelector('iframe').contentWindow,child=f.document.createElement('input');child.type='file';const list=child.files,a=document.getElementById('a');a.files=list;const descriptor=Object.getOwnPropertyDescriptor(f.HTMLInputElement.prototype,'files');let error=false;try{descriptor.set.call(a,[]);}catch(e){error=Object.getPrototypeOf(e)===f.TypeError.prototype;}const before=[a.files===list,list instanceof f.FileList,!(list instanceof FileList),FileList.prototype.item.call(list,0)===null,error];const worker=await new Promise(resolve=>{const w=new Worker(URL.createObjectURL(new Blob(['let ok=false;try{new FileList()}catch(e){ok=e instanceof TypeError}postMessage([typeof FileList,FileList.length,ok]);'])));w.onmessage=e=>{resolve(e.data);w.terminate();};w.onerror=e=>{resolve(e.message);w.terminate();};});return {before,worker};})()`)).toEqual({before:[true,true,true,true,true],worker:['function',0,true]});
 });
},25000);

import {test,expect} from 'bun:test';
import {fileListInterface,fileListFiles} from '../lib/renderer/file-list.js';
import {createNativeFile} from '../lib/renderer/blob.js';
import {inputFileList,inputFiles,chooseInputFiles} from '../lib/renderer/file-input.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
const file=createNativeFile(['bytes'],'picked.txt',{type:'text/plain',lastModified:123});

test('FileList has private cross-interface brands, Web IDL index conversion and captured errors',()=>{
 class AError extends TypeError {} class BError extends TypeError {}
 const a=fileListInterface(),b=fileListInterface();a.initialize({...globalThis,TypeError:AError,Object,Array});b.initialize({...globalThis,TypeError:BError,Object,Array});
 const list=b.create([file]),getter=Object.getOwnPropertyDescriptor(a.FileList.prototype,'length').get,item=a.FileList.prototype.item;
 expect(getter.call(list)).toBe(1);expect(item.call(list,4294967296)).toBe(file);expect(item.call(list,Infinity)).toBe(file);expect(item.call(list,-1)).toBeNull();
 expect(()=>item.call(list)).toThrow(AError);
 for(const value of [1n,Symbol(),{valueOf(){return 1n;}},{[Symbol.toPrimitive]:1}])expect(()=>item.call(list,value)).toThrow(AError);
 const sentinel={};let error;try{item.call(list,{valueOf(){throw sentinel;}});}catch(e){error=e;}expect(error).toBe(sentinel);
 for(const fake of [{},Object.create(b.FileList.prototype),new Proxy(list,{})]){expect(()=>getter.call(fake)).toThrow(AError);expect(fileListFiles(fake)).toBeUndefined();}
 Object.setPrototypeOf(list,null);expect(getter.call(list)).toBe(1);expect(item.call(list,0)).toBe(file);
 expect(()=>new a.FileList()).toThrow(AError);expect(()=>a.FileList()).toThrow(AError);
});

test('FileList indexed properties are readonly while expandos and inherited writes remain ordinary',()=>{
 const api=fileListInterface(),list=api.create([file]);
 expect(Array.isArray(list)).toBeFalse();expect(Object.keys(list)).toEqual(['0']);expect([...list]).toEqual([file]);expect(list.item(0)).toBe(file);
 expect(Object.getOwnPropertyDescriptor(list,'0')).toEqual({value:file,writable:false,enumerable:true,configurable:true});
 for(const key of ['0','1','4294967294']){expect(Reflect.set(list,key,null)).toBeFalse();expect(Reflect.defineProperty(list,key,{value:null})).toBeFalse();}
 expect(Reflect.deleteProperty(list,'0')).toBeFalse();expect(Reflect.deleteProperty(list,'1')).toBeTrue();expect(Reflect.preventExtensions(list)).toBeFalse();
 expect(Reflect.set(list,'length',5)).toBeFalse();
 list.extra=42;list['01']='ordinary';list['4294967295']='ordinary';expect(list.extra).toBe(42);expect(list['01']).toBe('ordinary');
 const child=Object.create(list);expect(Reflect.set(child,'1','child')).toBeTrue();expect(child[1]).toBe('child');expect(list[1]).toBeUndefined();
 Object.defineProperty(list,'length',{value:99});expect(fileListFiles(list)).toEqual([file]);
});

test('selection changes and resets invalidate only the current FileList without exposing private storage',async()=>{
 const {window,document}=parseHTMLDocument('<form><input type=file name=f multiple></form>'),node=document.querySelector('input'),api=fileListInterface();
 try{
  const empty=inputFileList(node,api);expect(inputFileList(node,api)).toBe(empty);let events=0;node.oninput=node.onchange=()=>events++;
  await chooseInputFiles(node,async()=>({accept:true,files:[{name:'a.txt',data:'QQ==',type:'text/plain'},{name:'b.txt',data:'Qg=='}]}),window);
  const selected=inputFileList(node,api);expect(selected).not.toBe(empty);expect([...selected].map(f=>f.name)).toEqual(['a.txt','b.txt']);expect(events).toBe(2);
  Object.defineProperty(selected,'length',{value:999});selected.extra='untrusted';expect(inputFiles(node).length).toBe(2);expect(inputFiles(node)).not.toBe(selected);
  await chooseInputFiles(node,async()=>({accept:false}),window);expect(inputFileList(node,api)).toBe(selected);
  node.value='';expect(inputFileList(node,api).length).toBe(0);expect(inputFileList(node,api)).not.toBe(selected);expect(fileListFiles(selected).length).toBe(2);
  await chooseInputFiles(node,async()=>({accept:true,files:[{name:'a.txt',data:'QQ=='}]}),window);
  const another=inputFileList(node,api);document.querySelector('form').reset();expect(inputFileList(node,api).length).toBe(0);expect(another.item(0).name).toBe('a.txt');
 }finally{window.happyDOM.close();}
});

// Real pointer drags must use the same exposed constructor as synthetic drags.
test('browser-owned drag FileLists retain the page DataTransfer interface and private brand',async()=>{
 const {dataTransferInterface,HTMLDrag,isDataTransfer}=await import('../lib/renderer/html-drag.js');
 const page=parseHTMLDocument('<a href="https://example.test/">link</a>'),fileLists=fileListInterface();
 try{
  const DataTransfer=dataTransferInterface(()=>fileLists),realm={DataTransfer,fileLists};
  const drag=new HTMLDrag(page.window,realm,page.document.querySelector('a'),0,0);
  expect(drag.data instanceof DataTransfer).toBeTrue();expect(isDataTransfer(drag.data)).toBeTrue();expect(drag.data.files instanceof fileLists.FileList).toBeTrue();
  expect(drag.data.files).toBe(drag.data.files);expect(drag.data.getData('text/plain')).toBe('https://example.test/');
  expect(isDataTransfer(Object.create(DataTransfer.prototype))).toBeFalse();expect(isDataTransfer(new Proxy(drag.data,{}))).toBeFalse();
  expect(Object.hasOwn(DataTransfer.prototype,'files')).toBeTrue();expect(Object.hasOwn(DataTransfer.prototype,'getData')).toBeTrue();
 }finally{page.window.happyDOM.close();}
});

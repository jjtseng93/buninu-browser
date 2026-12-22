import {test,expect} from 'bun:test';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';

test('stored values preserve cycles, shared identities, maps, sets, dates, errors and typed arrays',()=>{
 const shared={text:'\ud800'},value={a:shared,b:shared,map:new Map(),set:new Set(),date:new Date(123),error:new Error('message',{cause:shared}),bytes:new Uint16Array([256,3])};
 value.self=value;value.map.set(shared,value);value.set.add(shared);
 const prepared=prepareIDBValue(value);shared.text='mutated';value.bytes[0]=0;
 const out=readIDBValue(prepared.bytes);
 expect(out.self).toBe(out);expect(out.a).toBe(out.b);expect(out.map.get(out.a)).toBe(out);expect(out.set.has(out.a)).toBe(true);
 expect(out.error.cause).toBe(out.a);expect(out.error.message).toBe('message');expect(out.date.getTime()).toBe(123);
 expect([...out.bytes]).toEqual([256,3]);expect(out.a.text).toBe('\ud800');expect(prepared.value.a.text).toBe('\ud800');
});
test('value preparation executes serialized getters once and preserves author exceptions',()=>{
 let reads=0;const input={get id(){reads++;return 7;}};Object.defineProperty(input,'ignored',{get(){throw Error('not serialized');}});
 const prepared=prepareIDBValue(input);expect(reads).toBe(1);expect(prepared.value.id).toBe(7);expect(readIDBValue(prepared.bytes).id).toBe(7);
 const failure={author:true};let caught;try{prepareIDBValue({get x(){throw failure;}})}catch(error){caught=error;}expect(caught).toBe(failure);
 expect(()=>prepareIDBValue(()=>{})).toThrow(expect.objectContaining({name:'DataCloneError'}));
});
test('storage rejects shared memory directly and through cloned container paths',()=>{
 const shared=new SharedArrayBuffer(8);
 for(const value of [shared,new Uint8Array(shared),new DataView(shared),{x:shared},new Map([[shared,1]]),new Set([shared]),new Error('x',{cause:shared})])
  expect(()=>prepareIDBValue(value)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 const date=new Date(1);date.ignored=shared;
 expect(readIDBValue(prepareIDBValue(date).bytes).getTime()).toBe(1);
});
test('serialized Blob and File bytes can be restored by a fresh Bun process',async()=>{
 const file=new File(['hello'],'a.txt',{type:'text/plain',lastModified:123});
 const {bytes}=prepareIDBValue({file,blob:new Blob(['world'],{type:'text/plain'})});
 const code=`import {deserialize} from 'bun:jsc'; const v=deserialize(await Bun.stdin.bytes()).root;console.log(JSON.stringify({file:v.file instanceof File,name:v.file.name,modified:v.file.lastModified,type:v.file.type,text:await v.file.text(),blob:await v.blob.text()}));`;
 const child=Bun.spawn([process.execPath,'-e',code],{stdin:bytes,stdout:'pipe',stderr:'pipe'});
 const [status,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
 expect(status).toBe(0);expect(err).toBe('');expect(JSON.parse(out)).toEqual({file:true,name:'a.txt',modified:123,type:'text/plain',text:'hello',blob:'world'});
});

test('snapshot getter order is depth-first through objects and map keys before values',()=>{
 const order=[],nested={get child(){order.push('child');return 1;}},key={get key(){order.push('key');return 2;}},value={get value(){order.push('value');return 3;}};
 prepareIDBValue({get first(){order.push('first');return nested;},get second(){order.push('second');return new Map([[key,value]]);},get last(){order.push('last');return 4;}});
 expect(order).toEqual(['first','child','second','key','value','last']);
});

test('module values with custom prototypes do not silently become empty stored objects',()=>{
 const module=new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
 Object.setPrototypeOf(module,null);
 Object.defineProperty(module,'expando',{enumerable:true,get(){throw new Error('must not serialize module expandos');}});
 let later=false;
 expect(()=>prepareIDBValue({module,get later(){later=true}})).toThrow(expect.objectContaining({name:'DataCloneError'}));
 expect(later).toBe(false);
});

test('stored DOMException slots survive replaced prototypes without reading expandos',()=>{
 const value=new DOMException('keep message','AbortError');Object.setPrototypeOf(value,null);
 Object.defineProperty(value,'name',{enumerable:true,get(){throw new Error('must use native name');}});
 Object.defineProperty(value,'extra',{enumerable:true,get(){throw new Error('must not serialize exception expandos');}});
 const graph={a:value,b:value,map:new Map([[value,value]])},out=readIDBValue(prepareIDBValue(graph).bytes);
 expect(out.a).toBe(out.b);expect(out.map.get(out.a)).toBe(out.a);
 expect(out.a.name).toBe('AbortError');expect(out.a.message).toBe('keep message');expect(out.a.code).toBe(20);
 expect(Object.keys(out.a)).toEqual([]);
});

test('Web Crypto keys retain their native brand across isolated prototypes and serializer failures use the caller realm',async()=>{
 const generate=extractable=>crypto.subtle.generateKey({name:'AES-GCM',length:128},extractable,['encrypt']);
 const key=await generate(true);
 Object.setPrototypeOf(key,null);
 Object.defineProperty(key,'extra',{enumerable:true,get(){throw Error('Unexpected expando')}});
 const copy=readIDBValue(prepareIDBValue({key,alias:key}).bytes);
 expect(copy.key).toBeInstanceOf(CryptoKey);
 expect(copy.key).toBe(copy.alias);
 expect(copy.key.extractable).toBeTrue();
 expect(copy.key.usages).toEqual(['encrypt']);
 const privateKey=await generate(false);
 const sentinel=new DOMException('From caller','DataCloneError');
 let caught,stored;
 try{stored=prepareIDBValue(privateKey,null,null,null,null,()=>sentinel)}
 catch(error){caught=error}
 // Some Bun versions restrict the persistent serializer to extractable keys.
 // If supported, restored non-extractability is required.
 if(stored){
   const restored=readIDBValue(stored.bytes);
   expect(restored).toBeInstanceOf(CryptoKey);
   expect(restored.extractable).toBeFalse();
 }else expect(caught).toBe(sentinel);
});

test('Wasm memories cannot turn into plain records in storage',()=>{
 for(const shared of [false,true]){
  const memory=new WebAssembly.Memory({initial:1,maximum:1,shared});
  Object.setPrototypeOf(memory,null);
  Object.defineProperty(memory,'buffer',{enumerable:true,get(){throw Error('expando')}});
  expect(()=>prepareIDBValue({memory})).toThrow(expect.objectContaining({name:'DataCloneError'}));
 }
});

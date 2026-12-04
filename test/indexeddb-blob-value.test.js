import {test,expect} from 'bun:test';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {blobInterface,isNativeBlob} from '../lib/renderer/blob.js';
import {formDataInterface} from '../lib/renderer/form-data.js';
import {evaluateIDBKeyPath} from '../lib/indexeddb/key-path.js';

test('IndexedDB snapshots Blob and File native data independently of page prototypes and author properties',async()=>{
 const blobs=blobInterface(),forms=formDataInterface({blobs});
 const blob=new blobs.Blob(['hello'],{type:'text/plain'});
 const file=new forms.File([new Uint8Array([0,255,17])],'檔案.bin',{type:'application/octet-stream',lastModified:42});
 let reads=0;
 for(const [value,names] of [[blob,['size','type']],[file,['name','lastModified']]])
  for(const name of names)Object.defineProperty(value,name,{enumerable:true,get(){reads++;throw Error('native metadata must not read author getters');}});
 Object.setPrototypeOf(blob,null);
 const foreign=new Blob(['foreign']);Object.setPrototypeOf(foreign,null);
 const input={foreign,blob,file,again:blob,map:new Map([[blob,file]]),set:new Set([file]),error:new Error('cause',{cause:{blob,file}})};
 input.self=input;
 const prepared=prepareIDBValue(input),output=readIDBValue(prepared.bytes);
 expect(reads).toBe(0);expect(isNativeBlob(output.blob)).toBe(true);expect(output.file instanceof File).toBe(true);
 expect(output.self).toBe(output);expect(output.again).toBe(output.blob);expect(output.map.get(output.blob)).toBe(output.file);
 expect(output.set.has(output.file)).toBe(true);expect(output.error.cause.blob).toBe(output.blob);expect(output.error.cause.file).toBe(output.file);
 expect(await output.foreign.text()).toBe('foreign');
 expect(await output.blob.text()).toBe('hello');expect([...await output.file.bytes()]).toEqual([0,255,17]);
 expect([output.blob.size,output.blob.type,output.file.name,output.file.lastModified]).toEqual([5,'text/plain','檔案.bin',42]);
 expect(evaluateIDBKeyPath(prepared.value,'file.name')).toBe('檔案.bin');
 expect(evaluateIDBKeyPath(prepared.value,'blob.size')).toBe(5);
});

test('IndexedDB does not mistake a spoofed Blob prototype or tag for native Blob data',()=>{
 const blobs=blobInterface(),spoof=Object.create(blobs.Blob.prototype);
 Object.defineProperty(spoof,'payload',{value:'ordinary',enumerable:true});
 const output=readIDBValue(prepareIDBValue({spoof,tag:{[Symbol.toStringTag]:'Blob',payload:3}}).bytes);
 expect(output.spoof).toEqual({payload:'ordinary'});expect(output.tag).toEqual({payload:3});
 expect(isNativeBlob(output.spoof)).toBe(false);
 const blob=new blobs.Blob(['private']);
 expect(()=>prepareIDBValue(new Proxy(blob,{}))).toThrow(expect.objectContaining({name:'DataCloneError'}));
});

test('receiving cloned Error causes exposes nested Blob and File with page prototypes',()=>{
 const blobs=blobInterface(),forms=formDataInterface({blobs});
 const file=new File(['file'],'cause.txt',{lastModified:91}),blob=new Blob(['body']);
 const input=new Error('outer',{cause:{file,blob}});input.cause.self=input;
 const value=readIDBValue(prepareIDBValue(input).bytes);
 const output=blobs.exposeClonedData(value,forms.exposeFile);
 expect(output).toBe(value);expect(output.cause.self).toBe(output);
 expect(output.cause.file.constructor).toBe(forms.File);expect(output.cause.file instanceof blobs.Blob).toBe(true);
 expect(output.cause.blob.constructor).toBe(blobs.Blob);expect(output.cause.file.name).toBe('cause.txt');
});


test('cached native Blob brands survive prototype changes without consulting author properties or proxy traps',()=>{
 const value=new Blob(['real']),plain={};let traps=0;
 expect(isNativeBlob(value)).toBe(true);Object.setPrototypeOf(value,null);
 Object.defineProperty(value,'size',{get(){throw Error('shadow size');}});
 expect(isNativeBlob(value)).toBe(true);
 expect(isNativeBlob(plain)).toBe(false);Object.setPrototypeOf(plain,Blob.prototype);
 Object.defineProperty(plain,Symbol.toStringTag,{get(){throw Error('spoof tag');}});
 expect(isNativeBlob(plain)).toBe(false);
 const {proxy,revoke}=Proxy.revocable(value,{get(){traps++;throw Error('proxy get');},getPrototypeOf(){traps++;throw Error('proxy prototype');}});
 expect(isNativeBlob(proxy)).toBe(false);revoke();expect(isNativeBlob(proxy)).toBe(false);
 expect(traps).toBe(0);expect(isNativeBlob(null)).toBe(false);expect(isNativeBlob('blob')).toBe(false);
});

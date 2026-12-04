import {test,expect} from 'bun:test';
import {deserialize,serialize} from 'bun:jsc';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {fileListInterface,fileListFiles} from '../lib/renderer/file-list.js';
import {createNativeFile} from '../lib/renderer/blob.js';
const pack=value=>prepareIDBValue(value,null,null,null,fileListFiles);
const read=(bytes,api)=>readIDBValue(bytes,null,null,api.create);

test('FileList storage preserves list and File aliases, cycles, Map, Set and Error causes',async()=>{
 const a=fileListInterface(),b=fileListInterface(),file=createNativeFile(['hello'],'note.txt',{type:'text/plain',lastModified:17}),list=a.create([file,file]);
 const graph={list,again:list,file,map:new Map([[list,file],['list',list]]),set:new Set([list]),cause:new Error('list',{cause:list})};graph.self=graph;
 const packed=pack(graph),wire=deserialize(packed.bytes);expect(wire.format).toBe(4);expect(wire.fileLists.length).toBe(1);expect(packed.value.list).toEqual({});
 const out=read(packed.bytes,b);expect(out.self).toBe(out);expect(out.list).toBeInstanceOf(b.FileList);expect(out.list).not.toBeInstanceOf(a.FileList);
 expect(out.list).toBe(out.again);expect(out.map.get('list')).toBe(out.list);expect(out.map.get(out.list)).toBe(out.file);expect(out.set.has(out.list)).toBeTrue();expect(out.cause.cause).toBe(out.list);
 // File API uses sub-serialization, including the shared memory map.
 expect(out.list.item(0)).toBe(out.file);expect(out.list[1]).toBe(out.file);expect(await out.file.text()).toBe('hello');expect([out.file.name,out.file.type,out.file.lastModified]).toEqual(['note.txt','text/plain',17]);
 expect(Reflect.set(out.list,'0',null)).toBeFalse();expect(Reflect.deleteProperty(out.list,'0')).toBeFalse();expect(Reflect.defineProperty(out.list,'1',{value:null})).toBeFalse();
});

test('FileList serialization ignores author properties and rejects all unbranded Proxies without traps',()=>{
 const api=fileListInterface(),list=api.create();let reads=0;
 for(const key of ['length','item','constructor','toJSON'])Object.defineProperty(list,key,{enumerable:true,get(){reads++;throw Error('author');}});
 list.extra=()=>{};Object.setPrototypeOf(list,null);const out=read(pack(list).bytes,api);expect(out.length).toBe(0);expect(reads).toBe(0);expect(Object.keys(out)).toEqual([]);
 for(const proxy of [new Proxy(list,{get(){reads++;throw 1;}}),new Proxy({}, {get(){reads++;throw 1;},ownKeys(){reads++;throw 1;}})])expect(()=>pack(proxy)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 expect(reads).toBe(0);const revoked=Proxy.revocable({},{});revoked.revoke();expect(()=>pack(revoked.proxy)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 expect(deserialize(pack({ordinary:1}).bytes).format).toBe(1);
 expect(read(pack(Object.create(api.FileList.prototype)).bytes,api)).toEqual({});
});

test('invalid FileList wire records fail before invoking any receiving platform factory',()=>{
 const file=createNativeFile(['x'],'x');
 const valid=()=>{const target={};return {format:4,root:target,errors:[],geometry:[],images:[],fileLists:[{target,files:[file]}]};};
 let calls=0;
 for(const change of [v=>v.fileLists=[],v=>delete v.fileLists[0],v=>v.fileLists[0].files={},v=>v.fileLists[0].files=[new Blob(['x'])],v=>v.fileLists[0].files=[{name:'fake'}],v=>delete v.fileLists[0].files[0],v=>v.fileLists.push(v.fileLists[0]),v=>v.fileLists[0].target.extra=1,v=>v.images.push({target:v.root,width:1,height:1,data:new Uint8ClampedArray(4),colorSpace:'srgb'})]){
  const value=valid();change(value);expect(()=>readIDBValue(serialize(value),()=>calls++,()=>calls++,()=>calls++)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 }
 expect(calls).toBe(0);
});

test('large repeated FileList graphs restore iteratively without losing insertion order or ordinary descriptors',()=>{
 const api=fileListInterface(),list=api.create(),root={list};let node=root;
 for(let i=0;i<200;i++)node=node.next={list,order:new Map([['first',list],[list,'second']]),array:[list]};node.root=root;
 const out=read(pack(root).bytes,api);node=out;
 for(let i=0;i<200;i++){node=node.next;expect(node.list).toBe(out.list);expect([...node.order.keys()]).toEqual(['first',out.list]);expect(node.array[0]).toBe(out.list);}
 expect(node.root).toBe(out);expect(Object.getOwnPropertyDescriptor(out,'list')).toEqual({value:out.list,writable:true,enumerable:true,configurable:true});
});

// All three platform tables can coexist; relinking FileList edges must not
// revisit or erase already hydrated geometry and image private slots.
test('FileList, geometry and ImageData restore together in the same graph',async()=>{
 const {createDOMMatrixInterfaces}=await import('../lib/renderer/dom-matrix.js');
 const {createGeometryInterfaces}=await import('../lib/renderer/dom-geometry.js');
 const {geometryCloneAdapter}=await import('../lib/renderer/geometry-clone.js');
 const {createImageDataInterface,imageDataCloneAdapter}=await import('../lib/renderer/image-data.js');
 const matrices=createDOMMatrixInterfaces(()=>globalThis),geometry=createGeometryInterfaces({global:()=>globalThis,matrices}),g=geometryCloneAdapter(geometry,matrices);
 const imageAPI=createImageDataInterface(),images=imageDataCloneAdapter(imageAPI.ImageData),files=fileListInterface();
 const list=files.create(),point=new geometry.interfaces.DOMPoint(3,4),image=new imageAPI.ImageData(new Uint8ClampedArray([1,2,3,4]),1);
 const value={list,point,image,again:point,array:[list,image],map:new Map([[list,point]])};
 const bytes=prepareIDBValue(value,g.snapshot,null,images.snapshot,fileListFiles).bytes,wire=deserialize(bytes);
 expect([wire.format,wire.geometry.length,wire.images.length,wire.fileLists.length]).toEqual([4,1,1,1]);
 const out=readIDBValue(bytes,g.hydrate,images.hydrate,files.create);
 expect(out.list).toBeInstanceOf(files.FileList);expect(out.point).toBeInstanceOf(geometry.interfaces.DOMPoint);expect(out.image).toBeInstanceOf(imageAPI.ImageData);
 expect([out.point.x,out.point.y]).toEqual([3,4]);expect(Array.from(out.image.data)).toEqual([1,2,3,4]);expect(out.point).toBe(out.again);
 expect(out.array).toEqual([out.list,out.image]);expect(out.map.get(out.list)).toBe(out.point);
});

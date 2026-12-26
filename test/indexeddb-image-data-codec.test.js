import {expect,test} from 'bun:test';
import {serialize,deserialize} from 'bun:jsc';
import {createImageDataInterface,imageDataCloneAdapter} from '../lib/renderer/image-data.js';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createGeometryInterfaces} from '../lib/renderer/dom-geometry.js';
import {geometryCloneAdapter} from '../lib/renderer/geometry-clone.js';
import {evaluateIDBKeyPath,MISSING_KEY_PATH} from '../lib/indexeddb/key-path.js';
const setup=()=>{const api=createImageDataInterface();api.initialize(globalThis);return {...api,adapter:imageDataCloneAdapter(api.ImageData)};};
const pack=(value,a,geometry=null)=>prepareIDBValue(value,geometry?.snapshot,null,a.adapter.snapshot);
const read=(bytes,a,geometry=null)=>readIDBValue(bytes,geometry?.hydrate,a.adapter.hydrate);

test('ImageData storage preserves graph aliases but copies pixel storage independently',()=>{
 const a=setup(),b=setup(),pixels=new Uint8ClampedArray([1,2,3,4,5,6,7,8]);
 const image=new a.ImageData(pixels,2,1,{colorSpace:'display-p3'}),input={image,again:image,pixels,buffer:pixels.buffer};
 input.map=new Map([[image,input]]);input.set=new Set([image]);input.error=new Error('cause',{cause:image});input.self=input;
 const packed=pack(input,a),wire=deserialize(packed.bytes);expect(wire.format).toBe(3);expect(wire.images.length).toBe(1);
 const result=read(packed.bytes,b);expect(result.self).toBe(result);expect(result.image).toBe(result.again);
 expect(result.map.get(result.image)).toBe(result);expect(result.set.has(result.image)).toBe(true);expect(result.error.cause).toBe(result.image);
 expect(result.image).toBeInstanceOf(b.ImageData);expect(Object.getPrototypeOf(result.image)).not.toBe(a.ImageData.prototype);
 expect([result.image.width,result.image.height,result.image.colorSpace]).toEqual([2,1,'display-p3']);
 expect(Array.from(result.image.data)).toEqual(Array.from(pixels));expect(result.image.data).not.toBe(result.pixels);
 expect(result.image.data.buffer).not.toBe(result.buffer);expect(result.pixels.buffer).toBe(result.buffer);
 result.image.data[0]=99;expect(result.pixels[0]).toBe(1);expect(pixels[0]).toBe(1);
 for(const path of ['image.width','image.data','image.colorSpace','image.target'])expect(evaluateIDBKeyPath(packed.value,path)).toBe(MISSING_KEY_PATH);
});

test('ImageData storage snapshots private pixels before later getters and ignores expandos',()=>{
 const a=setup(),b=setup(),image=new a.ImageData(new Uint8ClampedArray([7,8,9,10]),1);let getters=0;
 const pixels=image.data;for(const name of ['data','width','colorSpace','toJSON'])Object.defineProperty(image,name,{enumerable:true,get(){getters++;throw 'expando getter';}});
 image.fn=()=>{};Object.setPrototypeOf(image,null);
 for(const name of ['length','buffer',Symbol.toStringTag])Object.defineProperty(pixels,name,{get(){getters++;throw 'array getter';}});
 const out=read(pack({first:image,get mutate(){pixels[0]=42;return image;},pixels},a).bytes,b);
 expect(getters).toBe(0);expect(out.first).toBe(out.mutate);expect(out.first.data[0]).toBe(7);expect(out.pixels[0]).toBe(42);
 expect(Object.keys(out.first)).toEqual([]);
 const fake=Object.create(a.ImageData.prototype);
 // Avoid the prototype's getter-only descriptor when making an author record.
 Object.defineProperty(fake,'width',{value:17,enumerable:true});
 const cloned=read(pack(fake,a).bytes,b);expect(cloned).toEqual({width:17});expect(cloned).not.toBeInstanceOf(b.ImageData);
 expect(()=>pack(new Proxy(image,{}),a)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 const detached=new a.ImageData(1,1),buffer=detached.data.buffer;structuredClone(buffer,{transfer:[buffer]});
 expect(()=>pack(detached,a)).toThrow(expect.objectContaining({name:'DataCloneError'}));
 const backing=new Uint8ClampedArray([99,99,99,99,1,2,3,4,88,88,88,88]);
 const slice=new a.ImageData(backing.subarray(4,8),1);
 const bounded=read(pack({slice,get detachLater(){structuredClone(backing.buffer,{transfer:[backing.buffer]});return 1;}},a).bytes,b);
 expect(Array.from(bounded.slice.data)).toEqual([1,2,3,4]);expect(bounded.slice.data.buffer.byteLength).toBe(4);
});

test('ImageData receiving adapter keeps captured pixel prototypes and supports geometry in the same graph',()=>{
 const a=setup(),b=createImageDataInterface(),realm={Object,TypeError,RangeError,Uint8ClampedArray};b.initialize(realm);
 const receiver={...b,adapter:imageDataCloneAdapter(b.ImageData)};realm.Uint8ClampedArray=function(){throw 'author';};
 const matrices=createDOMMatrixInterfaces(),geometry=createGeometryInterfaces({matrices}),g=geometryCloneAdapter(geometry,matrices);
 const image=new a.ImageData(1,1),point=new geometry.interfaces.DOMPoint(3,4),out=read(pack({image,point,images:new Set([image])},a,g).bytes,receiver,g);
 expect(out.image).toBeInstanceOf(b.ImageData);expect(out.image.data).toBeInstanceOf(Uint8ClampedArray);expect(out.point.x).toBe(3);expect(out.images.has(out.image)).toBe(true);
 expect(imageDataCloneAdapter(function ImageData(){})).toBeNull();
});

test('plain and geometry-only values keep compact legacy envelopes with ImageData support enabled',()=>{
 const a=setup(),matrices=createDOMMatrixInterfaces(),geometry=createGeometryInterfaces({matrices}),g=geometryCloneAdapter(geometry,matrices);
 for(const value of [null,1,{a:1},[2],new Uint8ClampedArray([3])]){
  const packed=pack(value,a,g),wire=deserialize(packed.bytes);expect(wire.format).toBe(1);expect(Object.hasOwn(wire,'images')).toBe(false);expect(read(packed.bytes,a,g)).toEqual(value);
 }
 const old=pack(new geometry.interfaces.DOMPoint(5,6),a,g),wire=deserialize(old.bytes);
 expect(wire.format).toBe(2);expect(Object.hasOwn(wire,'images')).toBe(false);expect(read(old.bytes,a,g).x).toBe(5);
});

test('invalid ImageData storage records fail before any geometry or image hydration',()=>{
 const valid=()=>{const image={},point={};return {format:3,root:{image,point},errors:[],geometry:[{target:point,kind:'DOMPoint',values:[1,2,3,4]}],images:[{target:image,width:1,height:1,colorSpace:'srgb',data:new Uint8ClampedArray(4)}]};};
 const alterations=[v=>v.format=4,v=>delete v.images,v=>v.images=[],v=>v.images=new Array(1),v=>v.images[0].width=0,v=>v.images[0].height=1.5,v=>v.images[0].width=0xffffffff,
  v=>v.images[0].colorSpace='bad',v=>v.images[0].data=new Uint8Array(4),v=>v.images[0].data=new Uint8ClampedArray(8),v=>v.images[0].target={id:1},
  v=>v.images.push(v.images[0]),v=>v.images[0].target=v.geometry[0].target,v=>v.geometry[0].values=[1,2]];
 for(const alter of alterations){const value=valid();alter(value);let hydrated=0;
  expect(()=>readIDBValue(serialize(value),()=>hydrated++,()=>hydrated++)).toThrow(expect.objectContaining({name:'DataCloneError'}));expect(hydrated).toBe(0);
 }
});

test('Float16 ImageData storage keeps extended colors and independent receiving views',()=>{
 const a=setup(),b=setup(),data=new Float16Array([9,9,9,9,2,-1,0.5,1]);
 const image=new a.ImageData(data.subarray(4),1,1,{colorSpace:'display-p3-linear',pixelFormat:'rgba-float16'});
 const packed=pack({image,again:image},a);
 data.fill(0);
 const copy=read(packed.bytes,b);
 expect(copy.image).toBe(copy.again);
 expect(copy.image).toBeInstanceOf(b.ImageData);
 expect(copy.image.data).toBeInstanceOf(Float16Array);
 expect(copy.image.data.buffer.byteLength).toBe(8);
 expect(copy.image.pixelFormat).toBe('rgba-float16');
 expect(copy.image.colorSpace).toBe('display-p3-linear');
 expect([...copy.image.data]).toEqual([2,-1,0.5,1]);
});

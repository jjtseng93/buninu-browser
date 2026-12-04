import {expect,test} from 'bun:test';
import {createImageDataInterface,imageDataRecord} from '../lib/renderer/image-data.js';
const getter=(api,name)=>Object.getOwnPropertyDescriptor(api.ImageData.prototype,name).get;
const caught=fn=>{try{fn();return null;}catch(e){return e;}};

test('ImageData shares only its private brand across factories and accepts foreign accessors',()=>{
 const a=createImageDataInterface(),b=createImageDataInterface(),image=new a.ImageData(2,3);
 expect(getter(b,'width').call(image)).toBe(2);expect(getter(b,'height').call(image)).toBe(3);
 expect(Object.getPrototypeOf(image)).toBe(a.ImageData.prototype);expect(a.ImageData.prototype).not.toBe(b.ImageData.prototype);
 Object.setPrototypeOf(image,null);expect(getter(b,'data').call(image)).toBe(imageDataRecord(image).data);
 for(const fake of [Object.create(a.ImageData.prototype),new Proxy(image,{}),null,1])expect(()=>getter(b,'width').call(fake)).toThrow(TypeError);
});

test('ImageData validates native typed-array slots without consulting public tag length or buffer',()=>{
 const api=createImageDataInterface(),data=new Uint8ClampedArray(8);let reads=0;
 for(const key of ['length','buffer',Symbol.toStringTag])Object.defineProperty(data,key,{get(){reads++;throw Error('author slot');}});
 const image=new api.ImageData(data,2);expect(image.width).toBe(2);expect(image.height).toBe(1);expect(image.data).toBe(data);expect(reads).toBe(0);
 for(const value of [new Uint8Array(8),new Float32Array(8),new DataView(new ArrayBuffer(8))]){
  Object.defineProperty(value,Symbol.toStringTag,{value:'Uint8ClampedArray'});expect(()=>new api.ImageData(value,2,1,{})).toThrow(TypeError);
 }
 expect(()=>new api.ImageData(new Proxy(new Uint8ClampedArray(4),{}),1)).toThrow(TypeError);
});

test('ImageData rejects shared and resizable buffers and observes later detachment',()=>{
 const api=createImageDataInterface();let reads=0;
 const width={valueOf(){reads++;return 1;}};
 for(const data of [new Uint8ClampedArray(new SharedArrayBuffer(4)),new Uint8ClampedArray(new ArrayBuffer(4,{maxByteLength:8}))])expect(()=>new api.ImageData(data,width)).toThrow(TypeError);
 expect(reads).toBe(0);
 const data=new Uint8ClampedArray(4),buffer=data.buffer;
 expect(caught(()=>new api.ImageData(data,{valueOf(){structuredClone(buffer,{transfer:[buffer]});return 1;}})).name).toBe('InvalidStateError');
});

test('ImageData completes numeric and settings conversions before dimension checks and allocation',()=>{
 const api=createImageDataInterface(),order=[];
 const settings={get colorSpace(){order.push('settings');return {toString(){order.push('string');return 'srgb';}};}};
 expect(caught(()=>new api.ImageData(0,{valueOf(){order.push('height');return 1;}},settings)).name).toBe('IndexSizeError');
 expect(order).toEqual(['height','settings','string']);
 const sentinel={};expect(caught(()=>new api.ImageData(0,1,{get colorSpace(){throw sentinel;}}))).toBe(sentinel);
 expect(()=>new api.ImageData(1n,1)).toThrow(TypeError);expect(()=>new api.ImageData(1,1n)).toThrow(TypeError);
 expect(()=>new api.ImageData(1,1,{colorSpace:Symbol()})).toThrow(TypeError);
 expect(new api.ImageData(1,1,Object.assign(function(){},{colorSpace:'display-p3'})).colorSpace).toBe('display-p3');
});

test('ImageData captures realm constructors and readback retains the supplied array',()=>{
 class PageError extends TypeError{};class PageRange extends RangeError{};let allocations=0;
 class PageArray extends Uint8ClampedArray{constructor(...args){super(...args);allocations++;}}
 const realm={Object,TypeError:PageError,RangeError:PageRange,Uint8ClampedArray:PageArray},api=createImageDataInterface({global:()=>realm});api.initialize(realm);
 realm.TypeError=realm.RangeError=realm.Uint8ClampedArray=function(){throw Error('replaced constructor');};
 expect(()=>api.ImageData(1,1)).toThrow(PageError);expect(()=>new api.ImageData(1n,1)).toThrow(PageError);
 const image=new api.ImageData(2,1);expect(image.data).toBeInstanceOf(PageArray);expect(allocations).toBe(1);
 expect(()=>new api.ImageData(65536,65536)).toThrow(PageRange);expect(allocations).toBe(1);
 const data=new Uint8ClampedArray(4),readback=api.makeImageData({width:1,height:1,data});expect(readback.data).toBe(data);expect(allocations).toBe(1);
 function Target(){}Target.prototype=null;
 expect(Object.getPrototypeOf(Reflect.construct(api.ImageData,[1,1],Target))).toBe(api.ImageData.prototype);
});

// WebIDL chooses the numeric overload for unmatched values at arities 2/3.
test('ImageData resolves numeric fallback before enforcing dimension bounds',()=>{
 const api=createImageDataInterface();let calls=0;
 const width={valueOf(){calls++;return 2;}};
 expect(new api.ImageData(width,1).width).toBe(2);expect(calls).toBe(1);
 expect(new api.ImageData(width,1,{colorSpace:'display-p3'}).colorSpace).toBe('display-p3');expect(calls).toBe(2);
 expect(()=>new api.ImageData(width,1,undefined,{})).toThrow(TypeError);expect(calls).toBe(2);
 for(const value of [{},new Uint8Array(8),null])expect(caught(()=>new api.ImageData(value,1)).name).toBe('IndexSizeError');
 for(const size of [0x80000000,0xffffffff])expect(caught(()=>new api.ImageData(size,1)).name).toBe('IndexSizeError');
 expect(()=>new api.ImageData({},1,2)).toThrow(TypeError);
});

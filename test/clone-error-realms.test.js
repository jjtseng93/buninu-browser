import {expect,test} from 'bun:test';
import {types} from 'node:util';
import {blobInterface} from '../lib/renderer/blob.js';
const names=['Error','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError'];
function setup(){
 const realm={Object,Promise},prototypes=[];
 for(const name of names){const prototype={};realm[name]={prototype};prototypes.push(prototype);}
 const api=blobInterface();api.initialize(realm);return {realm,prototypes,api};
}

test('cloned native error slots receive the captured destination prototype without changing fields',()=>{
 const {prototypes,api}=setup();
 for(const [i,name]of names.entries()){
  const value=structuredClone(new globalThis[name]('message'));
  const descriptors=Object.getOwnPropertyDescriptors(value);
  expect(api.exposeClonedData(value)).toBe(value);
  expect(Object.getPrototypeOf(value)).toBe(prototypes[i]);expect(types.isNativeError(value)).toBe(true);
  expect(Object.getOwnPropertyDescriptors(value)).toEqual(descriptors);
  expect(api.exposeClonedData(value)).toBe(value);expect(Object.getPrototypeOf(value)).toBe(prototypes[i]);
 }
});

test('error exposure keeps graph identity and follows restored nonenumerable cause edges',()=>{
 const {api,prototypes}=setup(),a=structuredClone(new TypeError('outer')),b=structuredClone(new URIError('inner'));
 Object.defineProperty(a,'cause',{value:b,configurable:true,writable:true});Object.defineProperty(b,'cause',{value:a,configurable:true,writable:true});
 const value={a,again:a,map:new Map([[a,b]]),set:new Set([b]),array:[b]};value.self=value;
 expect(api.exposeClonedData(value)).toBe(value);expect(value.self).toBe(value);expect(value.a).toBe(value.again);
 expect(value.map.get(a)).toBe(b);expect(value.set.has(b)).toBe(true);expect(value.array[0]).toBe(b);
 expect(Object.getPrototypeOf(a)).toBe(prototypes[5]);expect(Object.getPrototypeOf(b)).toBe(prototypes[6]);
 expect(a.cause).toBe(b);expect(b.cause).toBe(a);expect(Object.keys(a)).not.toContain('cause');
});

test('error exposure ignores public constructor and name and later changes to destination globals',()=>{
 const {realm,api,prototypes}=setup(),value=structuredClone(new SyntaxError('kept'));let reads=0;
 for(const key of ['name','constructor'])Object.defineProperty(value,key,{get(){reads++;throw Error('must not read');},configurable:true});
 for(const name of names)Object.defineProperty(realm,name,{get(){reads++;throw Error('must use captured realm');}});
 api.exposeClonedData(value);expect(reads).toBe(0);expect(Object.getPrototypeOf(value)).toBe(prototypes[4]);
 const ordinary=structuredClone({name:'TypeError',message:'plain'});api.exposeClonedData(ordinary);expect(Object.getPrototypeOf(ordinary)).toBe(Object.prototype);
 const fallback=blobInterface(),native=structuredClone(new TypeError('native'));fallback.exposeClonedData(native);expect(Object.getPrototypeOf(native)).toBe(TypeError.prototype);
});

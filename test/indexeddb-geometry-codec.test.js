import {test,expect} from 'bun:test';
import {serialize,deserialize} from 'bun:jsc';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createGeometryInterfaces} from '../lib/renderer/dom-geometry.js';
import {geometryCloneAdapter} from '../lib/renderer/geometry-clone.js';
import {evaluateIDBKeyPath,MISSING_KEY_PATH,injectIDBKey} from '../lib/indexeddb/key-path.js';

function setup(){
 const matrices=createDOMMatrixInterfaces(),geometry=createGeometryInterfaces({matrices});
 return {matrices,geometry,adapter:geometryCloneAdapter(geometry,matrices),...matrices.interfaces,...geometry.interfaces};
}
const bytes=value=>serialize(value,{binaryType:'nodebuffer'});

test('ordinary values keep format-1 envelopes with or without a geometry-aware receiving realm',()=>{
 const a=setup(),shared={n:7},value={one:shared,two:shared,map:new Map([[shared,'value']]),error:new Error('cause',{cause:shared})};value.self=value;
 for(const snapshot of [null,a.adapter.snapshot]){
  const prepared=prepareIDBValue(value,snapshot),envelope=deserialize(prepared.bytes);
  expect(envelope.format).toBe(1);expect(Object.hasOwn(envelope,'geometry')).toBe(false);
  let calls=0;const out=readIDBValue(prepared.bytes,()=>calls++);
  expect(calls).toBe(0);expect(out.one).toBe(out.two);expect(out.self).toBe(out);expect(out.map.get(out.one)).toBe('value');expect(out.error.cause).toBe(out.one);
 }
 for(const value of [null,17,'plain',new Uint8Array([1,2]),new Date(5)]){
  const prepared=prepareIDBValue(value,a.adapter.snapshot);expect(deserialize(prepared.bytes).format).toBe(1);expect(readIDBValue(prepared.bytes)).toEqual(value);
 }
 expect(deserialize(prepareIDBValue({point:new a.DOMPoint()},a.adapter.snapshot).bytes).format).toBe(2);
});

test('geometry envelopes restore receiving brands and graph identity without leaking slots into key paths',()=>{
 const a=setup(),b=setup(),point=new a.DOMPoint(2,3,4,5),rect=new a.DOMRectReadOnly(8,9,-10,-11);
 const matrix=a.DOMMatrixReadOnly.fromMatrix({e:12,f:13,is2D:false});
 const input={point,again:point,rect,matrix,map:new Map([[point,rect],[matrix,point]]),set:new Set([point,matrix]),error:new Error('geometry',{cause:point})};
 input.self=input;
 const snapshot=prepareIDBValue(input,a.adapter.snapshot),envelope=deserialize(snapshot.bytes);
 expect(envelope.format).toBe(2);expect(envelope.geometry.length).toBe(3);
 expect(Object.keys(snapshot.value.point)).toEqual([]);
 for(const path of ['point.x','point.kind','point.values','matrix.is2D','rect.width'])expect(evaluateIDBKeyPath(snapshot.value,path)).toBe(MISSING_KEY_PATH);
 const out=readIDBValue(snapshot.bytes,b.adapter.hydrate);
 expect(out.self).toBe(out);expect(out.point).toBe(out.again);expect(out.map.get(out.point)).toBe(out.rect);
 expect(out.map.get(out.matrix)).toBe(out.point);expect(out.set.has(out.point)).toBe(true);expect(out.error.cause).toBe(out.point);
 expect(Object.getPrototypeOf(out.point)).toBe(b.DOMPoint.prototype);expect(out.point.toJSON()).toEqual({x:2,y:3,z:4,w:5});
 expect(Object.getPrototypeOf(out.rect)).toBe(b.DOMRectReadOnly.prototype);expect([out.rect.width,out.rect.height]).toEqual([-10,-11]);
 expect(Object.getPrototypeOf(out.matrix)).toBe(b.DOMMatrixReadOnly.prototype);expect([out.matrix.e,out.matrix.f,out.matrix.is2D]).toEqual([12,13,false]);
 expect(()=>b.DOMMatrix.prototype.translateSelf.call(out.matrix,1)).toThrow(TypeError);
 expect(()=>Object.getOwnPropertyDescriptor(b.DOMRect.prototype,'x').set.call(out.rect,1)).toThrow(TypeError);
 out.point.x=20;expect(point.x).toBe(2);
});

test('geometry clones ignore author expandos, getters, toJSON and visible prototype changes',()=>{
 const a=setup(),b=setup(),p=new a.DOMPoint(1,2),m=new a.DOMMatrix([1,0,0,1,7,8]);let calls=0;
 for(const value of [p,m]){
  Object.defineProperty(value,'x',{enumerable:true,get(){calls++;throw Error('getter');}});
  Object.defineProperty(value,'toJSON',{enumerable:true,get(){calls++;throw Error('toJSON');}});
  value.cannotClone=()=>{};value.shared=new SharedArrayBuffer(1);
  Object.setPrototypeOf(value,DOMException.prototype);
 }
 const out=readIDBValue(prepareIDBValue({p,m},a.adapter.snapshot).bytes,b.adapter.hydrate);
 expect(calls).toBe(0);expect(out.p.x).toBe(1);expect(out.m.e).toBe(7);expect(Object.keys(out.p)).toEqual([]);
 expect(Object.getPrototypeOf(out.m)).toBe(b.DOMMatrix.prototype);
 const forged=Object.create(a.DOMPoint.prototype,{x:{value:17,enumerable:true}});
 const plain=readIDBValue(prepareIDBValue(forged,a.adapter.snapshot).bytes,b.adapter.hydrate);
 expect(Object.getPrototypeOf(plain)).toBe(Object.prototype);expect(plain).toEqual({x:17});
 expect(()=>prepareIDBValue(new Proxy(new a.DOMPoint(),{}),a.adapter.snapshot)).toThrow(expect.objectContaining({name:'DataCloneError'}));
});

test('geometry slot snapshots follow normal depth-first clone ordering and retain unrestricted doubles',()=>{
 const a=setup(),b=setup(),p=new a.DOMPoint(-0,NaN,Infinity,-Infinity),order=[];
 const value={get first(){order.push('first');return p;},get change(){order.push('change');p.x=40;return p;}};
 const out=readIDBValue(prepareIDBValue(value,a.adapter.snapshot).bytes,b.adapter.hydrate);
 expect(order).toEqual(['first','change']);expect(out.first).toBe(out.change);expect(Object.is(out.first.x,-0)).toBe(true);
 expect(Number.isNaN(out.first.y)).toBe(true);expect([out.first.z,out.first.w]).toEqual([Infinity,-Infinity]);
 const matrix=new a.DOMMatrix();matrix.m13=-0;matrix.e=-0;
 const packed=prepareIDBValue(matrix,a.adapter.snapshot),record=deserialize(packed.bytes).geometry[0];
 expect(record.is2D).toBe(true);expect(record.values.length).toBe(6);
 const copy=readIDBValue(packed.bytes,b.adapter.hydrate);
 expect(Object.is(copy.e,-0)).toBe(true);expect(Object.is(copy.m13,0)).toBe(true);
 const historical=new a.DOMMatrix();historical.m13=1;historical.m13=0;
 const three=readIDBValue(prepareIDBValue(historical,a.adapter.snapshot).bytes,b.adapter.hydrate);
 expect(three.is2D).toBe(false);expect(three.isIdentity).toBe(true);
 const sentinel={author:true};let thrown;try{prepareIDBValue({get bad(){throw sentinel;}},a.adapter.snapshot);}catch(error){thrown=error;}
 expect(thrown).toBe(sentinel);
});

test('all geometry kinds round-trip and generated inline keys remain own properties',()=>{
 const a=setup(),b=setup();
 for(const kind of ['DOMPoint','DOMPointReadOnly','DOMRect','DOMRectReadOnly','DOMMatrix','DOMMatrixReadOnly']){
  const source=new a[kind](),snapshot=prepareIDBValue(source,a.adapter.snapshot);
  expect(injectIDBKey(snapshot.value,'id',12)).toBe(true);expect(snapshot.value.id).toBe(12);
  const value=readIDBValue(snapshot.bytes,b.adapter.hydrate);
  expect(injectIDBKey(value,'id',12)).toBe(true);expect(value.id).toBe(12);
  expect(Object.getPrototypeOf(value)).toBe(b[kind].prototype);
  // Platform serialization ignores an IDB-injected expando on a later put.
  const next=prepareIDBValue(value,b.adapter.snapshot);
  expect(evaluateIDBKeyPath(next.value,'id')).toBe(MISSING_KEY_PATH);
 }
});

test('legacy format-1 values remain readable while unknown or malformed geometry envelopes fail closed',()=>{
 const shared={n:1},error=new Error('legacy'),old={format:1,root:{shared,error},errors:[{error,cause:shared}]};
 const legacy=readIDBValue(bytes(old));expect(legacy.error.cause).toBe(legacy.shared);expect(legacy.shared.n).toBe(1);
 const valid=()=>{const target={};return {format:2,root:target,errors:[],geometry:[{target,kind:'DOMPoint',values:[1,2,3,4]}]};};
 const bad=[];
 for(const format of [0,3,'2']){const value=valid();value.format=format;bad.push(value);}
 for(const alter of [
  value=>delete value.geometry,value=>value.geometry=new Array(1),
  value=>value.geometry[0].kind='__proto__',value=>value.geometry[0].values=new Array(4),
  value=>value.geometry[0].values=[1,2,3,'4'],value=>value.geometry[0].target={x:1},
  value=>value.geometry[0].target=[],value=>value.geometry.push(value.geometry[0]),
  value=>value.geometry[0].is2D=true,value=>value.errors=[{error:{},cause:1}],
  value=>{value.geometry[0].kind='DOMMatrix';value.geometry[0].values=[1,0,0,1,0,0];value.geometry[0].is2D='yes';},
 ]){const value=valid();alter(value);bad.push(value);}
 for(const value of bad){let hydrated=0;expect(()=>readIDBValue(bytes(value),()=>hydrated++)).toThrow(expect.objectContaining({name:'DataCloneError'}));expect(hydrated).toBe(0);}
 const mixed=valid();mixed.geometry.push({target:{},kind:'DOMRect',values:[1,2,3]});
 let hydrated=0;expect(()=>readIDBValue(bytes(mixed),()=>hydrated++)).toThrow(expect.objectContaining({name:'DataCloneError'}));expect(hydrated).toBe(0);
});

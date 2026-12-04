import {test,expect} from 'bun:test';
import {createGeometryInterfaces} from '../lib/renderer/dom-geometry.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';

const factory=(global=()=>globalThis,worker=false)=>{
 const matrices=createDOMMatrixInterfaces(global,{worker});
 const geometry=createGeometryInterfaces({global,matrices});
 return {matrices,geometry,...geometry.interfaces,...matrices.interfaces};
};

test('geometry interfaces own private mutable and readonly data, including unusual doubles',()=>{
 const {DOMPoint,DOMPointReadOnly,DOMRect,DOMRectReadOnly}=factory();
 expect(new DOMPoint().toJSON()).toEqual({x:0,y:0,z:0,w:1});
 expect(DOMPoint.fromPoint(null).toJSON()).toEqual({x:0,y:0,z:0,w:1});
 const p=new DOMPoint(-0,NaN,Infinity,null);
 expect(Object.is(p.x,-0)).toBe(true);expect(Number.isNaN(p.y)).toBe(true);expect(p.z).toBe(Infinity);expect(p.w).toBe(0);
 expect(Reflect.ownKeys(p)).toEqual([]);p.x=2;p.w=undefined;expect(p.x).toBe(2);expect(Number.isNaN(p.w)).toBe(true);
 const ro=DOMPointReadOnly.fromPoint({x:3,y:4});expect(ro).toBeInstanceOf(DOMPointReadOnly);expect(ro).not.toBeInstanceOf(DOMPoint);
 expect(Reflect.set(ro,'x',10)).toBe(false);expect(ro.x).toBe(3);
 const rect=new DOMRect(10,20,-30,-40);expect(rect.toJSON()).toEqual({x:10,y:20,width:-30,height:-40,top:-20,right:10,bottom:20,left:-20});
 rect.width=5;expect(rect.left).toBe(10);expect(rect.right).toBe(15);
 for(const Ctor of [DOMRect,DOMRectReadOnly]){
  expect(Ctor.fromRect().toJSON()).toEqual({x:0,y:0,width:0,height:0,top:0,right:0,bottom:0,left:0});
  const bad=new Ctor(1,2,NaN,4);expect(Number.isNaN(bad.left)).toBe(true);expect(Number.isNaN(bad.right)).toBe(true);expect(bad.top).toBe(2);expect(bad.bottom).toBe(6);
 }
});

test('geometry conversion reads dictionaries once in Web IDL order and preserves author throws',()=>{
 const {DOMPoint,DOMRect}=factory(),order=[];
 const input=new Proxy({},{get(_target,key){order.push(key);return 2;}});
 expect(DOMPoint.fromPoint(input).toJSON()).toEqual({x:2,y:2,z:2,w:2});expect(order).toEqual(['w','x','y','z']);order.length=0;
 DOMRect.fromRect(input);expect(order).toEqual(['height','width','x','y']);order.length=0;
 const arg=name=>({valueOf(){order.push(name);return 1;}});
 new DOMPoint(...['x','y','z','w'].map(arg));expect(order).toEqual(['x','y','z','w']);
 const sentinel=new TypeError('author');expect(()=>new DOMPoint({valueOf(){throw sentinel;}})).toThrow(sentinel);
 const p=new DOMPoint(7);expect(()=>{p.x={[Symbol.toPrimitive](){return 2n;}};}).toThrow(TypeError);expect(p.x).toBe(7);
 for(const bad of [1n,Symbol(),{[Symbol.toPrimitive](){return {};}}])expect(()=>new DOMPoint(bad)).toThrow(TypeError);
 for(const bad of [1,'point',true,Symbol()])expect(()=>DOMPoint.fromPoint(bad)).toThrow(TypeError);
 expect(DOMPoint.fromPoint.call(function Wrong(){},{x:5}).constructor).toBe(DOMPoint);
});

test('geometry brands reject prototype, proxy and cross-interface forgeries but accept genuine other realms',()=>{
 const a=factory(),b=factory(),point=new a.DOMPoint(3),ro=new a.DOMPointReadOnly(4),rect=new a.DOMRect(5);
 const px=Object.getOwnPropertyDescriptor(a.DOMPoint.prototype,'x'),rx=Object.getOwnPropertyDescriptor(a.DOMRect.prototype,'x');
 for(const value of [undefined,null,{},Object.create(a.DOMPoint.prototype),new Proxy(point,{}),rect,ro]){
  expect(()=>px.get.call(value)).toThrow(TypeError);expect(()=>px.set.call(value,1)).toThrow(TypeError);
 }
 expect(()=>rx.get.call(point)).toThrow(TypeError);
 const inherited=Object.getOwnPropertyDescriptor(b.DOMPointReadOnly.prototype,'x').get;
 expect(inherited.call(point)).toBe(3);expect(inherited.call(ro)).toBe(4);
 Object.setPrototypeOf(point,null);expect(px.get.call(point)).toBe(3);px.set.call(point,9);expect(inherited.call(point)).toBe(9);
 a.DOMPoint.prototype.parentOnly=1;expect(new b.DOMPoint().parentOnly).toBeUndefined();
});

test('geometry matrix transforms use shared dictionary validation and preserve homogeneous coordinates',()=>{
 const {DOMPoint,DOMPointReadOnly,DOMMatrix}=factory(),matrix=new DOMMatrix([1,0,0,1,10,20]);
 expect(new DOMPointReadOnly(1,2,3,2).matrixTransform(matrix).toJSON()).toEqual({x:21,y:42,z:3,w:2});
 expect(matrix.transformPoint({x:1,y:2,z:3,w:0}).toJSON()).toEqual({x:1,y:2,z:3,w:0});
 expect(matrix.transformPoint()).toBeInstanceOf(DOMPoint);
 const infinity=new DOMPoint(Infinity,2).matrixTransform();expect(infinity.z).toBe(0);expect(infinity.w).toBe(1);
 const three=DOMMatrix.fromMatrix({is2D:false});expect(Number.isNaN(three.transformPoint({x:Infinity}).z)).toBe(true);
 expect(()=>new DOMPoint().matrixTransform({a:1,m11:2})).toThrow(TypeError);
 const p=new DOMPoint(2);expect(p.matrixTransform({get a(){p.x=5;return 3;}}).x).toBe(15);
 expect(matrix.transformPoint({get x(){matrix.e=40;return 2;}}).x).toBe(42);
 expect(matrix.transformPoint({get x(){matrix.setMatrixValue('matrix(1,0,0,1,80,20)');return 2;}}).x).toBe(82);
});

test('host geometry snapshots retain readonly kinds without using author fields or exposing backing data',()=>{
 const a=factory(),b=factory(),original=new a.DOMPointReadOnly(1,2,3,4);
 Object.defineProperty(original,'x',{get(){throw Error('author x');}});
 original.toJSON=()=>{throw Error('author JSON');};original.extra=7;
 const snapshot=a.geometry.snapshot(original);expect(snapshot).toEqual({kind:'DOMPointReadOnly',values:[1,2,3,4]});
 const placeholder={},copy=b.geometry.hydrate(placeholder,snapshot.kind,snapshot.values);
 expect(copy).toBe(placeholder);expect(Object.getPrototypeOf(copy)).toBe(b.DOMPointReadOnly.prototype);expect(copy.toJSON()).toEqual({x:1,y:2,z:3,w:4});
 snapshot.values[0]=999;expect(copy.x).toBe(1);expect(copy.extra).toBeUndefined();expect(Reflect.ownKeys(copy)).toEqual([]);
 expect(a.geometry.snapshot(Object.create(a.DOMPoint.prototype))).toBeNull();
 expect(()=>b.geometry.hydrate({},'__proto__',[1,2,3,4])).toThrow(TypeError);
 expect(()=>b.geometry.hydrate({},'DOMRect',[1,2,3,'4'])).toThrow(TypeError);
});

test('Worker matrix factories reject CSS syntax and keep CSS-only members unexposed',()=>{
 const {DOMMatrix,DOMMatrixReadOnly}=factory(()=>globalThis,true),sentinel=new Error('author string');
 for(const Ctor of [DOMMatrix,DOMMatrixReadOnly]){
  for(const text of ['', 'none','matrix(1,0,0,1,0,0)'])expect(()=>new Ctor(text)).toThrow(TypeError);
  expect(()=>new Ctor({toString(){throw sentinel;}})).toThrow(sentinel);
  expect(String(new Ctor())).toBe('[object '+Ctor.name+']');expect(new Ctor([1,0,0,1,2,3]).e).toBe(2);
  expect('setMatrixValue' in Ctor.prototype).toBe(false);
  expect(new Ctor().transformPoint({x:3}).x).toBe(3);
 }
});

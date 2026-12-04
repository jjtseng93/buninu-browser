import {test,expect} from 'bun:test';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';

test('matrix mutable receivers use private interface brands before conversion',()=>{
 const api=createDOMMatrixInterfaces(),{DOMMatrix:M,DOMMatrixReadOnly:R}=api.interfaces;
 const descriptor=Object.getOwnPropertyDescriptor(M.prototype,'a');
 const readonly=[new R(),R.fromMatrix(),R.fromFloat32Array(new Float32Array([1,0,0,1,0,0])),Reflect.construct(R,[],M)];
 for(const receiver of [...readonly,{},Object.create(M.prototype),new Proxy(new M(),{})]){
  let touched=0;
  const value={valueOf(){touched++;return 2;},toString(){touched++;return 'none';}};
  for(const operation of [()=>descriptor.get.call(receiver),()=>descriptor.set.call(receiver,value),
   ...['translateSelf','scaleSelf','scale3dSelf','rotateSelf','rotateAxisAngleSelf','rotateFromVectorSelf','skewXSelf','skewYSelf'].map(name=>()=>M.prototype[name].call(receiver,value)),
   ()=>M.prototype.setMatrixValue.call(receiver,value),
   ()=>M.prototype.multiplySelf.call(receiver,{get a(){touched++;return 1;}}),
   ()=>M.prototype.preMultiplySelf.call(receiver,{get a(){touched++;return 1;}}),
  ])expect(operation).toThrow(TypeError);
  expect(touched).toBe(0);
 }
 for(const value of readonly)expect(R.prototype.toJSON.call(value).isIdentity).toBe(true);
 const matrix=new M(),getRO=Object.getOwnPropertyDescriptor(R.prototype,'e').get;
 Object.setPrototypeOf(matrix,null);
 M.prototype.translateSelf.call(matrix,4,7);
 expect(getRO.call(matrix)).toBe(4);
 expect(api.snapshot(matrix).kind).toBe('DOMMatrix');
});

test('genuine cross-factory matrices use the invoked method realm without sharing prototypes',()=>{
 const a=createDOMMatrixInterfaces(),b=createDOMMatrixInterfaces();
 const original=new a.interfaces.DOMMatrix([1,0,0,1,4,7]);
 expect(b.isMatrix(original)).toBe(true);
 expect(Object.getOwnPropertyDescriptor(b.interfaces.DOMMatrix.prototype,'e').get.call(original)).toBe(4);
 b.interfaces.DOMMatrix.prototype.translateSelf.call(original,2,3);
 expect(original.e).toBe(6);expect(original.f).toBe(10);
 const copy=b.interfaces.DOMMatrixReadOnly.prototype.translate.call(original,3,4);
 expect(Object.getPrototypeOf(copy)).toBe(b.interfaces.DOMMatrix.prototype);
 expect([copy.e,copy.f]).toEqual([9,14]);expect([original.e,original.f]).toEqual([6,10]);
 a.interfaces.DOMMatrix.prototype.local=1;
 expect(b.interfaces.DOMMatrix.prototype.local).toBeUndefined();
 expect(()=>b.interfaces.DOMMatrix.prototype.translateSelf.call(new a.interfaces.DOMMatrixReadOnly(),1)).toThrow(TypeError);
});

test('matrix mutations use the live record after reentrant author conversion',()=>{
 const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
 const matrix=new M();
 matrix.e={valueOf(){matrix.setMatrixValue('matrix(1,0,0,1,40,20)');return 2;}};
 expect([matrix.e,matrix.f]).toEqual([2,20]);
 const result=matrix.preMultiplySelf({get e(){matrix.setMatrixValue('matrix(1,0,0,1,40,20)');return 2;}});
 expect(result).toBe(matrix);expect([matrix.e,matrix.f]).toEqual([42,20]);
 const sentinel=new Error('author'),before=matrix.toString();
 expect(()=>{matrix.a={valueOf(){throw sentinel;}};}).toThrow(sentinel);
 expect(matrix.toString()).toBe(before);
});

test('matrix snapshots retain readonly type, unrestricted doubles and dimensional history',()=>{
 const a=createDOMMatrixInterfaces(),b=createDOMMatrixInterfaces();
 const m=a.interfaces.DOMMatrixReadOnly.fromMatrix({a:NaN,b:-0,e:Infinity,f:-Infinity,is2D:false});
 let touched=0;Object.defineProperty(m,'a',{get(){touched++;throw Error('public field');}});
 m.toJSON=()=>{touched++;throw Error('public serialization');};
 const snapshot=a.snapshot(m),target={id:17};
 expect(snapshot.kind).toBe('DOMMatrixReadOnly');expect(snapshot.is2D).toBe(false);
 expect(touched).toBe(0);
 expect(b.hydrate(target,snapshot.kind,snapshot.values,snapshot.is2D)).toBe(target);
 expect(target.id).toBe(17);expect(Object.getPrototypeOf(target)).toBe(b.interfaces.DOMMatrixReadOnly.prototype);
 expect(Number.isNaN(target.a)).toBe(true);expect(Object.is(target.b,-0)).toBe(true);
 expect(target.e).toBe(Infinity);expect(target.f).toBe(-Infinity);expect(target.is2D).toBe(false);
 expect(()=>b.interfaces.DOMMatrix.prototype.translateSelf.call(target,1)).toThrow(TypeError);
 const regular=a.interfaces.DOMMatrix.fromMatrix({e:5}),copy=b.hydrate({},'DOMMatrix',a.snapshot(regular).values,true);
 copy.e=8;expect(regular.e).toBe(5);expect(copy.e).toBe(8);
 const identity3D=a.interfaces.DOMMatrix.fromMatrix({is2D:false});
 const identitySnapshot=a.snapshot(identity3D),hydrated=b.hydrate({},identitySnapshot.kind,identitySnapshot.values,identitySnapshot.is2D);
 expect(hydrated.isIdentity).toBe(true);expect(hydrated.is2D).toBe(false);
 const inconsistent=snapshot.values.slice();inconsistent[2]=1;
 for(const [kind,data,is2D]of [['FakeMatrix',snapshot.values,false],['DOMMatrix',new Array(16),false],['DOMMatrix',[1,2],true],['DOMMatrix',inconsistent,true]]){
  const untouched={};expect(()=>b.hydrate(untouched,kind,data,is2D)).toThrow(TypeError);expect(Object.getPrototypeOf(untouched)).toBe(Object.prototype);
 }
});

test('matrix sequence conversion preserves author errors without closing the iterator',()=>{
 // Web IDL does not perform IteratorClose here; the former closed === 1 assertion was incorrect.
 const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
 const sentinel=new Error('author');let closed=0;
 const source={[Symbol.iterator](){return {next(){return {done:false,value:{valueOf(){throw sentinel;}}};},return(){closed++;throw new Error('close');}};}};
 expect(()=>new M(source)).toThrow(sentinel);expect(closed).toBe(0);
 const values=[1,0,0,1,2,3];let nextReads=0;
 const good={[Symbol.iterator](){let i=0;return {get next(){nextReads++;return ()=>i<values.length?{value:values[i++],done:false}:{done:true};}};}};
 expect(new M(good).toString()).toBe('matrix(1, 0, 0, 1, 2, 3)');expect(nextReads).toBe(1);
});

import {test,expect} from 'bun:test';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {RendererHost} from '../lib/renderer/host.js';

test('DOMMatrix wrapper keeps immutable snapshots and per-realm prototypes',()=>{
 const a=createDOMMatrixInterfaces(),b=createDOMMatrixInterfaces(),{DOMMatrix,DOMMatrixReadOnly}=a.interfaces;
 const readOnly=new DOMMatrixReadOnly([1,2,3,4,5,6]),matrix=readOnly.translate(2,3);
 expect(matrix).toBeInstanceOf(DOMMatrix);expect(matrix).toBeInstanceOf(DOMMatrixReadOnly);
 expect(readOnly.toString()).toBe('matrix(1, 2, 3, 4, 5, 6)');expect(matrix.toString()).toBe('matrix(1, 2, 3, 4, 16, 22)');
 expect(Reflect.ownKeys(matrix)).toEqual([]);expect(a.isMatrix(matrix)).toBe(true);expect(b.isMatrix(matrix)).toBe(false);
 DOMMatrix.prototype.local=true;expect(b.interfaces.DOMMatrix.prototype.local).toBeUndefined();
 const copy=DOMMatrix.fromMatrix(readOnly);copy.e=123;expect(readOnly.e).toBe(5);
 expect(()=>Object.getOwnPropertyDescriptor(DOMMatrixReadOnly.prototype,'m11').get.call({})).toThrow(TypeError);
 expect(()=>new DOMMatrix([1,2,3])).toThrow(TypeError);
 expect(()=>new DOMMatrix('matrix(1,2,,4,5,6)')).toThrow(DOMException);
 expect(()=>DOMMatrix.fromMatrix({a:1,m11:2})).toThrow(TypeError);
 expect(()=>DOMMatrix.fromMatrix({is2D:true,m13:1})).toThrow(TypeError);
 expect(DOMMatrix.fromMatrix({m13:1}).is2D).toBe(false);
 expect(()=>DOMMatrix.fromFloat32Array({[Symbol.toStringTag]:'Float32Array',length:6})).toThrow(TypeError);
 const input=new Float64Array([1,2,3,4,5,6]);input[Symbol.iterator]=()=>{throw Error('not used');};
 expect(DOMMatrix.fromFloat64Array(input).toString()).toBe('matrix(1, 2, 3, 4, 5, 6)');
});

test('DOMMatrix captures page intrinsics while preserving author exceptions',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://matrix.test/',source:'<p>geometry realm</p>'});
  expect(await host.call('evaluate',`(()=>{
   const matrix=new DOMMatrix(),saved={TypeError,DOMException,Float32Array,Float64Array},sentinel=new Error('author');
   const result=[matrix.constructor.constructor('return typeof Bun')(),matrix.constructor.constructor('return typeof process')(),Object.getOwnPropertySymbols(matrix).length,Object.getPrototypeOf(matrix.toJSON())===Object.prototype];
   const getter=Object.getOwnPropertyDescriptor(DOMMatrix.prototype,'m11').get;
   try{const Ctor=Reflect.get(getter,'constructor');result.push(Ctor('return typeof Bun')());}catch(e){result.push('blocked');}
   try{DOMMatrix.fromMatrix({get a(){throw sentinel;}});}catch(e){result.push(e===sentinel);}
   try{
    globalThis.TypeError=function(){throw sentinel;};globalThis.DOMException=function(){throw sentinel;};
    globalThis.Float32Array=function(){throw sentinel;};globalThis.Float64Array=function(){throw sentinel;};
    try{new DOMMatrix([1]);}catch(e){result.push(e.constructor===saved.TypeError);}
    try{new DOMMatrix('invalid');}catch(e){result.push(e instanceof saved.DOMException&&e.name==='SyntaxError');}
    result.push(Object.getPrototypeOf(matrix.toFloat32Array())===saved.Float32Array.prototype,Object.getPrototypeOf(matrix.toFloat64Array())===saved.Float64Array.prototype);
   }finally{for(const [key,value]of Object.entries(saved))globalThis[key]=value;}
   return result;
  })()`)).toEqual(['undefined','undefined',0,true,'undefined',true,true,true,true,true]);
 }finally{await host.close();}
},30000);

test('DOMMatrix tracks dimensional history independently from identity coefficients',()=>{
 const {DOMMatrix,DOMMatrixReadOnly}=createDOMMatrixInterfaces().interfaces;
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const matrix=new DOMMatrix(identity);expect(matrix.isIdentity).toBe(true);expect(matrix.is2D).toBe(false);
 const two=new DOMMatrix();two.m13=1;two.m13=0;expect(two.is2D).toBe(false);
 expect(new DOMMatrix().rotateAxisAngle(0,1,0,0).is2D).toBe(false);
 expect(new DOMMatrix().multiply(new DOMMatrixReadOnly(identity)).is2D).toBe(false);
 const scale=new DOMMatrix().translateSelf(10,20).scaleSelf(2,3);expect(scale.toString()).toBe('matrix(2, 0, 0, 3, 10, 20)');
 const bytes=scale.toFloat64Array();bytes[12]=0;expect(scale.e).toBe(10);
 const bad=new DOMMatrix();bad.a=Infinity;expect(()=>bad.toString()).toThrow(DOMException);
});

test('DOMMatrix preserves unrestricted doubles without discarding unaffected coefficients',()=>{
 const {DOMMatrix}=createDOMMatrixInterfaces().interfaces;
 for(const value of [NaN,Infinity,-Infinity]){
  const original=new DOMMatrix([value,0,0,1,0,0]);expect(Object.is(original.a,value)).toBe(true);expect(original.d).toBe(1);
  expect(Object.is(DOMMatrix.fromMatrix({a:value}).a,value)).toBe(true);
  const translation=new DOMMatrix().translate(value);
  expect(Object.is(translation.e,value)).toBe(true);expect(translation.a).toBe(1);expect(translation.d).toBe(1);expect(translation.f).toBe(0);expect(translation.m44).toBe(1);expect(translation.is2D).toBe(true);
  const scale=new DOMMatrix().scale(value,2,1);expect(Object.is(scale.a,value)).toBe(true);expect(scale.d).toBe(2);expect(scale.e).toBe(0);
  const rotation=new DOMMatrix().rotate(value);expect(Array.from(rotation.toFloat64Array()).slice(0,8).every(Number.isNaN)).toBe(true);expect(rotation.m33).toBe(1);expect(rotation.m44).toBe(1);
  const skew=new DOMMatrix().skewX(value);expect(skew.a).toBe(1);expect(skew.e).toBe(0);expect(Number.isNaN(skew.c)).toBe(true);
 }
});

test('DOMMatrix scale defaults reuse the converted x value without converting author objects twice',()=>{
 const {DOMMatrix}=createDOMMatrixInterfaces().interfaces;
 for(const method of ['scale','scaleSelf']){
  for(const args of [[],[undefined]]){
   let calls=0;const x={valueOf(){return ++calls;}};
   const result=new DOMMatrix()[method](x,...args);
   expect(calls).toBe(1);expect(result.a).toBe(1);expect(result.d).toBe(1);
  }
  const order=[],value=name=>({valueOf(){order.push(name);return 2;}});
  const result=new DOMMatrix()[method](...['x','y','z','ox','oy','oz'].map(value));
  expect(order).toEqual(['x','y','z','ox','oy','oz']);expect(result.a).toBe(2);expect(result.d).toBe(2);
  expect(new DOMMatrix()[method](2,null).d).toBe(0);
  const matrix=new DOMMatrix(),sentinel=new Error('author');
  expect(()=>matrix[method](2,{valueOf(){throw sentinel;}})).toThrow(sentinel);
  expect(matrix.isIdentity).toBe(true);
 }
});

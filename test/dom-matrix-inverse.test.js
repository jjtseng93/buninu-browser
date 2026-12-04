import {test,expect} from 'bun:test';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const data=matrix=>Array.from(matrix.toFloat64Array());
function close(actual,expected,epsilon=1e-11){expect(actual.length).toBe(expected.length);for(let i=0;i<expected.length;i++)expect(Math.abs(actual[i]-expected[i])).toBeLessThanOrEqual(epsilon);}
function product(left,right){return Array.from({length:16},(_,i)=>{const column=i>>2,row=i%4;let value=0;for(let k=0;k<4;k++)value+=left[k*4+row]*right[column*4+k];return value;});}

test('inverse returns a new mutable matrix while invertSelf keeps the original identity',()=>{
  const {DOMMatrix:M,DOMMatrixReadOnly:R}=createDOMMatrixInterfaces().interfaces;
  for(const Ctor of [M,R]){
    const original=new Ctor([2,0,0,4,10,20]),first=original.inverse(),second=original.inverse();
    expect(first).not.toBe(original);expect(second).not.toBe(first);expect(Object.getPrototypeOf(first)).toBe(M.prototype);
    close(data(first),[.5,0,0,0,0,.25,0,0,0,0,1,0,-5,-5,0,1]);
    expect([original.a,original.d,original.e,original.f]).toEqual([2,4,10,20]);first.e=7;expect(first.e).toBe(7);
  }
  const matrix=new M([2,0,0,4,10,20]);expect(matrix.invertSelf()).toBe(matrix);expect([matrix.a,matrix.d,matrix.e,matrix.f,matrix.is2D]).toEqual([.5,.25,-5,-5,true]);
});

test('affine inversion includes off-diagonal coefficients and preserves exact 2D structure',()=>{
  const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
  const original=new M([2,1,3,4,5,6]);close(product(data(original),data(original.inverse())),identity);
  for(let i=1;i<200;i++){
    const matrix=new M().rotate(i*2).scale(i/10,(i+1)/10).translate(i,-i);
    for(const inverse of [matrix.inverse(),matrix.invertSelf()]){
      expect(inverse.is2D).toBe(true);
      for(const member of ['m13','m14','m23','m24','m31','m32','m34','m43'])expect(inverse[member]===0).toBe(true);
      expect(inverse.m33).toBe(1);expect(inverse.m44).toBe(1);
    }
  }
});

test('3D inverse supports pivot swaps, nonuniform scale, translation and perspective',()=>{
  const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
  const swapped=[0,1,0,0,1,0,0,0,0,0,2,0,2,3,4,1];
  close(data(new M(swapped).inverse()),[0,1,0,0,1,0,0,0,0,0,.5,0,-3,-2,-2,1]);
  const cases=[swapped,[1,0,0,0,0,1,0,0,0,0,1,-.25,3,4,5,1],
    data(new M().rotateAxisAngle(1,2,3,37).scale(2,-3,4).translate(5,-6,7))];
  for(const values of cases){
    const matrix=new M(values),inverse=matrix.inverse();expect(inverse.is2D).toBe(false);
    close(product(values,data(inverse)),identity);close(product(data(inverse),values),identity);
    expect(matrix.invertSelf()).toBe(matrix);close(data(matrix),data(inverse));
  }
});

test('inverse and reflections retain historical is2D even for affine or identity coefficients',()=>{
  const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
  const constructors=[()=>new M(identity),()=>{const matrix=new M();matrix.m13=2;matrix.m13=0;return matrix;}];
  for(const create of constructors)for(const name of ['inverse','flipX','flipY','invertSelf']){
    const matrix=create(),result=matrix[name]();expect(result.is2D).toBe(false);
    if(name==='inverse'||name==='invertSelf')expect(result.isIdentity).toBe(true);
  }
});

test('singular matrices become all NaN and lose is2D without throwing',()=>{
  const {DOMMatrix:M,DOMMatrixReadOnly:R}=createDOMMatrixInterfaces().interfaces;
  for(const values of [[0,0,0,0,0,0],[1,1,1,1,1,1],new Array(16).fill(0),[1,2,3,4,1,2,3,4,0,0,1,0,0,0,0,1]]){
    const readonly=new R(values),matrix=new M(values),inverse=readonly.inverse();
    expect(data(inverse).every(Number.isNaN)).toBe(true);expect(inverse.is2D).toBe(false);
    expect(matrix.invertSelf()).toBe(matrix);expect(data(matrix).every(Number.isNaN)).toBe(true);expect(matrix.is2D).toBe(false);
    expect(data(readonly)).toEqual(data(new R(values)));
  }
});

test('nonfinite determinants fail instead of turning NaN quotients into zero',()=>{
  const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
  for(const value of [NaN,Infinity,-Infinity]){
    for(const matrix of [new M([value,0,0,1,0,0]),M.fromMatrix({m13:value})]){
      const result=matrix.inverse();expect(data(result).every(Number.isNaN)).toBe(true);expect(result.is2D).toBe(false);
    }
    // An affine translation does not affect its determinant or 2D structure.
    const result=new M([1,0,0,1,value,0]).inverse();
    expect(result.a).toBe(1);expect(result.d).toBe(1);expect(result.m33).toBe(1);expect(result.m44).toBe(1);expect(result.is2D).toBe(true);
    expect(Object.is(result.e,-value)).toBe(true);expect(Number.isNaN(result.f)).toBe(true);
  }
});

test('flipX and flipY negate only their private column and return fresh mutable objects',()=>{
  const {DOMMatrix:M,DOMMatrixReadOnly:R}=createDOMMatrixInterfaces().interfaces;
  const values=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16];
  for(const Ctor of [M,R])for(const [name,column] of [['flipX',0],['flipY',4]]){
    const original=new Ctor(values),result=original[name](),expected=values.slice();
    for(let i=column;i<column+4;i++)expected[i]=-expected[i];
    expect(data(result)).toEqual(expected);expect(data(original)).toEqual(values);expect(result).not.toBe(original);
    expect(Object.getPrototypeOf(result)).toBe(M.prototype);result.m44=2;expect(original.m44).toBe(16);
  }
  const original=new M();expect(Object.is(original.flipX().b,-0)).toBe(true);expect(Object.is(original.flipY().c,-0)).toBe(true);
  expect(original.flipX().is2D).toBe(true);expect(original.flipY().is2D).toBe(true);
  expect('flipXSelf' in M.prototype).toBe(false);expect('flipYSelf' in M.prototype).toBe(false);
});

test('flips do not contaminate unrelated nonfinite columns or invoke public coefficient getters',()=>{
  const {DOMMatrix:M}=createDOMMatrixInterfaces().interfaces;
  const original=M.fromMatrix({a:NaN,b:-0,m13:Infinity,m14:-Infinity,c:7,e:Infinity,f:NaN,is2D:false}),before=data(original);
  Object.defineProperties(original,{m11:{get(){throw Error('public getter');}},is2D:{get(){throw Error('public getter');}}});
  for(const [name,column]of [['flipX',0],['flipY',4]]){
    const result=data(M.prototype[name].call(original));
    for(let i=0;i<16;i++)expect(Object.is(result[i],i>=column&&i<column+4?-before[i]:before[i])).toBe(true);
  }
});

test('inverse and flip methods validate private brands and return the invoked factory realm',()=>{
  const a=createDOMMatrixInterfaces(),b=createDOMMatrixInterfaces(),{DOMMatrix:M,DOMMatrixReadOnly:R}=a.interfaces;
  const foreign=new M([2,0,0,4,10,20]);
  for(const method of ['inverse','flipX','flipY']){
    const fn=b.interfaces.DOMMatrixReadOnly.prototype[method],result=fn.call(foreign);
    expect(Object.getPrototypeOf(result)).toBe(b.interfaces.DOMMatrix.prototype);
    expect(fn.length).toBe(0);expect(()=>new fn()).toThrow(TypeError);
    for(const fake of [{},Object.create(M.prototype),new Proxy(foreign,{})])expect(()=>fn.call(fake)).toThrow(TypeError);
  }
  expect(b.interfaces.DOMMatrix.prototype.invertSelf.call(foreign)).toBe(foreign);expect(foreign.e).toBe(-5);
  expect(()=>M.prototype.invertSelf.call(new R())).toThrow(TypeError);
  expect(()=>M.prototype.invertSelf.call(Reflect.construct(R,[],M))).toThrow(TypeError);
  const sentinel={valueOf(){throw Error('unused argument');},get [Symbol.iterator](){throw Error('unused argument');}};
  expect(new M().inverse(sentinel).isIdentity).toBe(true);expect(new M().invertSelf(sentinel).isIdentity).toBe(true);
});

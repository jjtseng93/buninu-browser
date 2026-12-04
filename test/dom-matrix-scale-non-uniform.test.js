import {expect,test} from 'bun:test';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';

test('scaleNonUniform defaults each axis independently and returns a new mutable matrix',()=>{
  const {DOMMatrix:M,DOMMatrixReadOnly:R}=createDOMMatrixInterfaces().interfaces;
  for(const Ctor of [M,R]){
    const original=new Ctor([2,3,4,5,6,7]);
    for(const [args,wanted]of [[[],[2,3,4,5,6,7]],[[6],[12,18,4,5,6,7]],[[5,7],[10,15,28,35,6,7]],[[undefined,3],[2,3,12,15,6,7]],[[null,null],[0,0,0,0,6,7]]]){
      const result=original.scaleNonUniform(...args);
      expect(result).not.toBe(original);
      expect(Object.getPrototypeOf(result)).toBe(M.prototype);
      expect([result.a,result.b,result.c,result.d,result.e,result.f]).toEqual(wanted);
      expect(result.is2D).toBe(true);
      expect([original.a,original.b,original.c,original.d,original.e,original.f]).toEqual([2,3,4,5,6,7]);
    }
    const historical=new M();historical.m13=1;historical.m13=0;
    expect(historical.scaleNonUniform().is2D).toBe(false);
  }
  expect(R.prototype.scaleNonUniform.length).toBe(0);
  expect(()=>new R.prototype.scaleNonUniform()).toThrow(TypeError);
  expect('scaleNonUniformSelf' in M.prototype).toBe(false);
});

test('scaleNonUniform converts arguments before reading live private state and uses the invoked realm',()=>{
  const local=Object.create(globalThis);
  local.TypeError=class LocalTypeError extends TypeError {};
  const a=createDOMMatrixInterfaces(),b=createDOMMatrixInterfaces(()=>local);
  const M=a.interfaces.DOMMatrix,R=b.interfaces.DOMMatrixReadOnly;
  const original=new M(),order=[];
  const result=R.prototype.scaleNonUniform.call(original,
    {valueOf(){order.push('x');original.setMatrixValue('matrix(2, 3, 4, 5, 6, 7)');return 3;}},
    {valueOf(){order.push('y');return 4;}});
  expect(order).toEqual(['x','y']);
  expect([result.a,result.b,result.c,result.d,result.e,result.f]).toEqual([6,9,16,20,6,7]);
  expect(Object.getPrototypeOf(result)).toBe(b.interfaces.DOMMatrix.prototype);
  Object.defineProperty(original,'scale',{get(){throw Error('public scale must not be used');}});
  expect(R.prototype.scaleNonUniform.call(original).a).toBe(2);
  for(const receiver of [{},Object.create(M.prototype),new Proxy(original,{})]){
    expect(()=>R.prototype.scaleNonUniform.call(receiver,{valueOf(){throw Error('must check receiver first');}})).toThrow(local.TypeError);
  }
  for(const value of [Symbol(),1n,{valueOf:()=>1n}])expect(()=>R.prototype.scaleNonUniform.call(original,value)).toThrow(local.TypeError);
  for(const value of [Symbol(),1n])expect(()=>original.scaleNonUniform(value)).toThrow(TypeError);
  const marker={};let caught;
  try{original.scaleNonUniform({valueOf(){throw marker;}});}catch(error){caught=error;}
  expect(caught).toBe(marker);
  const nonfinite=new M().scaleNonUniform(Infinity,2);
  expect(nonfinite.a).toBe(Infinity);expect(nonfinite.d).toBe(2);expect(nonfinite.is2D).toBe(true);
});

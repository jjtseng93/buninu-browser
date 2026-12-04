import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://matrix-inverse.test/',source:'<!doctype html><body>Matrix inverse</body>'});return await host.call('evaluate',code);}finally{await host.close();}}
const probe=`()=>{
  const {DOMMatrix:M,DOMMatrixReadOnly:R}=globalThis,ActualTypeError=TypeError,failures=[];
  const check=(name,value)=>{if(!value)failures.push(name)};
  for(const method of ['inverse','flipX','flipY']){
    const fn=R.prototype[method],original=new R([2,0,0,4,10,20]),result=fn.call(original);
    check(method+' result',Object.getPrototypeOf(result)===M.prototype&&result!==original);
    check(method+' realm',Object.getPrototypeOf(fn)===Function.prototype);
    check(method+' host isolation',fn.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined');
    let caught;try{fn.call({})}catch(error){caught=error}check(method+' error',Object.getPrototypeOf(caught)===ActualTypeError.prototype);
  }
  const original=new M([2,0,0,4,10,20]),inverse=original.inverse();
  check('inverse values',inverse.a===.5&&inverse.d===.25&&inverse.e===-5&&inverse.f===-5);
  check('unchanged source',original.e===10&&original.f===20);
  check('mutable identity',original.invertSelf()===original&&original.e===-5);
  check('singular',Array.from(new M([1,1,1,1,0,0]).inverse().toFloat64Array()).every(Number.isNaN));
  check('no invented flip mutators',!('flipXSelf' in M.prototype)&&!('flipYSelf' in M.prototype));
  globalThis.TypeError=function(){throw Error('author constructor')};
  try{let caught;try{M.prototype.invertSelf.call(new R())}catch(error){caught=error}check('captured mutable error',Object.getPrototypeOf(caught)===ActualTypeError.prototype)}finally{globalThis.TypeError=ActualTypeError}
  return failures;
}`;

test('Window inverse and reflection APIs use private state and captured realm intrinsics',async()=>{
  expect(await page('('+probe+')()')).toEqual([]);
},30000);

test('Worker inverse and reflection APIs have the same math and realm protection',async()=>{
  const source='postMessage(('+probe+')());';
  expect(await page(`new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'})),worker=new Worker(url);
    worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};
    worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(new Error(e.message))};
  })`)).toEqual([]);
},30000);

test('borrowed iframe inverse and flip methods create outputs and errors in the invoked realm',async()=>{
  expect(await page(`new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');frame.onload=()=>{try{
      const other=frame.contentWindow,matrix=new DOMMatrix([2,0,0,4,10,20]),results=[];
      for(const name of ['inverse','flipX','flipY']){
        const result=other.DOMMatrixReadOnly.prototype[name].call(matrix);
        results.push(Object.getPrototypeOf(result)===other.DOMMatrix.prototype);
      }
      results.push(other.DOMMatrix.prototype.invertSelf.call(matrix)===matrix,matrix.e===-5);
      let caught;try{other.DOMMatrix.prototype.invertSelf.call(new DOMMatrixReadOnly())}catch(error){caught=error}
      results.push(Object.getPrototypeOf(caught)===other.TypeError.prototype);frame.remove();resolve(results);
    }catch(error){frame.remove();reject(error)}};
    frame.srcdoc='<!doctype html><body>Other realm';document.body.append(frame);
  })`)).toEqual([true,true,true,true,true,true]);
},30000);

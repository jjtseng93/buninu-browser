import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {RendererHost} from '../lib/renderer/host.js';
const setup=()=>{const api=createTypedOM({});return {...api.interfaces,CSS:api.factories};};

test('CSSNumericArray exposes WebIDL readonly indices and a branded prototype length getter',()=>{
 const {CSSNumericArray,CSSMathSum,CSS}=setup(),a=CSS.px(1),b=CSS.px(2),list=new CSSMathSum(a,b).values;
 const length=Object.getOwnPropertyDescriptor(CSSNumericArray.prototype,'length');
 expect(CSSNumericArray.length).toBe(0);expect(()=>new CSSNumericArray()).toThrow(TypeError);
 expect(length).toMatchObject({enumerable:true,configurable:true,set:undefined});expect(length.get.call(list)).toBe(2);
 expect(Object.hasOwn(list,'length')).toBe(false);expect(Object.keys(list)).toEqual(['0','1']);
 expect(Object.getOwnPropertyDescriptor(list,'0')).toEqual({value:a,writable:false,enumerable:true,configurable:true});
 for(const key of ['0','1','2','4294967294']){
  expect(Reflect.set(list,key,b)).toBe(false);expect(Reflect.defineProperty(list,key,{value:b})).toBe(false);
 }
 expect(Reflect.deleteProperty(list,'0')).toBe(false);expect(Reflect.deleteProperty(list,'2')).toBe(true);
 expect(Reflect.preventExtensions(list)).toBe(false);expect(Object.isExtensible(list)).toBe(true);
 for(const key of ['name','01','-1','4294967295',Symbol('expando')]){
  expect(Reflect.set(list,key,'ok')).toBe(true);expect(list[key]).toBe('ok');expect(Reflect.deleteProperty(list,key)).toBe(true);
 }
 expect(list[0]).toBe(a);expect(list[1]).toBe(b);a.value=7;expect(list[0].value).toBe(7);
});

test('math operations never consult author replacements on the public numeric array',()=>{
 const {CSS,CSSMathSum:Sum,CSSMathProduct:Product,CSSMathMin:Min,CSSMathMax:Max,CSSMathNegate:Negate,CSSMathInvert:Invert,CSSMathClamp:Clamp}=setup();
 const a=CSS.px(1),b=CSS.px(2),sum=new Sum(a,b),product=new Product(2,3),min=new Min(a,b),max=new Max(a,b);
 let touches=0;const poison=()=>{touches++;throw new Error('public array override');};
 for(const value of [sum,product,min,max]){
  Object.defineProperty(value.values,Symbol.iterator,{get:poison});Object.defineProperty(value.values,'length',{get:poison});
 }
 expect(String(sum)).toBe('calc(1px + 2px)');expect(sum.to('px').value).toBe(3);expect(sum.add(CSS.px(3)).value).toBe(6);
 expect(sum.equals(new Sum(a,b))).toBe(true);expect(String(min)).toBe('min(1px, 2px)');expect(min.to('px').value).toBe(1);
 expect(String(max)).toBe('max(1px, 2px)');expect(max.to('px').value).toBe(2);
 expect(product.to('number').value).toBe(6);expect(product.mul(4).value).toBe(24);
 expect(new Negate(sum).to('px').value).toBe(-3);expect(new Invert(product).to('number').value).toBe(1/6);
 expect(new Clamp(a,sum,CSS.px(9)).to('px').value).toBe(3);expect(touches).toBe(0);
 a.value=4;expect(sum.to('px').value).toBe(6);expect(sum.values[0]).toBe(a);expect(touches).toBe(0);
 expect(()=>new Sum(...sum.values)).toThrow('public array override');expect(touches).toBe(1);
});

test('numeric array views retain identity without participating in arithmetic or generic iteration',()=>{
 const {CSSMathSum:Sum,CSSNumericArray}=setup(),sum=new Sum(1,2),view=sum.values;
 expect(sum.values).toBe(view);expect([...view].map(v=>v.value)).toEqual([1,2]);
 expect(view.values).toBe(Array.prototype.values);expect(view[Symbol.iterator]).toBe(view.values);
 expect([...view.values.call({0:'x',length:1})]).toEqual(['x']);
 Object.defineProperty(view,'length',{value:1,configurable:true});expect([...view].map(v=>v.value)).toEqual([1]);
 expect(sum.to('number').value).toBe(3);expect(sum.equals(new Sum(1,2))).toBe(true);
 expect(Object.getOwnPropertyDescriptor(CSSNumericArray.prototype,'length').get.call(view)).toBe(2);
});

test('borrowed numeric array getters use genuine foreign brands and source views stay in their original Window',async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://numeric-array.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow;
   const sum=new other.CSSMathSum(1,2);
   const borrowed=Object.getOwnPropertyDescriptor(CSSMathSum.prototype,'values').get;
   const view=borrowed.call(sum),length=Object.getOwnPropertyDescriptor(CSSNumericArray.prototype,'length').get;
   const result=[view===sum.values,Object.getPrototypeOf(view)===other.CSSNumericArray.prototype,length.call(view)];
   let touches=0;const proxy=new Proxy(view,{get(){touches++;throw Error('trap');}}),revoked=Proxy.revocable(view,{});revoked.revoke();
   const failures=[];for(const bad of [{},Object.create(CSSNumericArray.prototype),proxy,revoked.proxy]){
    try{length.call(bad);failures.push('accepted');}catch(e){if(Object.getPrototypeOf(e)!==TypeError.prototype)failures.push('realm');}
   }
   Object.setPrototypeOf(view,null);result.push(length.call(view),touches,failures);
   return result;
  })()`)).toEqual([true,true,2,2,0,[]]);
 }finally{await host.close();}
},20000);

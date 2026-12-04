import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {RendererHost} from '../lib/renderer/host.js';

test('math serialization reads private numeric leaves without invoking author stringifiers',()=>{
 const {interfaces:{CSSUnitValue:Unit,CSSMathSum:Sum,CSSMathProduct:Product,CSSMathMin:Min,CSSMathMax:Max,CSSMathClamp:Clamp},factories:CSS}=createTypedOM({});
 const x=CSS.px(2),y=CSS.px(3),sum=new Sum(x,y);let touches=0;
 const poison=()=>{touches++;throw new Error('author stringifier');};
 Object.defineProperty(x,'toString',{get:poison});y.toString=poison;
 expect(String(sum)).toBe('calc(2px + 3px)');expect(String(new Product(sum,2))).toBe('calc((2px + 3px) * 2)');
 expect(String(new Min(x,y))).toBe('min(2px, 3px)');expect(String(new Max(x,y))).toBe('max(2px, 3px)');
 expect(String(new Clamp(x,y,CSS.px(5)))).toBe('clamp(2px, 3px, 5px)');
 Unit.prototype.toString.call=poison;Unit.prototype.toString.apply=poison;Unit.prototype.toString=poison;x.value=7;expect(String(sum)).toBe('calc(7px + 3px)');expect(touches).toBe(0);
 expect(()=>String(x)).toThrow('author stringifier');expect(touches).toBe(1);
});

test('math serialization preserves unit formatting and genuine values from another Window',async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://typed-leaf.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const frame=document.createElement('iframe');document.body.append(frame);const other=frame.contentWindow;
   const value=other.CSS.px(7);let touches=0;Object.defineProperty(value,'toString',{get(){touches++;throw Error('author')}});
   const sum=new CSSMathSum(value,CSS.px(1)),before=String(sum);value.value=9;
   const negative=new CSSMathNegate(other.CSS.number(2)),inverse=new CSSMathInvert(other.CSS.number(4));
   const units=[CSS.number(-0),CSS.percent(3),CSS.Hz(5),CSS.kHz(6)];
   return {before,after:String(sum),negative:String(negative),inverse:String(inverse),touches,
    direct:units.map(v=>String(v)),nested:units.map(v=>String(new CSSMathSum(v)))};
  })()`)).toEqual({before:'calc(7px + 1px)',after:'calc(9px + 1px)',negative:'calc(-2)',inverse:'calc(1 / 4)',touches:0,
   direct:['0','3%','5Hz','6kHz'],
   nested:['calc(0)','calc(3%)','calc(5Hz)','calc(6kHz)']});
 }finally{await host.close();}
},20000);

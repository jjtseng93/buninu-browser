import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('registered CSSOM strings round at reads while Typed OM and geometry preserve precise values',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://numeric-cssom.test/',source:`<!doctype html><style id=rules>
   @property --length {syntax:'<length>';inherits:true;initial-value:0px}
   @property --any {syntax:'*';inherits:true}
   #parent{--length:35.959999084472656px;--any:35.959999084472656px}
   #target{--alias:var(--length);width:calc(var(--alias) * 1000);height:1px}
   </style><div id=parent><div id=target></div></div>`});
  const result=await host.call('evaluate',`(()=>{
   const parent=document.getElementById('parent'),target=document.getElementById('target');
   const css=getComputedStyle(target),typed=target.computedStyleMap(),read=()=>[
    css.getPropertyValue('--length'),css.getPropertyValue('--any'),css.getPropertyValue('--alias'),typed.get('--length').value,target.getBoundingClientRect().width
   ];
   const first=read();parent.style.setProperty('--length','123456.5px');const next=read();
   target.remove();const detached=css.getPropertyValue('--length');parent.append(target);const attached=read();
   const rules=document.getElementById('rules'),original=rules.textContent;
   rules.textContent=original.replace("syntax:'<length>'","syntax:'*'");const universal=css.getPropertyValue('--length');
   rules.textContent=original;const registered=css.getPropertyValue('--length');
   return {first,next,detached,attached,universal,registered};
  })()`);
  expect(result.first.slice(0,4)).toEqual(['35.96px','35.959999084472656px','35.959999084472656px',35.959999084472656]);
  expect(result.first[4]).toBeCloseTo(35.959999084472656*1000,5);
  expect(result.next.slice(0,4)).toEqual(['123456px','35.959999084472656px','123456.5px',123456.5]);
  expect(result.detached).toBe('');expect(result.attached).toEqual(result.next);
  expect(result.universal).toBe('123456.5px');expect(result.registered).toBe('123456px');
 }finally{await host.close();}
},30000);

test('page CSSOM preserves tiny and huge values while serializing their six significant digits',async()=>{
 // This fixes serialization only. The engine currently retains double-range
 // registered values; Chromium clamps large computed values to float32 max.
 // Keep that independent computation policy unchanged, including Typed OM.
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://numeric-cssom.test/',source:'<!doctype html><div id=box></div>'});
  expect(await host.call('evaluate',`(()=>{
   CSS.registerProperty({name:'--number',syntax:'<number>',inherits:false,initialValue:'0'});
   const box=document.getElementById('box'),css=getComputedStyle(box),typed=box.computedStyleMap();
   return [Number.MIN_VALUE,Number.MAX_VALUE,-1.234567890123456e-20,1000000,123456.5,123457.5,1.203125,1.234375].map(value=>{
    box.style.setProperty('--number',String(value));
    return [css.getPropertyValue('--number'),typed.get('--number').value===value,box.style.getPropertyValue('--number')===String(value)];
   });
  })()`)).toEqual(['4.94066e-324','1.79769e+308','-1.23457e-20','1e+06','123456','123458','1.20312','1.23438'].map(text=>[text,true,true]));
 }finally{await host.close();}
},30000);

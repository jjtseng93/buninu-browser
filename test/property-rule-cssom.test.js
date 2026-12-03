import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('CSSPropertyRule exposes validated read-only descriptors and drives CSSOM invalidation',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://property.test/',source:'<style id=sheet></style><div id=box style="width:var(--size, 7px)"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const sheet=document.getElementById('sheet').sheet,box=document.getElementById('box');
   sheet.insertRule('@property --size {initial-value:12px;inherits:false;syntax:"<length>"}');
   const rule=sheet.cssRules[0];
   const metadata=[rule instanceof CSSPropertyRule,rule instanceof CSSRule,rule.name,rule.syntax,rule.inherits,rule.initialValue,rule.type,rule.parentStyleSheet===sheet,rule.parentRule===null,rule.style===undefined];
   const serialized=rule.cssText;
   rule.name='--other';rule.initialValue='50px';
   const before=getComputedStyle(box).width;
   const errors=[];
   try{sheet.insertRule('@property --bad {syntax:"<length>";inherits:false;initial-value:red}')}catch(e){errors.push(e.name)}
   try{new CSSPropertyRule()}catch(e){errors.push(e.name)}
   const count=sheet.cssRules.length;
   sheet.deleteRule(0);const removed=getComputedStyle(box).width;
   sheet.insertRule('@property --size {syntax:"<length>";inherits:false;initial-value:24px}');
   return {metadata,serialized,before,errors,count,removed,after:getComputedStyle(box).width,oldName:rule.name};
  })()`)).toEqual({metadata:[true,true,'--size','<length>',false,'12px',0,true,true,true],
   serialized:'@property --size { syntax: "<length>"; inherits: false; initial-value: 12px; }',
   before:'12px',errors:['SyntaxError','TypeError'],count:1,removed:'7px',after:'24px',oldName:'--size'});
 }finally{await host.close();}
},30000);

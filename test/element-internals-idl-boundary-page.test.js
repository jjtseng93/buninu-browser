import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(source){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://internals-idl.test/',source:'<!doctype html><body><iframe></iframe>'});return await host.call('evaluate',source);}finally{await host.close();}}

test('omitted validity flags clear actual FACE and form selectors including borrowed foreign methods',async()=>{
 const result=await page(`(()=>{
  class Control extends HTMLElement{static formAssociated=true;constructor(){super();this.i=this.attachInternals();}}
  customElements.define('idl-control',Control);const form=document.createElement('form'),c=new Control();form.append(c);document.body.append(form);
  const other=document.querySelector('iframe').contentWindow,set=other.ElementInternals.prototype.setValidity,i=c.i,validity=i.validity;
  i.setValidity({customError:true},'invalid');const before=[validity.valid,c.matches(':invalid'),form.matches(':invalid')];
  const value=set.call(i),after=[validity===i.validity,validity.valid,c.matches(':valid'),form.matches(':valid'),i.validationMessage,value===undefined];
  let error;try{set.call({});}catch(e){error=e;}
  return {before,after,error:Object.getPrototypeOf(error)===other.TypeError.prototype};
 })()`);
 expect(result).toEqual({before:[false,true,true],after:[true,true,true,true,'',true],error:true});
},30000);

test('public interface accessors retain their own realm and standards-based iterator aliases',async()=>{
 const result=await page(`(()=>{
  const other=document.querySelector('iframe').contentWindow,checks=[];
  for(const win of [window,other]){
   const p=win.ElementInternals.prototype,s=win.CustomStateSet.prototype;
   for(const key of ['shadowRoot','states','form','validity','ariaLabel','ariaLabelledByElements']){
    const d=Object.getOwnPropertyDescriptor(p,key);checks.push(d.get.name==='get '+key,Object.getPrototypeOf(d.get)===win.Function.prototype);
    if(d.set)checks.push(d.set.name==='set '+key);
   }
   checks.push(p.setValidity.length===0,p.setFormValue.length===1,s.keys===s.values,s[Symbol.iterator]===s.values,Object.getOwnPropertyDescriptor(s,Symbol.iterator).enumerable===false,Object.getOwnPropertyDescriptor(s,'size').get.name==='get size');
  }
  return {all:checks.every(Boolean),count:checks.length};
 })()`);
 expect(result).toEqual({all:true,count:40});
},30000);

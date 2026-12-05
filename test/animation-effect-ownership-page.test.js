import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{await host.call('loadDocument',{url:'https://effect-owner.test/',source:'<!doctype html><body><div id="one"></div><div id="two"></div></body>'});return await host.call('evaluate',`(()=>{${body}})()`)}finally{await host.close()}}
test('page effect assignment transfers ownership and leaves the previous animation uncanceled',async()=>{
 expect(await page(`const a=document.getElementById('one').animate({opacity:[0,1]},1000),b=document.getElementById('two').animate({opacity:[1,0]},1000),effect=a.effect;
 b.effect=effect;const result=[a.effect===null,a.playState,b.effect===effect,b.currentTime];a.cancel();b.cancel();return result;`)).toEqual([true,'finished',true,0]);
});
test('page effect setters preserve defining realm errors and expose no host constructor',async()=>{
 expect(await page(`const a=document.body.animate({},1000),effect=a.effect,d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(a),'effect'),E=TypeError;let error;
 globalThis.TypeError=function Fake(){};try{a.effect={}}catch(e){error=e}globalThis.TypeError=E;
 const result=[Object.getPrototypeOf(error)===E.prototype,a.effect===effect,typeof d.set==='function',d.set.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined'];a.cancel();return result;`)).toEqual([true,true,true,true]);
});
test('page animations can replace their effect with a null-target effect and clear it',async()=>{
 expect(await page(`const a=document.body.animate({},1000),effect=new KeyframeEffect(null,{opacity:[0,1]},{duration:1000,fill:'both'});a.pause();a.effect=effect;a.currentTime=500;const progress=effect.getComputedTiming().progress;
 a.effect=null;const result=[progress,a.effect===null,effect.getComputedTiming().localTime===null];a.cancel();return result;`)).toEqual([.5,true,true]);
});

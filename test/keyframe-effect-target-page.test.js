import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{await host.call('loadDocument',{url:'https://effect-target.test/',source:'<!doctype html><body><div id="one" style="opacity:.2"></div><div id="two" style="opacity:.3"></div></body>'});return await host.call('evaluate',`(()=>{${body}})()`)}finally{await host.close()}}
test('retargeting preserves playback and restores old styles, including detachment and reattachment',async()=>{
 expect(await page(`const one=document.getElementById('one'),two=document.getElementById('two'),a=one.animate({opacity:[0,1]},{duration:1000,fill:'both'});a.pause();a.currentTime=500;const e=a.effect;
 const read=()=>[Number(getComputedStyle(one).opacity),Number(getComputedStyle(two).opacity),a.currentTime];const results=[e.target===one,read()];e.target=two;results.push(e.target===two,read());e.target=null;results.push(read());e.target=one;results.push(read());a.cancel();return results;`)).toEqual([true,[.5,.3,500],true,[.2,.5,500],[.2,.3,500],[.5,.3,500]]);
});
test('target accessor errors and functions belong to the page realm',async()=>{
 expect(await page(`const e=new KeyframeEffect(document.body,{},100),d=Object.getOwnPropertyDescriptor(KeyframeEffect.prototype,'target'),E=TypeError;let caught=false;try{e.target={}}catch(err){caught=Object.getPrototypeOf(err)===E.prototype}
 return [caught,e.target===document.body,d.get.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined',d.set.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined'];`)).toEqual([true,true,true,true]);
});

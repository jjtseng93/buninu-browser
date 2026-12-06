import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{
 await host.call('loadDocument',{url:'https://animation-constructor.test/',source:'<!doctype html><body><div id="box"></div></body>'});
 return await host.call('evaluate',`(async()=>{if(typeof Animation!=='function')return {missing:true};${body}})()`);
}finally{await host.close()}}
test('public Animation starts idle and Element.animate retains autoplay',async()=>{
 expect(await page(`const effect=new KeyframeEffect(document.body,{opacity:[0,1]},1000),a=new Animation(effect);const result=[a instanceof Animation,a instanceof EventTarget,a.effect===effect,a.timeline===document.timeline,a.currentTime,a.startTime,a.playState,a.pending,await a.ready===a];const b=document.body.animate({},1000);result.push(b instanceof Animation,b.timeline===document.timeline,b.playState,b.pending);a.cancel();b.cancel();return result;`)).toEqual([true,true,true,true,null,null,'idle',false,true,true,true,'running',true]);
});
test('null timelines keep play and pause pending without advancing on document frames',async()=>{
 expect(await page(`const rows=[];for(const operation of ['play','pause']){const a=new Animation(new KeyframeEffect(null,{},1000),null);a[operation]();let ready=false;a.ready.then(()=>ready=true,()=>{});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));rows.push([a.timeline,a.currentTime,a.startTime,a.playState,a.pending,ready]);a.cancel()}return rows;`)).toEqual([[null,0,null,'running',true,false],[null,0,null,'paused',true,false]]);
});
test('finish on a null timeline preserves pending play and pause as in Chromium',async()=>{
 expect(await page(`const rows=[];for(const op of ['idle','play','pause','start']){const a=new Animation(new KeyframeEffect(null,{opacity:[0,1]},{duration:100,fill:'both'}),null);if(op==='play'||op==='pause')a[op]();if(op==='start')a.startTime=50;let ready=false,finished=false;a.ready.then(()=>ready=true,()=>{});a.finished.then(()=>finished=true,()=>{});a.finish();await Promise.resolve();rows.push([a.currentTime,a.startTime,a.playState,a.pending,ready,finished]);a.cancel()}return rows;`)).toEqual([[100,null,'paused',false,true,false],[100,null,'finished',true,false,true],[100,null,'paused',true,false,false],[100,null,'paused',false,true,false]]);
});
test('zero-duration effects on a null timeline finish without resolving pending ready',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},0),null);a.play();const initial=[a.currentTime,a.playState,a.pending];let ready=false,finished=false;a.ready.then(()=>ready=true,()=>{});a.finished.then(()=>finished=true,()=>{});await new Promise(r=>setTimeout(r,0));const result=[initial,ready,finished,a.pending];a.cancel();return result;`)).toEqual([[0,'finished',true],false,true,true]);
});
test('custom document timeline origin shifts exposed startTime, not elapsed playback',async()=>{
 expect(await page(`const t=new DocumentTimeline({originTime:1000}),a=new Animation(new KeyframeEffect(null,{},100000),t),b=new Animation(new KeyframeEffect(null,{},100000));a.play();b.play();await Promise.all([a.ready,b.ready]);const result=[a.timeline===t,Math.abs(a.startTime+1000-b.startTime)<.001,a.currentTime===b.currentTime];a.pause();a.currentTime=500;result.push(a.currentTime);a.cancel();b.cancel();return result;`)).toEqual([true,true,true,500]);
});
test('constructor validation is atomic and errors retain the defining realm',async()=>{
 expect(await page(`const effect=new KeyframeEffect(null,{},1000),a=new Animation(effect),E=TypeError,checks=[];for(const args of [[{},document.timeline],[effect,{}]]){let err;try{new Animation(...args)}catch(e){err=e}checks.push(Object.getPrototypeOf(err)===E.prototype,a.effect===effect)}let err;try{Animation()}catch(e){err=e}checks.push(Object.getPrototypeOf(err)===E.prototype);class Child extends Animation{}const b=new Child();let protectedConstructor=false;try{protectedConstructor=Animation.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined'}catch(e){protectedConstructor=e instanceof E&&e.message.includes('not a valid constructor')}checks.push(b instanceof Child,b.timeline===document.timeline,b.effect===null,protectedConstructor);a.cancel();b.cancel();return checks;`)).toEqual([true,true,true,true,true,true,true,true,true]);
});
test('constructor transfers effects without canceling the previous owner',async()=>{
 expect(await page(`const effect=new KeyframeEffect(null,{},1000),a=new Animation(effect);a.play();const b=new Animation(effect);const result=[a.effect,a.playState,a.pending,b.effect===effect,b.playState,b.currentTime];a.cancel();b.cancel();return result;`)).toEqual([null,'finished',true,true,'idle',null]);
});
test('inactive document timelines do not borrow the active document clock',async()=>{
 expect(await page(`const timeline=document.implementation.createHTMLDocument('inactive').timeline,a=new Animation(new KeyframeEffect(null,{},1000),timeline);a.play();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const result=[a.timeline===timeline,a.currentTime,a.startTime,a.pending,a.playState];a.cancel();return result;`)).toEqual([true,0,null,true,'running']);
});
test('public animation timeline getters reject forged brands and keep host functions inaccessible',async()=>{
 expect(await page(`const a=new Animation(),d=Object.getOwnPropertyDescriptor(Animation.prototype,'timeline');let brand=false;try{d.get.call({})}catch(e){brand=e instanceof TypeError}const checks=[brand];for(const fn of [d.get,a.play,a.cancel,Object.getOwnPropertyDescriptor(Animation.prototype,'currentTime').get]){try{checks.push(fn.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined')}catch(e){checks.push(e instanceof TypeError&&e.message.includes('not a valid constructor'))}}a.cancel();return checks;`)).toEqual([true,true,true,true,true]);
});

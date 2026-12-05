import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{await host.call('loadDocument',{url:'https://reverse-animation.test/',source:'<!doctype html><body></body>'});return await host.call('evaluate',`(async()=>{${body}})()`)}finally{await host.close()}}
test('reverse rewinds an idle animation and applies the pending rate on ready',async()=>{
 // startTime subtraction can round the 1000 ms endpoint by ~1e-13 ms.
 expect(await page(`const a=new Animation(new KeyframeEffect(document.body,{opacity:[0,1]},1000));a.reverse();const before=[a.currentTime,a.playbackRate,a.pending,a.playState];await a.ready;const after=[a.playbackRate,a.pending,a.currentTime<=1000+1e-9&&a.currentTime>900];a.cancel();return [before,after];`)).toEqual([[1000,1,true,'running'],[-1,false,true]]);
});
test('reverse uses the effective pending rate and does not call authored play methods',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},1000));a.pause();a.currentTime=400;await a.ready;let calls=0;a.play=()=>{calls++};a.updatePlaybackRate(2);a.reverse();a.reverse();await a.ready;const r=[a.playbackRate,a.currentTime>=400&&a.currentTime<500,calls];a.cancel();return r;`)).toEqual([2,true,0]);
});
test('reverse rejects inactive timelines and restores pending rate when rewind fails',async()=>{
 expect(await page(`const errors=[];for(const timeline of [null,document.implementation.createHTMLDocument().timeline]){const a=new Animation(new KeyframeEffect(null,{},1000),timeline);try{a.reverse()}catch(e){errors.push([e.name,a.playbackRate,a.currentTime,a.pending])}a.cancel()}
 const a=new Animation(new KeyframeEffect(null,{}, {duration:Infinity}));try{a.reverse()}catch(e){errors.push([e.name,a.playbackRate,a.currentTime,a.pending])}a.play();await a.ready;const rate=a.playbackRate;a.cancel();return {errors,rate};`)).toEqual({errors:Array(3).fill(['InvalidStateError',1,null,false]),rate:1});
});
test('reverse at zero rate preserves a finite zero hold and normalizes negative zero',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},1000));a.playbackRate=0;a.reverse();await a.ready;const r=[a.currentTime,a.playbackRate,Object.is(a.playbackRate,-0),a.pending];a.cancel();let bad=false;try{Animation.prototype.reverse.call({})}catch(e){bad=e instanceof TypeError}return [...r,bad];`)).toEqual([0,0,false,false,true]);
});

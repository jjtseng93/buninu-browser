import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const h=new RendererHost({timeout:15000});try{await h.call('loadDocument',{url:'https://timeline-setter.test/',source:'<!doctype html><body></body>'});return await h.call('evaluate',`(async()=>{${body}})()`)}finally{await h.close()}}
test('timeline reassignment retains a paused hold and validates atomically',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},1000),null);a.currentTime=400;a.timeline=document.timeline;const first=[a.timeline===document.timeline,a.currentTime,a.playState];let bad=false;try{a.timeline={}}catch(e){bad=e instanceof TypeError}const unchanged=a.timeline===document.timeline;a.timeline=undefined;const last=[a.timeline,a.currentTime,a.playState];a.cancel();return {first,bad,unchanged,last};`)).toEqual({first:[true,400,'paused'],bad:true,unchanged:true,last:[null,400,'paused']});
});
test('timeline replacement retains exposed start time and clears finished holds',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},1000));a.startTime=document.timeline.currentTime-2000;const start=a.startTime;const first=a.playState;a.timeline=null;const cleared=[a.playState,a.currentTime,Math.abs(a.startTime-start)<1e-9];a.timeline=document.timeline;const restored=a.playState;const t=new DocumentTimeline({originTime:5000});a.timeline=t;const shifted=[a.timeline===t,Math.abs(a.startTime-start)<1e-9,a.playState,a.currentTime<0];a.cancel();return {first,cleared,restored,shifted};`)).toEqual({first:'finished',cleared:['running',null,true],restored:'finished',shifted:[true,true,'running',true]});
});
test('pending play resumes on an active timeline without replacing ready',async()=>{
 expect(await page(`const a=new Animation(new KeyframeEffect(null,{},1000),null);a.play();const ready=a.ready;a.timeline=document.timeline;const before=[a.pending,a.ready===ready];await ready;const after=[a.pending,a.playState,a.currentTime>=0];a.cancel();return [before,after];`)).toEqual([[true,true],[false,'running',true]]);
});
test('timeline setters preserve receiver brands and ignore authored timeline getters',async()=>{
 expect(await page(`const set=Object.getOwnPropertyDescriptor(Animation.prototype,'timeline').set;let brand=false;try{set.call({},null)}catch(e){brand=e instanceof TypeError}const a=new Animation();const t=new DocumentTimeline();Object.defineProperty(t,'currentTime',{get(){throw Error('authored clock')}});a.timeline=t;a.play();const ready=a.ready;a.timeline=t;const stable=a.ready===ready;await ready;const ok=a.currentTime>=0;a.cancel();let isolated=false;try{isolated=set.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined'}catch(e){isolated=e instanceof TypeError&&e.message.includes('not a valid constructor')}return [brand,stable,ok,isolated];`)).toEqual([true,true,true,true]);
});

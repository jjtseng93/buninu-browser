import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{
 await host.call('loadDocument',{url:'https://timeline.test/',source:'<!doctype html><body></body>'});
 return await host.call('evaluate',`(async()=>{if(typeof DocumentTimeline!=='function'||!document.timeline)return {missing:true};${body}})()`);
}finally{await host.close();}}
test('document timeline has stable identity and origin offsets on the animation clock',async()=>{
 expect(await page(`
 const d=document.timeline,t=d.currentTime,positive=new DocumentTimeline({originTime:1000}),negative=new DocumentTimeline({originTime:-1000});
 const initial=[d===document.timeline,d instanceof DocumentTimeline,d instanceof AnimationTimeline,d.duration===null,Math.abs(positive.currentTime-(t-1000))<1e-8,Math.abs(negative.currentTime-(t+1000))<1e-8];
 const task=d.currentTime;await Promise.resolve();const stable=task===d.currentTime;
 const frame=await new Promise(resolve=>requestAnimationFrame(time=>resolve({difference:document.timeline.currentTime-time,now:document.timeline.currentTime})));
 return {initial,stable,advance:frame.now>=t,aligned:frame.difference===0};
 `)).toEqual({initial:[true,true,true,true,true,true],stable:true,advance:true,aligned:true});
});
test('detached documents have stable inactive timelines and borrowed getters use receiver document',async()=>{
 expect(await page(`
 const d=document.implementation.createHTMLDocument('test'),x=new Document();
 const get=Object.getOwnPropertyDescriptor(Document.prototype,'timeline').get;
 const inactive=[d.timeline===d.timeline,d.timeline!==document.timeline,d.timeline.currentTime===null,x.timeline.currentTime===null,get.call(d)===d.timeline];
 let error;try{get.call({});}catch(e){error=e;}
 return {inactive,brand:error instanceof TypeError,protected:get.constructor('return typeof Bun+":"+typeof process')()==='undefined:undefined'};
 `)).toEqual({inactive:[true,true,true,true,true],brand:true,protected:true});
});
test('timeline conversion captures defining-realm exceptions and preserves author exceptions',async()=>{
 expect(await page(`
 const E=TypeError,ctor=DocumentTimeline;let sentinel={};const checks=[];
 for(const value of [NaN,Infinity,1n,Symbol()]){let error;try{new ctor({originTime:value});}catch(e){error=e;}checks.push(Object.getPrototypeOf(error)===E.prototype);}
 let thrown;try{new ctor({get originTime(){throw sentinel;}});}catch(e){thrown=e;}checks.push(thrown===sentinel);
 globalThis.TypeError=function Fake(){};let error;try{new ctor({originTime:Infinity});}catch(e){error=e;}checks.push(Object.getPrototypeOf(error)===E.prototype);globalThis.TypeError=E;
 checks.push(ctor.constructor('return typeof Bun+":"+typeof process+":"+typeof require')()==='undefined:undefined:undefined');
 return checks;
 `)).toEqual([true,true,true,true,true,true,true]);
});
test('a timeline retains its creating iframe clock and becomes inactive on removal',async()=>{
 expect(await page(`
 const frame=document.createElement('iframe');document.body.append(frame);const w=frame.contentWindow,d=w.document;
 const timeline=new w.DocumentTimeline({originTime:5}),own=d.timeline;
 const get=Object.getOwnPropertyDescriptor(AnimationTimeline.prototype,'currentTime').get;
 const before=[timeline instanceof w.DocumentTimeline,Math.abs(get.call(timeline)-(own.currentTime-5))<1e-8,own!==document.timeline];
 frame.remove();await new Promise(resolve=>setTimeout(resolve,0));
 return {before,after:[timeline.currentTime,own.currentTime]};
 `)).toEqual({before:[true,true,true],after:[null,null]});
});

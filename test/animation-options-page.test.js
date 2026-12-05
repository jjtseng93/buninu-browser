import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const h=new RendererHost();try{await h.call('loadDocument',{url:'https://animation-options.test/',source:'<!doctype html><body></body>'});return await h.call('evaluate',`(async()=>{${body}})()`)}finally{await h.close()}}
test('animate accepts a converted id and null timeline without starting playback',async()=>{
 expect(await page(`const a=document.body.animate({}, {duration:1000,id:42,timeline:null});const r=[a.id,a.timeline,a.playState,a.currentTime,a.pending,await a.ready===a];a.cancel();return r;`)).toEqual(['42',null,'idle',null,false,true]);
});
test('animate reads animation options before keyframes and snapshots their values',async()=>{
 expect(await page(`const calls=[],t=new DocumentTimeline({originTime:500}),options={duration:1000,get id(){calls.push('id');return {[Symbol.toPrimitive](h){calls.push(h);return 'snap'}}},get timeline(){calls.push('timeline');return t}};const frames={get opacity(){calls.push('frames');Object.defineProperty(options,'id',{value:'late'});return [0,1]}};const a=document.body.animate(frames,options);await a.ready;const r=[a.id,a.timeline===t,a.playState,calls];a.cancel();return r;`)).toEqual(['snap',true,'running',['id','string','timeline','frames']]);
});
test('invalid animation options fail before reading keyframes or starting animation',async()=>{
 expect(await page(`let reads=0;const frames={get opacity(){reads++;return [0,1]}};const failures=[];for(const options of [{id:Symbol()},{timeline:{}}]){try{document.body.animate(frames,options)}catch(e){failures.push(e instanceof TypeError)}}return [reads,failures,document.body.getAnimations().length];`)).toEqual([0,[true,true],0]);
});
test('animate initializes id privately without invoking an authored prototype setter',async()=>{
 expect(await page(`const d=Object.getOwnPropertyDescriptor(Animation.prototype,'id');let called=0;Object.defineProperty(Animation.prototype,'id',{...d,set(){called++}});const a=document.body.animate(null,{id:'private',duration:1000});const r=[a.id,called];a.cancel();return r;`)).toEqual(['private',0]);
});
test('animate converts primitive duration union values and rejects invalid numbers',async()=>{
 expect(await page(`const durations=[];for(const v of ['250',true,null,undefined]){const a=document.body.animate(null,v);durations.push(a.effect.getTiming().duration);a.cancel()}const errors=[];for(const v of ['abc',1n,Symbol()]){try{document.body.animate(null,v)}catch(e){errors.push(e instanceof TypeError)}}return [durations,errors];`)).toEqual([[250,1,'auto','auto'],[true,true,true]]);
});

test('shadow root animation queries follow creation order and stay within their tree',async()=>{
 expect(await page(`const host=document.body.appendChild(document.createElement('div')),root=host.attachShadow({mode:'open'});
 root.innerHTML='<div></div><span></span>';
 const nested=root.firstChild.attachShadow({mode:'closed'});nested.innerHTML='<b></b>';
 const animations=[root.lastChild,nested.firstChild,root.firstChild,host].map(el=>el.animate([{opacity:0},{opacity:1}],60000));
 const read=r=>r.getAnimations().map(a=>animations.indexOf(a));
 const result=[read(root),read(nested),root.getAnimations() instanceof Array];
 animations[0].cancel();result.push(read(root));host.remove();result.push(read(root),read(nested));
 for(const a of animations)a.cancel();return result;`)).toEqual([[0,2],[1],true,[2],[],[]]);
});

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('page finish updates computed values synchronously and delivers a trusted completion asynchronously',async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://animation-finish.test/',source:'<div id=box style="width:20px"></div>'});
  expect(await host.call('evaluate',`new Promise(resolve=>{
   const box=document.getElementById('box'),events=[];
   const a=box.animate([{width:'20px'},{width:'100px'}],{duration:10000,delay:20,fill:'both'});
   a.pause();a.currentTime=500;a.addEventListener('finish',e=>events.push([e.type,e.target===a,e.isTrusted]));
   a.onfinish=()=>resolve({immediate,events,state:a.playState,width:getComputedStyle(box).width});
   a.finish();const immediate=[a.currentTime,a.playState,getComputedStyle(box).width,events.length];a.finish();
  })`)).toEqual({immediate:[10020,'finished','100px',0],events:[['finish',true,true]],state:'finished',width:'100px'});
 }finally{await host.close();}
},30000);

test('page finish throws InvalidStateError for an infinite effect and preserves its paused state',async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://animation-finish.test/',source:'<div id=box></div>'});
  expect(await host.call('evaluate',`(()=>{
   const a=document.getElementById('box').animate([], {duration:100,iterations:Infinity});a.pause();a.currentTime=25;
   try{a.finish();return 'accepted';}catch(e){return [e instanceof DOMException,e.name,e.code,a.currentTime,a.playState];}
  })()`)).toEqual([true,'InvalidStateError',11,25,'paused']);
 }finally{await host.close();}
},30000);


test('fractional effect completion is unchanged by pause and same-time seeks in real page styles',async()=>{
 const host=new RendererHost({timeout:20000});try{
  await host.call('loadDocument',{url:'https://animation-finish.test/',source:'<div id=box style="width:20px"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),a=box.animate([{width:'20px'},{width:'100px'}],{duration:100,delay:20,iterations:2.5,endDelay:30,fill:'both'});
   const read=()=>[a.currentTime,getComputedStyle(box).width];a.finish();const values=[read()];
   a.pause();values.push(read());a.currentTime=300;values.push(read());a.currentTime=245;values.push(read());a.finish();values.push(read());return values;
  })()`)).toEqual([[300,'60px'],[300,'60px'],[300,'60px'],[245,'40px'],[300,'60px']]);
 }finally{await host.close();}
},30000);

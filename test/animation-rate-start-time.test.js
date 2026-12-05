import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
const checkpoint=async()=>{for(let i=0;i<4;i++)await Promise.resolve();};
function setup({origin=0,duration=1000,fill='both'}={}){
 let time=origin,next=0,wake=false;const timers=new Map(),events=[],element={isConnected:true},prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wake=true;},cancelFrame(){wake=false;}});
 const ready=createAnimationReadyInterface({global:()=>globalThis,queue,timeOrigin:origin});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next;},clearTimer(id){timers.delete(id);}});
 const animation=Object.create(prototype),effect=effects.create(element,{opacity:[0,1]},{duration,fill}),binding=effects.bind(animation,effect);binding.playback=ready.bind(animation);
 engine.animate(element,null,null,animation,type=>events.push(type),binding);
 return {animation,effect,events,prototype,time(value){time=value;},frame(value){time=value;wake=false;queue.flush(time);},
  sample(){return engine.sample(element,{display:'block',opacity:.25}).opacity;},tasks(){for(const [id,job]of [...timers])if(job.at<=time){timers.delete(id);job.fn();}},
  timerCount:()=>timers.size,wake:()=>wake,animations:()=>engine.getAnimations(element),close(){queue.dispose();engine.dispose();}};
}
test('playback rate preserves time while changing speed and document-relative startTime',()=>{
 const s=setup({origin:5000}),a=s.animation;try{
  expect(a.playbackRate).toBe(1);expect(a.startTime).toBeNull();s.frame(5010);expect(a.startTime).toBe(10);
  s.time(5110);expect(a.currentTime).toBe(100);a.playbackRate=2;
  expect([a.currentTime,a.startTime,a.playbackRate]).toEqual([100,60,2]);
  s.time(5160);expect(a.currentTime).toBe(200);expect(s.sample()).toBe(.2);
  a.playbackRate=1;expect(a.startTime).toBe(-40);s.time(5210);expect(a.currentTime).toBe(250);expect(s.sample()).toBe(.25);
 }finally{s.close();}
});
test('zero rate holds an out-of-range seek without finishing or permanent polling',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);const finished=a.finished;let done=false;finished.then(()=>done=true);
  a.playbackRate=0;a.currentTime=1500;expect([a.currentTime,a.playState]).toEqual([1500,'running']);expect(s.sample()).toBe(1);
  s.time(100000);s.tasks();await checkpoint();s.tasks();expect([a.currentTime,done,s.timerCount(),s.events]).toEqual([1500,false,0,[]]);
  expect(()=>a.finish()).toThrow(DOMException);expect(a.finished).toBe(finished);
  a.playbackRate=1;expect([a.currentTime,a.playState]).toEqual([1500,'finished']);await checkpoint();expect(done).toBe(true);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});
test('reversing a finished animation replaces finished and play rewinds toward the opposite end',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);a.finish();const old=a.finished;await old;a.playbackRate=-1;
  expect(a.finished).not.toBe(old);expect([a.currentTime,a.playState,a.startTime]).toEqual([1000,'running',1010]);
  s.time(260);expect(a.currentTime).toBe(750);expect(s.sample()).toBe(.75);
  const reverse=a.finished;a.currentTime=0;await checkpoint();expect(await reverse).toBe(a);expect(a.playState).toBe('finished');
  a.play();expect(a.finished).not.toBe(reverse);expect([a.currentTime,a.pending]).toEqual([1000,true]);s.frame(300);
  expect([a.currentTime,a.playState,a.startTime]).toEqual([1000,'running',1300]);s.time(550);expect(a.currentTime).toBe(750);
 }finally{s.close();}
});
test('negative natural completion clamps at zero and removes an unfilled effect',async()=>{
 const s=setup({fill:'none'}),a=s.animation;try{
  s.frame(10);a.currentTime=100;a.playbackRate=-1;const finished=a.finished;let done=false;finished.then(()=>done=true);
  s.time(109);s.tasks();await checkpoint();expect([a.currentTime,a.playState,done]).toEqual([1,'running',false]);
  s.time(110);s.tasks();await checkpoint();expect([a.currentTime,a.playState,done]).toEqual([0,'finished',true]);
  expect(s.sample()).toBe(.25);expect(s.animations()).toEqual([]);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});
test('negative boundary phase and fill agree between sampling and getComputedTiming after timing updates',()=>{
 for(const fill of ['none','forwards','backwards','both']){
  const s=setup({duration:100,fill}),a=s.animation;try{
   s.frame(10);a.playbackRate=-1;a.pause();a.currentTime=100;expect(s.sample()).toBe(1);expect(s.effect.getComputedTiming().progress).toBe(1);
   a.currentTime=0;const contributes=fill==='backwards'||fill==='both';expect(s.sample()).toBe(contributes?0:.25);expect(s.effect.getComputedTiming().progress).toBe(contributes?0:null);
   s.effect.updateTiming({duration:200});a.currentTime=200;expect(s.sample()).toBe(1);expect(s.effect.getComputedTiming().progress).toBe(1);
  }finally{s.close();}
 }
});
test('negative infinite rewind fails atomically but explicit negative finish can use zero',async()=>{
 const s=setup({duration:Infinity}),a=s.animation;try{
  a.cancel();a.playbackRate=-1;const ready=a.ready;
  expect(()=>a.play()).toThrow(DOMException);expect(()=>a.pause()).toThrow(DOMException);
  expect([a.currentTime,a.playState,a.pending,a.startTime]).toEqual([null,'idle',false,null]);expect(a.ready).toBe(ready);
  a.finish();expect([a.currentTime,a.playState]).toEqual([0,'finished']);expect(await a.finished).toBe(a);
 }finally{s.close();}
});
test('startTime uses the owning document origin and null retains the current time',()=>{
 const s=setup({origin:5000}),a=s.animation;try{
  s.frame(5010);s.time(5110);a.startTime=50;expect([a.startTime,a.currentTime,a.playState]).toEqual([50,60,'running']);
  a.startTime=null;s.time(5210);expect([a.startTime,a.currentTime,a.playState]).toEqual([null,60,'paused']);
  a.startTime=200;expect([a.startTime,a.currentTime,a.playState,a.pending]).toEqual([200,10,'running',false]);
  a.cancel();a.startTime=null;expect([a.startTime,a.currentTime,a.playState]).toEqual([null,null,'idle']);
  a.startTime=150;expect([a.startTime,a.currentTime,a.playState]).toEqual([150,60,'running']);
 }finally{s.close();}
});
test('startTime settles pending ready only after state commit and preserves then-getter cancellation',async()=>{
 const s=setup(),a=s.animation;try{
  const ready=a.ready;let calls=0,observed;
  Object.defineProperty(a,'then',{configurable:true,get(){calls++;observed=[a.pending,a.currentTime,a.startTime];a.cancel();return undefined;}});
  s.time(10);a.startTime=0;expect(observed).toEqual([false,10,0]);expect(calls).toBe(1);expect(await ready).toBe(a);
  expect([a.currentTime,a.startTime,a.playState,a.pending,s.wake()]).toEqual([null,null,'idle',false,false]);
 }finally{s.close();}
});
test('startTime can enter and leave finished within one task without committing a stale notification',async()=>{
 const s=setup(),a=s.animation;try{
  s.time(100);const finished=a.finished;let done=false;finished.then(()=>done=true);
  a.startTime=-1000;expect(a.playState).toBe('finished');a.startTime=0;await checkpoint();s.tasks();
  expect([a.currentTime,a.playState,done,s.events]).toEqual([100,'running',false,[]]);expect(a.finished).toBe(finished);
  a.playbackRate=0;a.startTime=50;expect([a.startTime,a.currentTime,a.playState]).toEqual([50,100,'running']);
 }finally{s.close();}
});
test('time and rate conversion preserves author reentry while rejecting invalid requests atomically',()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);a.playbackRate={valueOf(){a.currentTime=100;return 2;}};
  expect([a.currentTime,a.playbackRate,a.startTime]).toEqual([100,2,-40]);
  const sentinel={},invalid=[Symbol(),1n,NaN,Infinity,{valueOf(){return 1n;}}];
  for(const value of invalid){expect(()=>{a.playbackRate=value;}).toThrow(TypeError);expect([a.currentTime,a.playbackRate,a.startTime]).toEqual([100,2,-40]);}
  let thrown;try{a.startTime={valueOf(){throw sentinel;}};}catch(error){thrown=error;}expect(thrown).toBe(sentinel);
  expect(()=>{a.currentTime=null;}).toThrow(TypeError);expect(a.currentTime).toBe(100);
  a.cancel();a.currentTime=null;a.currentTime=undefined;expect(a.currentTime).toBeNull();expect(a.playState).toBe('idle');
  a.startTime={valueOf(){a.pause();return 0;}};expect([a.startTime,a.currentTime,a.pending,a.playState]).toEqual([0,20,false,'running']);
 }finally{s.close();}
});

test('seamless updates defer the public rate and preserve advancing time through the ready frame',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);const settled=a.ready;s.time(110);a.updatePlaybackRate(2);const ready=a.ready;
  expect(ready).not.toBe(settled);expect([a.playbackRate,a.currentTime,a.pending]).toEqual([1,100,true]);
  s.time(160);expect(a.currentTime).toBe(150);a.updatePlaybackRate(3);expect(a.ready).toBe(ready);expect(a.playbackRate).toBe(1);
  s.frame(210);expect(await ready).toBe(a);expect(a.currentTime).toBeCloseTo(200,8);expect([a.playbackRate,a.pending]).toEqual([3,false]);
  expect(a.startTime).toBeCloseTo(210-200/3,8);s.time(220);expect(a.currentTime).toBeCloseTo(230,8);expect(s.sample()).toBeCloseTo(.23,8);
 }finally{s.close();}
});
test('seamless updates share a play-pending ready generation and apply the latest held rate',async()=>{
 const s=setup(),a=s.animation;try{
  const ready=a.ready;a.currentTime=50;a.updatePlaybackRate(2);a.updatePlaybackRate(4);
  expect([a.playbackRate,a.currentTime,a.pending,a.ready===ready]).toEqual([1,50,true,true]);
  s.frame(100);expect(await ready).toBe(a);expect([a.playbackRate,a.currentTime,a.startTime,a.pending]).toEqual([4,50,87.5,false]);
  a.pause();s.frame(120);const paused=a.ready,time=a.currentTime;a.updatePlaybackRate(-2);
  expect([a.playbackRate,a.currentTime,a.playState,a.pending,a.ready===paused]).toEqual([-2,time,'paused',false,true]);
  a.cancel();const idle=a.ready;a.updatePlaybackRate(0);expect([a.playbackRate,a.currentTime,a.playState,a.pending,a.ready===idle]).toEqual([0,null,'idle',false,true]);
 }finally{s.close();}
});
test('pause service and pause-completing seeks capture old-rate time before applying a pending rate',async()=>{
 for(const seek of [false,true]){
  const s=setup(),a=s.animation;try{
   s.frame(10);s.time(110);a.pause();const ready=a.ready;a.updatePlaybackRate(3);s.time(160);
   expect([a.playbackRate,a.currentTime,a.pending,a.playState]).toEqual([1,150,true,'paused']);
   if(seek)a.currentTime=180;else s.frame(160);
   expect(await ready).toBe(a);expect([a.playbackRate,a.currentTime,a.startTime,a.pending,a.playState]).toEqual([3,seek?180:150,null,false,'paused']);
   s.frame(300);expect(a.currentTime).toBe(seek?180:150);
  }finally{s.close();}
 }
});
test('direct rate setting clears a seamless pending rate without replacing its ready generation',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);s.time(110);a.updatePlaybackRate(2);const ready=a.ready;a.playbackRate=3;
  expect(a.currentTime).toBeCloseTo(100,8);expect([a.playbackRate,a.pending,a.ready===ready]).toEqual([3,true,true]);
  s.frame(160);expect(await ready).toBe(a);expect(a.playbackRate).toBe(3);expect(a.currentTime).toBeCloseTo(250,8);
 }finally{s.close();}
});
test('start finish and cancel apply pending rates before settling their promise generations',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);s.time(110);a.updatePlaybackRate(4);const startReady=a.ready;a.startTime=100;
  expect(await startReady).toBe(a);expect([a.currentTime,a.startTime,a.playbackRate,a.pending]).toEqual([40,100,4,false]);
  a.updatePlaybackRate(-2);const finishReady=a.ready;a.finish();expect(await finishReady).toBe(a);expect(await a.finished).toBe(a);
  expect([a.currentTime,a.playbackRate,a.pending,a.playState]).toEqual([0,-2,false,'finished']);
  a.play();s.frame(120);a.updatePlaybackRate(5);const canceled=a.ready;let reason;canceled.catch(error=>reason=error);a.cancel();await checkpoint();
  expect(reason?.name).toBe('AbortError');expect([a.playbackRate,a.currentTime,a.startTime,a.pending,a.playState]).toEqual([5,null,null,false,'idle']);
 }finally{s.close();}
});
test('finished seamless updates preserve continuous overshoot and zero rate leaves finished',async()=>{
 const s=setup(),a=s.animation;try{
  s.frame(10);a.finish();const old=a.finished;await old;const ready=a.ready;s.time(110);a.updatePlaybackRate(2);
  expect([a.currentTime,a.startTime,a.playbackRate,a.playState,a.pending,a.ready===ready,a.finished===old]).toEqual([1000,-440,2,'finished',false,true,true]);
  a.updatePlaybackRate(0);const next=a.finished;expect(next).not.toBe(old);
  expect([a.currentTime,a.startTime,a.playbackRate,a.playState,a.pending,a.ready===ready]).toEqual([1000,110,0,'running',false,true]);
  a.updatePlaybackRate(-1);expect([a.currentTime,a.playbackRate,a.pending]).toEqual([1000,0,true]);s.frame(200);
  expect([a.currentTime,a.playbackRate,a.startTime,a.playState]).toEqual([1000,-1,1200,'running']);expect(a.finished).toBe(next);
 }finally{s.close();}
});
test('pending negative boundary resolution orders ready before finished and a zero override cancels it',async()=>{
 for(const zero of [false,true]){
  const s=setup(),a=s.animation;try{
   const order=[];a.ready.then(()=>order.push('ready'));a.finished.then(()=>order.push('finished'),()=>{});
   a.updatePlaybackRate(-1);expect(a.playState).toBe('finished');if(zero)a.updatePlaybackRate(0);
   if(zero)s.frame(10);await checkpoint();s.tasks();
   expect(order).toEqual(zero?['ready']:['ready','finished']);expect([a.pending,a.playbackRate,a.playState]).toEqual([false,zero?0:-1,zero?'running':'finished']);
   expect(s.events).toEqual(zero?[]:['finish']);
  }finally{s.close();}
 }
});

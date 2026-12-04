import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';

function setup(){
 let time=0,next=0,wake=false;const timers=new Map(),events=[],prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wake=true;},cancelFrame(){wake=false;}});
 const api=createAnimationReadyInterface({global:()=>globalThis,queue});api.initialize();api.install(prototype);
 expect({finished:typeof Object.getOwnPropertyDescriptor(prototype,'finished')?.get}).toEqual({finished:'function'});
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next;},clearTimer(id){timers.delete(id);}});
 const create=(options={duration:1000,fill:'both'})=>{
  const animation=Object.create(prototype),element={isConnected:true},effect=effects.create(element,[],options),binding=effects.bind(animation,effect);
  binding.playback=api.bind(animation);engine.animate(element,null,null,animation,type=>events.push(type),binding);return {animation,effect};
 };
 const first=create();return {...first,create,events,timers,wake:()=>wake,setTime(value){time=value;},frame(value){time=value;wake=false;queue.flush(value);},
  tasks(){for(const [id,job]of [...timers])if(job.at<=time){timers.delete(id);job.fn();}},reset:()=>engine.dispose(),close(){queue.dispose();engine.dispose();}};
}
const checkpoint=async()=>{await Promise.resolve();await Promise.resolve();};

test('explicit finish resolves pending ready before finished and defers its event to a task',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished,order=[];a.ready.then(()=>order.push('ready'));f.then(()=>order.push('finished'));
  a.finish();expect([a.pending,a.currentTime,a.playState]).toEqual([false,1000,'finished']);expect(s.events).toEqual([]);
  await checkpoint();expect(order).toEqual(['ready','finished']);expect(a.finished).toBe(f);s.tasks();expect(s.events).toEqual(['finish']);
  a.play();const next=a.finished;expect(next).not.toBe(f);a.play();expect(a.finished).toBe(next);
 }finally{s.close();}
});

test('natural empty-effect completion resolves finished before the independently queued finish event',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished,order=[];f.then(()=>order.push('finished'));s.frame(20);s.setTime(1020);s.tasks();
  expect([a.currentTime,a.playState]).toEqual([1000,'finished']);expect(s.events).toEqual([]);expect(order).toEqual([]);
  await checkpoint();expect(order).toEqual(['finished']);s.tasks();expect(s.events).toEqual(['finish']);expect(a.finished).toBe(f);
 }finally{s.close();}
});

test('running seek commits state immediately but suppresses a transient finish notification',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(10);const f=a.finished;let done=false;f.then(()=>{done=true;},()=>{});
  a.currentTime=1000;expect(a.playState).toBe('finished');a.currentTime=500;expect(a.playState).toBe('running');
  await checkpoint();expect(done).toBe(false);expect(a.finished).toBe(f);s.tasks();expect(s.events).toEqual([]);
  a.currentTime=1100;expect([a.currentTime,a.playState]).toEqual([1100,'finished']);await checkpoint();
  expect(done).toBe(true);expect(a.finished).toBe(f);expect(s.events).toEqual([]);s.tasks();expect(s.events).toEqual(['finish']);
  a.currentTime=250;expect(a.finished).not.toBe(f);expect(a.playState).toBe('running');
 }finally{s.close();}
});

test('redundant finished seeks retain the promise and the start time used by later timing extension',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(0);const f=a.finished;a.finish();await checkpoint();s.tasks();s.setTime(100);
  a.currentTime=1200;expect(a.currentTime).toBe(1200);expect(a.finished).toBe(f);await checkpoint();s.tasks();expect(s.events).toEqual(['finish']);
  // finish at t=0 established start=-1000. A seek still beyond end only
  // changes hold time; extending at t=100 resumes t-start=1100.
  s.effect.updateTiming({duration:2000});expect([a.currentTime,a.playState]).toEqual([1100,'running']);expect(a.finished).not.toBe(f);
 }finally{s.close();}
});

test('pause-pending and paused endpoint seeks do not resolve finished until explicit finish',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(10);const f=a.finished;let done=false;f.then(()=>{done=true;},()=>{});s.setTime(110);
  a.pause();const ready=a.ready;a.currentTime=1000;expect(a.pending).toBe(false);expect(await ready).toBe(a);
  s.setTime(2010);s.tasks();await checkpoint();expect([done,a.currentTime,a.playState]).toEqual([false,1000,'paused']);expect(s.events).toEqual([]);
  a.finish();await checkpoint();expect(done).toBe(true);expect(a.finished).toBe(f);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});

test('timing changes cancel transient finish and replace a committed generation without rewinding',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(10);s.setTime(760);const f=a.finished;let done=false;f.then(()=>{done=true;},()=>{});
  s.effect.updateTiming({duration:500});expect(a.playState).toBe('finished');s.effect.updateTiming({duration:2000});
  await checkpoint();expect(done).toBe(false);expect(a.finished).toBe(f);expect(a.currentTime).toBe(750);
  s.effect.updateTiming({duration:500});await checkpoint();expect(done).toBe(true);expect(a.currentTime).toBe(750);
  s.effect.updateTiming({duration:2000});expect(a.finished).not.toBe(f);expect(a.currentTime).toBe(750);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});

test('seeking a pending play to its end settles ready before finished without waiting for a later frame',async()=>{
 const s=setup();try{
  const a=s.animation,order=[],ready=a.ready,f=a.finished;ready.then(()=>order.push('ready'));f.then(()=>order.push('finished'));
  s.setTime(15);a.currentTime=1200;expect(a.pending).toBe(true);expect(a.playState).toBe('finished');
  await checkpoint();expect(order).toEqual(['ready','finished']);expect([a.pending,a.currentTime,a.playState]).toEqual([false,1200,'finished']);expect(s.wake()).toBe(false);
  s.frame(200);expect(a.currentTime).toBe(1200);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});

test('non-idle cancel rejects ready before finished and idle cancel preserves the replacement generation',async()=>{
 const s=setup();try{
  const a=s.animation,order=[],f=a.finished;a.ready.then(()=>order.push('bad-ready'),e=>order.push(['ready',e.name]));f.then(()=>order.push('bad-finished'),e=>order.push(['finished',e.name]));
  a.cancel();const next=a.finished;expect(next).not.toBe(f);a.cancel();expect(a.finished).toBe(next);
  await checkpoint();expect(order).toEqual([['ready','AbortError'],['finished','AbortError']]);expect([a.currentTime,a.playState]).toEqual([null,'idle']);s.tasks();expect(s.events).toEqual(['cancel']);
 }finally{s.close();}
});

test('author then cancellation during finished resolution does not overwrite the new idle generation',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(0);const f=a.finished;let calls=0;
  Object.defineProperty(a,'then',{configurable:true,get(){calls++;delete a.then;a.cancel();return undefined;}});
  a.finish();expect(calls).toBe(1);expect(await f).toBe(a);expect([a.currentTime,a.playState]).toEqual([null,'idle']);expect(a.finished).not.toBe(f);
  s.tasks();expect(s.events).toEqual(['cancel','finish']);
 }finally{s.close();}
});

test('document disposal during finished resolution prevents newly queued old-document events',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(0);const f=a.finished;
  Object.defineProperty(a,'then',{configurable:true,get(){delete a.then;s.reset();return undefined;}});
  a.finish();expect(await f).toBe(a);expect(s.timers.size).toBe(0);s.tasks();expect(s.events).toEqual([]);
  const fresh=s.create().animation;s.frame(20);const next=fresh.finished;fresh.finish();expect(await next).toBe(fresh);s.tasks();expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});

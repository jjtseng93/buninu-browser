import {test,expect} from 'bun:test';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createAnimationFrames} from '../lib/renderer/animation-frames.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

function setup(){
 let time=0,next=0,wake=false,wakes=0;const timers=new Map(),events=[],prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wake=true;wakes++;},cancelFrame(){wake=false;}});
 const api=createAnimationReadyInterface({global:()=>globalThis,queue});api.initialize();api.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next;},clearTimer(id){timers.delete(id);}});
 const create=(options={duration:1000,fill:'both'})=>{
  const animation=Object.create(prototype),element={isConnected:true},effect=effects.create(element,{opacity:[0,1]},options),binding=effects.bind(animation,effect);
  binding.playback=api.bind(animation);engine.animate(element,null,null,animation,type=>events.push(type),binding);
  return {animation,effect};
 };
 const first=create();
 return {...first,events,timers,create,wake:()=>wake,wakes:()=>wakes,setTime(t){time=t;},
  frame(t){time=t;wake=false;queue.flush(t);},
  tasks(){for(const [id,job]of [...timers])if(job.at<=time){timers.delete(id);job.fn();}},
  resetEngine(){engine.dispose();},close(){queue.dispose();engine.dispose();}};
}

test('ready commits pending play at a shared opportunity and is stable within its generation',async()=>{
 const s=setup();try{
  const a=s.animation,p=a.ready;expect([a.pending,a.currentTime,a.playState]).toEqual([true,0,'running']);
  expect(a.ready).toBe(p);expect(s.timers.size).toBe(0);s.setTime(10);expect(a.currentTime).toBe(0);
  s.frame(20);expect([a.pending,a.currentTime,a.playState]).toEqual([false,0,'running']);expect(await p).toBe(a);
  s.setTime(30);expect(a.currentTime).toBe(10);a.play();expect(a.ready).toBe(p);expect(a.pending).toBe(false);
  expect(s.wakes()).toBe(1);
 }finally{s.close();}
});

test('replacing pending play with pause reuses ready while later play gets a fresh promise',async()=>{
 const s=setup();try{
  const a=s.animation,p=a.ready;a.pause();expect(a.ready).toBe(p);expect(a.pending).toBe(true);expect(a.playState).toBe('paused');
  s.frame(20);expect(await p).toBe(a);expect([a.currentTime,a.pending,a.playState]).toEqual([0,false,'paused']);
  a.pause();expect(a.ready).toBe(p);a.play();const next=a.ready;expect(next).not.toBe(p);expect(a.pending).toBe(true);
  a.play();expect(a.ready).toBe(next);s.frame(40);expect(await next).toBe(a);expect(a.currentTime).toBe(0);
 }finally{s.close();}
});

test('setting currentTime completes a pending pause without a stale service overwriting the seek',async()=>{
 const s=setup();try{
  const a=s.animation;s.frame(20);s.setTime(50);a.pause();const p=a.ready;
  expect([a.currentTime,a.pending]).toEqual([30,true]);s.setTime(60);expect(a.currentTime).toBe(40);
  a.currentTime=300;expect([a.currentTime,a.pending,a.playState]).toEqual([300,false,'paused']);expect(s.wake()).toBe(false);
  expect(await p).toBe(a);s.frame(1000);expect(a.currentTime).toBe(300);expect(s.timers.size).toBe(0);
 }finally{s.close();}
});

test('cancel rejects only a pending ready generation and idle seek does not restart playback',async()=>{
 const s=setup();try{
  const a=s.animation,p=a.ready,reason=p.then(()=>null,error=>error);a.cancel();
  expect((await reason).name).toBe('AbortError');expect(a.ready).not.toBe(p);expect(await a.ready).toBe(a);
  expect([a.pending,a.currentTime,a.playState]).toEqual([false,null,'idle']);s.frame(100);expect(a.playState).toBe('idle');
  const idle=a.ready;a.cancel();expect(a.ready).toBe(idle);a.currentTime=80;
  expect([a.pending,a.currentTime,a.playState]).toEqual([false,80,'paused']);expect(a.ready).toBe(idle);
 }finally{s.close();}
});

test('finish settles pending ready before its event and timing updates do not change readiness',async()=>{
 const s=setup();try{
  const a=s.animation,p=a.ready,order=[];p.then(()=>order.push('ready'));
  s.effect.updateTiming({duration:2000});expect(a.ready).toBe(p);expect(a.pending).toBe(true);a.finish();
  expect([a.pending,a.currentTime,a.playState]).toEqual([false,2000,'finished']);expect(s.wake()).toBe(false);
  await Promise.resolve();expect(order).toEqual(['ready']);s.tasks();expect(s.events).toEqual(['finish']);
  s.frame(100);expect(a.currentTime).toBe(2000);expect(a.ready).toBe(p);
 }finally{s.close();}
});

test('ready settlement reentry cannot overwrite a new pending generation or return the wrong promise',async()=>{
 const s=setup();try{
  const a=s.animation,p=a.ready;let calls=0;
  Object.defineProperty(a,'then',{configurable:true,get(){calls++;a.pause();return undefined;}});
  s.frame(20);const pause=a.ready;expect(calls).toBe(1);expect(pause).not.toBe(p);
  expect([a.pending,a.playState]).toEqual([true,'paused']);delete a.then;
  expect(await p).toBe(a);s.frame(40);expect(await pause).toBe(a);expect(a.pending).toBe(false);
  a.cancel();expect(a.ready).toBe(pause); // settled ready survives non-pending cancel
  const b=s.create().animation;b.cancel();let idleCalls=0;
  Object.defineProperty(b,'then',{configurable:true,get(){idleCalls++;b.play();return undefined;}});
  const idle=b.ready,next=b.ready;delete b.then;
  expect(idleCalls).toBe(1);expect(idle).not.toBe(next);expect(b.pending).toBe(true);expect(await idle).toBe(b);
  s.frame(60);expect(await next).toBe(b);expect(b.pending).toBe(false);
 }finally{s.close();}
});

test('shared readiness queue batches work and defers operations replaced during delivery',()=>{
 let wakes=0,cancels=0;const events=[],queue=createAnimationReadyQueue({requestFrame(){wakes++;},cancelFrame(){cancels++;}});
 const second=time=>events.push(['second',time]),first=time=>{events.push(['first',time]);queue.cancel(second);queue.request(second);};
 queue.request(first);queue.request(second);expect(wakes).toBe(1);queue.flush(10);expect(events).toEqual([['first',10]]);
 queue.flush(20);expect(events).toEqual([['first',10],['second',20]]);expect(wakes).toBe(2);
 const functions=Array.from({length:100},()=>()=>events.push('unreachable'));
 for(const fn of functions)queue.request(fn);expect(wakes).toBe(3);
 for(const fn of functions)queue.cancel(fn);expect(cancels).toBe(1);queue.flush(30);expect(events.length).toBe(2);
 queue.request(second);queue.dispose();queue.flush(40);expect(events.length).toBe(2);
});

test('ready getters preserve owner realm brands and do not run mutable Promise hooks internally',async()=>{
 class OwnerPromise extends Promise{};class LocalTypeError extends Error{};
 const page={Promise:OwnerPromise,TypeError:LocalTypeError,DOMException,Function},prototype={};
 const api=createAnimationReadyInterface({global:()=>page,queue:{request(){},cancel(){}}});api.initialize();api.install(prototype);
 const a=Object.create(prototype),control=api.bind(a);control.begin();let calls=0;
 const then=Object.getOwnPropertyDescriptor(OwnerPromise.prototype,'then'),species=Object.getOwnPropertyDescriptor(OwnerPromise,Symbol.species);
 Object.defineProperty(OwnerPromise.prototype,'then',{configurable:true,value(){calls++;throw Error('author then');}});
 Object.defineProperty(OwnerPromise,Symbol.species,{configurable:true,get(){calls++;throw Error('author species');}});
 let p;try{p=a.ready;control.cancel();expect(calls).toBe(0);expect(Object.getPrototypeOf(p)).toBe(OwnerPromise.prototype);}
 finally{if(then)Object.defineProperty(OwnerPromise.prototype,'then',then);else delete OwnerPromise.prototype.then;if(species)Object.defineProperty(OwnerPromise,Symbol.species,species);else delete OwnerPromise[Symbol.species];}
 expect((await p.then(()=>null,error=>error)).name).toBe('AbortError');
 const getter=Object.getOwnPropertyDescriptor(prototype,'ready').get;
 for(const value of [{},null,Object.create(prototype),new Proxy(a,{})]){
  let error;try{getter.call(value);}catch(e){error=e;}expect(Object.getPrototypeOf(error)).toBe(LocalTypeError.prototype);
 }
 const other={};const api2=createAnimationReadyInterface({global:()=>globalThis,queue:{request(){},cancel(){}}});api2.initialize();api2.install(other);
 expect(Object.getOwnPropertyDescriptor(other,'ready').get.call(a)).toBe(a.ready);
});

test('frame services precede the author snapshot and cannot be canceled by author handles',()=>{
 let time=0,next=0;const jobs=new Map(),events=[];
 const timers={schedule(fn){jobs.set(++next,fn);return next;},cancel(id){jobs.delete(id);},dispose(){jobs.clear();}};
 const frames=createAnimationFrames({now:()=>time,frameTimers:timers,checkpoint:null,invoke:fn=>fn(),serviceFrame(){events.push('ready');frames.request(()=>events.push('next'));}});
 frames.request(()=>{events.push('first');frames.request(()=>events.push('later'));});frames.requestService();frames.cancel(9999);expect(jobs.size).toBe(1);
 const fire=()=>{const [id,fn]=jobs.entries().next().value;jobs.delete(id);time+=16;fn();};
 fire();expect(events).toEqual(['ready','first','next']);fire();expect(events).toEqual(['ready','first','next','later']);
 const handle=frames.request(()=>events.push('canceled'));frames.requestService();frames.cancel(handle);expect(jobs.size).toBe(1);
 frames.cancelService();expect(jobs.size).toBe(0);frames.dispose();frames.requestService();expect(jobs.size).toBe(0);
});


test('reused engines settle new pending effects while invalidating pre-reset ready callbacks',async()=>{
 const s=setup();try{
  const old=s.animation;let oldSettled=false;old.ready.then(()=>{oldSettled=true;});
  s.resetEngine();const fresh=s.create().animation,p=fresh.ready;s.frame(20);
  expect(await p).toBe(fresh);expect([fresh.pending,fresh.currentTime]).toEqual([false,0]);
  expect(oldSettled).toBe(false);expect(old.pending).toBe(true);
 }finally{s.close();}
});

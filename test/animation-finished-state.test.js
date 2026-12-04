import {test,expect} from 'bun:test';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
function owner(){
 let constructions=0;
 class OwnerPromise extends Promise {constructor(executor){super(executor);constructions++;}}
 return {TypeError:class extends TypeError{},DOMException:class extends DOMException{},Promise:OwnerPromise,Function,constructions:()=>constructions};
}
function setup(page=owner()){
 let wakes=0,cancels=0;const prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wakes++;},cancelFrame(){cancels++;}});
 const api=createAnimationReadyInterface({global:()=>page,queue});api.initialize();api.install(prototype);
 const descriptor=Object.getOwnPropertyDescriptor(prototype,'finished');
 expect({finished:typeof descriptor?.get}).toEqual({finished:'function'});
 const animation=Object.create(prototype),record=api.bind(animation);
 return {api,prototype,animation,record,page,descriptor,notifications:()=>[wakes,cancels],close:()=>queue.dispose()};
}
test('finished allocates lazily in its owner realm and uses shared private Playback methods',()=>{
 const s=setup();try{
  const a=s.animation;expect(s.record.finishedPromise).toBeNull();expect(s.page.constructions()).toBe(0);
  const f=a.finished;expect(a.finished).toBe(f);expect(Object.getPrototypeOf(f)).toBe(s.page.Promise.prototype);
  expect(s.page.constructions()).toBe(0);expect(s.notifications()).toEqual([0,0]);
  expect(Object.hasOwn(f,'constructor')).toBe(false);expect(s.descriptor.enumerable).toBe(true);expect(s.descriptor.set).toBeUndefined();
  const other=s.api.bind(Object.create(s.prototype));for(const key of ['finish','leaveFinished','cancelFinished']){expect(s.record[key]).toBe(other[key]);expect(Object.hasOwn(s.record,key)).toBe(false);}
 }finally{s.close();}
});
test('ready transitions preserve pending finished identity and transient leaves do not replace it',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished;s.record.begin();const ready=a.ready;
  expect(ready).not.toBe(f);s.record.resolve();expect(await ready).toBe(a);expect(a.finished).toBe(f);
  s.record.begin();s.record.resolve();s.record.leaveFinished();expect(a.finished).toBe(f);
  s.record.finish();expect(await f).toBe(a);expect(a.finished).toBe(f);
  s.record.leaveFinished();const next=a.finished;expect(next).not.toBe(f);let done=false;next.then(()=>{done=true;});
  await Promise.resolve();expect(done).toBe(false);s.record.leaveFinished();expect(a.finished).toBe(next);
 }finally{s.close();}
});
test('finishing before the first getter records completion without allocating a promise or waking frames',async()=>{
 const s=setup();try{
  s.record.finish();expect(s.record.finishedPromise).toBeNull();expect(s.notifications()).toEqual([0,0]);
  const f=s.animation.finished;expect(await f).toBe(s.animation);expect(s.animation.finished).toBe(f);
  s.record.finish();expect(s.animation.finished).toBe(f);
 }finally{s.close();}
});
test('cancel rejects ready before finished with the captured owner AbortError and creates a fresh pending generation',async()=>{
 const s=setup();try{
  const a=s.animation,events=[],ErrorClass=s.page.DOMException;s.record.begin();const ready=a.ready,f=a.finished;
  ready.then(()=>events.push('bad-ready'),error=>events.push(['ready',error.name,Object.getPrototypeOf(error)===ErrorClass.prototype]));
  f.then(()=>events.push('bad-finished'),error=>events.push(['finished',error.name,Object.getPrototypeOf(error)===ErrorClass.prototype]));
  s.page.DOMException=class {constructor(){throw Error('author constructor');}};
  s.record.cancel();s.record.cancelFinished();const next=a.finished;expect(next).not.toBe(f);
  await Promise.resolve();expect(events).toEqual([['ready','AbortError',true],['finished','AbortError',true]]);
  let done=false;next.then(()=>{done=true;});await Promise.resolve();expect(done).toBe(false);
  s.record.begin();s.record.resolve();expect(a.finished).toBe(next);s.record.finish();expect(await next).toBe(a);
 }finally{s.close();}
});
test('canceling a committed finished promise leaves the old resolution intact and resets only the current generation',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished;s.record.finish();s.record.cancelFinished();
  expect(await f).toBe(a);const next=a.finished;expect(next).not.toBe(f);let resolved=false;next.then(()=>{resolved=true;});
  await Promise.resolve();expect(resolved).toBe(false);s.record.finish();expect(await next).toBe(a);
 }finally{s.close();}
});
test('finished getter borrowing keeps the animation owner promise while invalid receivers use the method realm error',()=>{
 const a=setup(),b=setup();try{
  const f=b.descriptor.get.call(a.animation);expect(f).toBe(a.animation.finished);expect(Object.getPrototypeOf(f)).toBe(a.page.Promise.prototype);
  for(const value of [null,undefined,{},new Proxy(a.animation,{})]){
   let error;try{b.descriptor.get.call(value);}catch(caught){error=caught;}
   expect(Object.getPrototypeOf(error)).toBe(b.page.TypeError.prototype);
  }
 }finally{a.close();b.close();}
});
test('finished resolution reentry retains the resolving promise and permits a fresh generation without overwriting it',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished;let called=0;
  Object.defineProperty(a,'then',{configurable:true,get(){called++;s.record.leaveFinished();return undefined;}});
  s.record.finish();delete a.then;expect(called).toBe(1);expect(await f).toBe(a);
  const next=a.finished;expect(next).not.toBe(f);expect(s.record.finishedPromise.value).toBe(next);
  s.record.finish();expect(await next).toBe(a);
 }finally{s.close();}
});
test('first finished getter returns its own resolving promise when an authored then getter cancels the generation',async()=>{
 const s=setup();try{
  const a=s.animation;let called=0;s.record.finish();
  Object.defineProperty(a,'then',{configurable:true,get(){called++;s.record.cancelFinished();return undefined;}});
  const finished=a.finished;delete a.then;
  expect(called).toBe(1);expect(await finished).toBe(a);
  const next=a.finished;expect(next).not.toBe(finished);expect(s.record.finishedPromise.value).toBe(next);
  let settled=false;next.then(()=>{settled=true;},()=>{settled=true;});await Promise.resolve();expect(settled).toBe(false);
 }finally{s.close();}
});
test('a throwing authored then getter remains the exact promise rejection and is never rewritten as a platform error',async()=>{
 const s=setup();try{
  const a=s.animation,f=a.finished,sentinel={author:true};let caught;
  f.then(()=>{},error=>{caught=error;});Object.defineProperty(a,'then',{configurable:true,get(){throw sentinel;}});
  s.record.finish();delete a.then;await Promise.resolve();expect(caught).toBe(sentinel);expect(a.finished).toBe(f);
  s.record.leaveFinished();expect(a.finished).not.toBe(f);
 }finally{s.close();}
});

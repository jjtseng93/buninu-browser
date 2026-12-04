import {test,expect} from 'bun:test';
import {normalizeEffectTiming,readEffectTiming} from '../lib/renderer/animation-effect-timing.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

test('effect timing readback distinguishes unresolved time, non-filling phases and iteration endpoints',()=>{
 const cases=[
  [{duration:100,delay:20},null,null,null],
  [{duration:100,delay:20},19,null,null],
  [{duration:100,delay:20},20,0,0],
  [{duration:100,delay:20},120,null,null],
  [{duration:100,delay:20,fill:'both'},19,0,0],
  [{duration:100,delay:20,fill:'both'},120,1,0],
  [{duration:100,iterations:2.5,fill:'both'},250,.5,2],
  [{duration:100,iterations:2,direction:'alternate',fill:'both'},100,1,1],
  [{duration:100,iterations:2,direction:'alternate',fill:'both'},200,0,1],
  [{duration:100,iterationStart:.25,fill:'both'},100,.25,1],
  [{duration:100,iterations:2,endDelay:-125,fill:'both'},75,.75,0],
  [{duration:100,delay:-150,fill:'both'},0,1,0],
  [{duration:0,iterations:Infinity,delay:20,fill:'both'},19,0,0],
  [{duration:0,iterations:Infinity,delay:20,fill:'both'},20,1,Infinity],
  [{duration:Infinity,iterations:0,fill:'both'},0,0,0],
  [{duration:Infinity,fill:'both'},100000,0,0],
  [{duration:100,direction:'reverse',easing:'steps(1, start)',fill:'both'},-1,1,0],
  [{duration:100,direction:'reverse',easing:'steps(1, start)',fill:'both'},101,0,0],
 ];
 for(const [options,time,progress,currentIteration]of cases){
  const result=readEffectTiming(normalizeEffectTiming(options),time);
  expect([result.localTime,result.progress,result.currentIteration]).toEqual([time,progress,currentIteration]);
 }
});

test('readback is a fresh dictionary and private clock queries cannot change playback or scheduling',()=>{
 let time=0,next=0,invalidations=0;const timers=new Map(),events=[],element={isConnected:true};
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});api.initialize(globalThis);
 const animations=createCSSAnimations({now:()=>time,invalidate(){invalidations++;},dispatch(){},
  setTimer(fn,delay){timers.set(++next,{fn,delay});return next;},clearTimer(id){timers.delete(id);}});
 const effect=api.create(element,{opacity:[0,1]},{duration:100,iterations:2,fill:'both'}),animation={};
 try{
  animations.animate(element,null,null,animation,type=>events.push(type),api.bind(animation,effect));
  animation.pause();animation.currentTime=150;
  const before={timers:timers.size,invalidations};
  Object.defineProperty(animation,'currentTime',{get(){throw Error('author getter');},configurable:true});
  const a=effect.getComputedTiming(),b=effect.getComputedTiming();
  expect([a.localTime,a.progress,a.currentIteration]).toEqual([150,.5,1]);expect(b).toEqual(a);expect(a).not.toBe(b);
  a.progress=999;effect.getTiming().duration=999;expect(effect.getComputedTiming().progress).toBe(.5);
  expect(effect.getTiming().duration).toBe(100);expect({timers:timers.size,invalidations}).toEqual(before);expect(events).toEqual([]);
  expect(effect instanceof api.AnimationEffect).toBe(true);expect(Object.hasOwn(a,'before')).toBe(false);expect(Object.hasOwn(a,'startTime')).toBe(false);
  animation.cancel();expect(effect.getComputedTiming().localTime).toBeNull();expect(effect.getComputedTiming().progress).toBeNull();
 }finally{animations.dispose();}
});

test('timing snapshots preserve auto and normalize easing only after author conversion',()=>{
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});api.initialize(globalThis);
 const effect=new api.KeyframeEffect(null,null);
 expect(effect.getTiming().duration).toBe('auto');expect(effect.getTiming().fill).toBe('auto');
 expect(effect.getComputedTiming().duration).toBe(0);expect(effect.getComputedTiming().fill).toBe('none');
 for(const [input,expected]of [['Ease\\2d in-out','ease-in-out'],['ease /**/','ease'],['step-start','steps(1, start)'],['steps(2, end)','steps(2)']])
  expect(new api.KeyframeEffect(null,null,{easing:input}).getTiming().easing).toBe(expected);
 for(const easing of ['', 'initial','var(--x)','linear, ease','steps(0, start)','cubic-bezier(2, 0, 1, 1)'])
  expect(()=>new api.KeyframeEffect(null,null,{easing})).toThrow(TypeError);
 for(const duration of ['100','-1','infinity'])expect(()=>new api.KeyframeEffect(null,null,{duration})).toThrow(TypeError);
 const sentinel={author:true};let caught;try{new api.KeyframeEffect(null,null,{easing:{toString(){throw sentinel;}}});}catch(error){caught=error;}
 expect(caught).toBe(sentinel);
});

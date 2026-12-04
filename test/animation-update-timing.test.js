import {test,expect} from 'bun:test';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

function setup(options={duration:100,fill:'both'}){
 let time=0,id=0,invalidations=0;const tasks=new Map(),events=[],element={isConnected:true},style={display:'block',opacity:.2};
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});api.initialize(globalThis);
 const animations=createCSSAnimations({now:()=>time,invalidate(){invalidations++;},dispatch(){},
  setTimer(fn,delay){tasks.set(++id,{fn,at:time+delay});return id;},clearTimer(id){tasks.delete(id);}});
 const effect=api.create(element,{opacity:[0,1]},options),animation={},binding=api.bind(animation,effect);
 animations.animate(element,null,null,animation,type=>events.push(type),binding);
 return {api,animation,effect,binding,tasks,events,element,animations,sample:()=>animations.sample(element,style).opacity,
  invalidations:()=>invalidations,setTime(value){time=value;},
  advance(delta){const end=time+delta;let count=0;for(;;){const next=[...tasks].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;if(++count>100)throw Error('timer loop');tasks.delete(next[0]);time=Math.max(time,next[1].at);next[1].fn();}time=end;},
  close(){animations.dispose();}};
}

test('updateTiming preserves paused time, private timing identity and keyframe caches',()=>{
 const s=setup();try{
  s.animation.pause();s.animation.currentTime=50;const timing=s.binding.timing,frames=s.binding.frames;
  expect(s.sample()).toBe(.5);s.effect.updateTiming({duration:200});
  expect(s.animation.currentTime).toBe(50);expect(s.animation.playState).toBe('paused');expect(s.sample()).toBe(.25);
  expect(s.binding.timing).toBe(timing);expect(s.binding.frames).toBe(frames);expect(timing.endTime).toBe(200);
  expect(s.tasks.size).toBe(0);const invalidations=s.invalidations();
  expect(s.effect.updateTiming()).toBeUndefined();s.effect.updateTiming(null);s.effect.updateTiming({duration:undefined,unknown:1});
  expect(s.invalidations()).toBe(invalidations);expect(s.effect.getTiming().duration).toBe(200);
 }finally{s.close();}
});

test('optional timing conversion is ordered, atomic and merges after reentrant author updates',()=>{
 const s=setup();try{
  const order=[],values={delay:1,direction:'normal',duration:200,easing:'linear',endDelay:2,fill:'both',iterationStart:0,iterations:2},input={};
  for(const name of Object.keys(values))Object.defineProperty(input,name,{get(){order.push(name);return values[name];}});
  Object.defineProperty(input,'unknown',{get(){throw Error('unknown getter');}});s.effect.updateTiming(input);
  expect(order).toEqual(['delay','direction','duration','easing','endDelay','fill','iterationStart','iterations']);
  const previous=s.effect.getTiming();
  for(const bad of [{duration:-1,fill:'none'},{delay:100,easing:'bad'},{duration:'100'},3,true,'duration']){
   expect(()=>s.effect.updateTiming(bad)).toThrow(TypeError);expect(s.effect.getTiming()).toEqual(previous);
  }
  s.effect.updateTiming({get delay(){s.effect.updateTiming({duration:300});return 4;}});
  expect(s.effect.getTiming().duration).toBe(300);expect(s.effect.getTiming().delay).toBe(4);
  expect(()=>s.effect.updateTiming({get duration(){s.effect.updateTiming({fill:'none'});return -1;}})).toThrow(TypeError);
  expect(s.effect.getTiming().fill).toBe('none');expect(s.effect.getTiming().duration).toBe(300);
  const marker={author:true};let caught;try{s.effect.updateTiming({get easing(){throw marker;}});}catch(error){caught=error;}
  expect(caught).toBe(marker);expect(s.effect.getTiming().duration).toBe(300);
 }finally{s.close();}
});

test('shortening preserves observed time and transient finish does not fire a stale event',async()=>{
 const s=setup();try{
  s.setTime(60);s.effect.updateTiming({duration:20});
  expect(s.animation.currentTime).toBe(60);expect(s.animation.playState).toBe('finished');expect(s.sample()).toBe(1);
  s.effect.updateTiming({duration:200});expect(s.animation.currentTime).toBe(60);expect(s.animation.playState).toBe('running');
  await Promise.resolve();s.advance(40);expect(s.events).toEqual([]);expect(s.animation.playState).toBe('running');
  s.advance(100);expect(s.events).toEqual(['finish']);expect(s.animation.currentTime).toBe(200);
 }finally{s.close();}
});

test('finished extension resumes the original timeline and retains already committed finish events',async()=>{
 const s=setup();try{
  s.animation.finish();s.effect.updateTiming({duration:200});
  expect(s.animation.currentTime).toBe(100);expect(s.animation.playState).toBe('running');s.advance(0);expect(s.events).toEqual(['finish']);
  s.advance(100);expect(s.animation.currentTime).toBe(200);expect(s.events).toEqual(['finish','finish']);
  s.advance(30);expect(s.animation.currentTime).toBe(200);s.effect.updateTiming({duration:400});
  expect(s.animation.currentTime).toBe(230);expect(s.animation.playState).toBe('running');expect(s.sample()).toBe(.575);
  s.effect.updateTiming({duration:0});expect(s.animation.currentTime).toBe(230);
  await Promise.resolve();s.advance(0);expect(s.events).toEqual(['finish','finish','finish']);
 }finally{s.close();}
});

test('timing updates restore finished fill, preserve idle state and cancel pending notifications on disposal',async()=>{
 const s=setup({duration:100});
 s.animation.finish();expect(s.sample()).toBe(.2);expect(s.animations.getAnimations(s.element)).toEqual([]);
 s.effect.updateTiming({fill:'forwards'});expect(s.sample()).toBe(1);expect(s.animation.playState).toBe('finished');
 s.animation.cancel();s.effect.updateTiming({duration:200});expect(s.animation.currentTime).toBeNull();expect(s.animation.playState).toBe('idle');
 expect(s.animations.getAnimations(s.element)).toEqual([]);expect(s.effect.getComputedTiming().localTime).toBeNull();s.close();
 const next=setup();next.setTime(60);next.effect.updateTiming({duration:20});next.close();await Promise.resolve();
 expect(next.tasks.size).toBe(0);expect(next.events).toEqual([]);
});

test('updating timing refreshes phase-derived flags and specified auto without changing paused currentTime',()=>{
 const s=setup();try{
  s.animation.pause();s.animation.currentTime=50;
  for(const [patch,progress,iteration]of [[{delay:100},0,0],[{delay:-50},1,0],[{delay:0,iterations:2,direction:'reverse'},.5,0],[{endDelay:-175},.5,0],[{duration:'auto',endDelay:0,direction:'normal'},1,1],[{iterations:Infinity},1,Infinity]]){
   s.effect.updateTiming(patch);const computed=s.effect.getComputedTiming();
   expect([computed.localTime,computed.progress,computed.currentIteration]).toEqual([50,progress,iteration]);
  }
  expect(s.effect.getTiming().duration).toBe('auto');expect(s.effect.getComputedTiming().duration).toBe(0);
 }finally{s.close();}
});

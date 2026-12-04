import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
function setup(){
 let time=0,next=0;const timers=new Map(),events=[],element={isConnected:true},prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}}),ready=createAnimationReadyInterface({global:()=>globalThis,queue});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next;},clearTimer(id){timers.delete(id);}});
 const create=(frames=[],options={duration:1000,fill:'both'})=>{
  const animation=Object.create(prototype),effect=effects.create(element,frames,options),binding=effects.bind(animation,effect);
  binding.playback=ready.bind(animation);engine.animate(element,null,null,animation,type=>events.push(type),binding);return {animation,effect};
 };
 const style={display:'block',opacity:.8,width:100,height:40};
 return {create,events,style,timerCount:()=>timers.size,reset:()=>engine.dispose(),targets:()=>engine.sampleTargets(),retained:()=>engine.canRetainSample(element,style),element,sample:()=>engine.sample(element,style),animations:()=>engine.getAnimations(element),time(value){time=value;},frame(value){time=value;queue.flush(time);},tasks(){for(const [id,job]of [...timers])if(job.at<=time){timers.delete(id);job.fn();}},close(){queue.dispose();engine.dispose();}};
}
test('zero-keyframe animation still resolves ready advances public time and delivers completion',async()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create(),promise=a.ready;expect(a.pending).toBe(true);expect(s.sample()).toBe(s.style);
  s.frame(20);expect(await promise).toBe(a);s.time(520);expect(s.sample()).toBe(s.style);
  expect([a.currentTime,effect.getComputedTiming().progress,a.playState,s.animations().length]).toEqual([500,.5,'running',1]);
  s.time(1020);s.tasks();expect([a.currentTime,a.playState,s.events]).toEqual([1000,'finished',[]]);await Promise.resolve();s.tasks();expect(s.events).toEqual(['finish']);expect(s.sample()).toBe(s.style);
 }finally{s.close();}
});
test('paused empty effects acquire and discard visual keyframes immediately at the same current time',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create();a.pause();a.currentTime=250;expect(s.sample()).toBe(s.style);
  effect.setKeyframes({opacity:[0,1]});expect(s.sample().opacity).toBe(.25);
  effect.setKeyframes([]);expect(s.sample()).toBe(s.style);expect([a.currentTime,a.playState]).toEqual([250,'paused']);
  effect.setKeyframes({opacity:[.2,.6]});expect(s.sample().opacity).toBeCloseTo(.3,12);
 }finally{s.close();}
});
test('empty and visual effects on the same target retain independent timing and sampling',()=>{
 const s=setup();try{
  const empty=s.create(),visual=s.create({opacity:[0,1]});s.frame(10);s.time(260);
  expect(s.animations()).toHaveLength(2);expect(s.sample().opacity).toBe(.25);expect(empty.animation.currentTime).toBe(250);
  empty.animation.cancel();expect(s.animations()).toEqual([visual.animation]);expect(s.sample().opacity).toBe(.25);
  visual.animation.cancel();expect(s.sample()).toBe(s.style);
 }finally{s.close();}
});
test('empty effects preserve finish extension pause and cancel lifecycle without visual sampling',async()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create();s.frame(10);a.finish();expect(s.sample()).toBe(s.style);
  effect.updateTiming({duration:2000});expect(a.playState).toBe('running');expect(a.currentTime).toBe(1000);
  s.time(110);a.pause();const pause=a.ready;s.frame(130);expect(await pause).toBe(a);expect(a.currentTime).toBe(1120);expect(s.sample()).toBe(s.style);
  a.cancel();expect([a.currentTime,a.playState,s.animations().length]).toEqual([null,'idle',0]);
 }finally{s.close();}
});

test('repopulating an older empty effect preserves its position below a later visual effect',()=>{
 const s=setup();try{
  const older=s.create(),later=s.create({opacity:[.6,.8]});s.frame(10);s.time(510);
  expect(s.sample().opacity).toBeCloseTo(.7,12);older.effect.setKeyframes({opacity:[0,.2]});
  expect(s.animations()).toEqual([older.animation,later.animation]);expect(s.sample().opacity).toBeCloseTo(.7,12);
  later.animation.cancel();expect(s.sample().opacity).toBeCloseTo(.1,12);
  older.effect.setKeyframes([]);expect(s.sample()).toBe(s.style);older.effect.setKeyframes({opacity:[.2,.6]});expect(s.sample().opacity).toBeCloseTo(.4,12);
 }finally{s.close();}
});
test('setKeyframes does not revive a canceled empty effect but explicit play registers its new frames',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create();a.cancel();effect.setKeyframes({opacity:[0,1]});
  expect(s.animations()).toEqual([]);expect(s.targets().size).toBe(0);expect(s.sample()).toBe(s.style);
  a.play();s.frame(10);s.time(260);expect(s.animations()).toEqual([a]);expect(s.targets().has(s.element)).toBe(true);expect(s.sample().opacity).toBe(.25);
 }finally{s.close();}
});
test('unfilled finished effects stay removed when frames change until timing extension reattaches them',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create([],{duration:1000,fill:'none'});s.frame(10);a.finish();
  effect.setKeyframes({opacity:[0,1]});expect(s.animations()).toEqual([]);expect(s.targets().size).toBe(0);expect(s.sample()).toBe(s.style);
  effect.updateTiming({duration:2000});expect(a.currentTime).toBe(1000);expect(a.playState).toBe('running');expect(s.animations()).toEqual([a]);expect(s.sample().opacity).toBe(.5);
 }finally{s.close();}
});
test('visual retention and target sets follow frame replacement without dropping the logical animation',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create();expect(s.animations()).toEqual([a]);expect(s.retained()).toBe(true);expect(s.targets().size).toBe(0);
  effect.setKeyframes({opacity:[0,1]});expect(s.retained()).toBe(false);expect(s.targets().has(s.element)).toBe(true);expect(s.animations()).toEqual([a]);
  effect.setKeyframes([]);expect(s.retained()).toBe(true);expect(s.targets().size).toBe(0);expect(s.animations()).toEqual([a]);
 }finally{s.close();}
});

test('empty infinite effects retain reachable target identity without a visual polling timer',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create([],{duration:Infinity,fill:'both'});s.frame(20);
  expect(s.sample()).toBe(s.style);expect(s.timerCount()).toBe(0);s.element.isConnected=false;s.time(120);
  expect(a.currentTime).toBe(100);expect(s.animations()).toEqual([a]);expect(s.sample()).toBe(s.style);expect(s.timerCount()).toBe(0);
  s.element.isConnected=true;effect.setKeyframes({opacity:[0,1]});expect(s.targets().has(s.element)).toBe(true);expect(s.sample().opacity).toBe(0);
  s.reset();expect(s.animations()).toEqual([]);expect(s.targets().size).toBe(0);expect(s.timerCount()).toBe(0);
 }finally{s.close();}
});

// Author conversion may change the current private frames/attachment before
// the outer replacement commits. Compare membership only after conversion.
test('visual membership uses the latest frame list after reentrant author conversion',()=>{
 const s=setup();try{
  const {animation:a,effect}=s.create({opacity:[.4,.8]});a.pause();a.currentTime=250;
  effect.setKeyframes({get opacity(){effect.setKeyframes([]);return [0,1];}});
  expect(s.animations()).toEqual([a]);expect(s.targets().has(s.element)).toBe(true);expect(s.sample().opacity).toBe(.25);
  effect.setKeyframes({get opacity(){a.cancel();return [.2,.6];}});
  expect(s.animations()).toEqual([]);expect(s.targets().size).toBe(0);expect(s.sample()).toBe(s.style);
  a.play();s.frame(10);s.time(260);expect(s.sample().opacity).toBeCloseTo(.3,12);
 }finally{s.close();}
});

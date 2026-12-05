import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
test('inactive timelines never schedule visual polling after a timing mutation',()=>{
 let next=0,wakes=0;const timers=new Map(),target={isConnected:true},prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wakes++},cancelFrame(){}}),ready=createAnimationReadyInterface({global:()=>globalThis,queue});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>100,invalidate(){},setTimer(fn,delay){timers.set(++next,{fn,delay});return next},clearTimer:id=>timers.delete(id)});
 try{const animation=Object.create(prototype),effect=effects.create(target,{opacity:[0,1]},1000),binding=effects.bind(animation,effect);binding.playback=ready.bind(animation);binding.initiallyIdle=true;binding.timelineNow=()=>null;
 engine.animate(target,null,null,animation,()=>{},binding);animation.play();expect(wakes).toBe(0);animation.startTime=50;
 effect.updateTiming({duration:2000});expect(animation.currentTime).toBeNull();expect(animation.pending).toBe(false);
 expect(engine.sample(target,{display:'block',opacity:.25}).opacity).toBe(.25);expect(timers.size).toBe(0);
 }finally{queue.dispose();engine.dispose()}
});

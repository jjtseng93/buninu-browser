import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
function fixture({target={isConnected:true},idle=true}={}){
 let time=0,next=0,wakes=0,invalidations=0;const timers=new Map(),events=[],prototype={};
 const queue=createAnimationReadyQueue({requestFrame(){wakes++},cancelFrame(){}});
 const ready=createAnimationReadyInterface({global:()=>globalThis,queue});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){invalidations++},setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next},clearTimer:id=>timers.delete(id)});
 const animation=Object.create(prototype),effect=effects.create(target,{opacity:[0,1]},{duration:1000,fill:'both'}),prepared=effects.bind(animation,effect);prepared.playback=ready.bind(animation);prepared.initiallyIdle=idle;
 engine.animate(target,null,null,animation,type=>events.push(type),prepared);
 return {animation,effect,events,counts:()=>({timers:timers.size,wakes,invalidations}),animations:()=>engine.getAnimations(target),frame(t){time=t;queue.flush(t)},advance(t){time=t;for(const[id,job]of [...timers])if(job.at<=time){timers.delete(id);job.fn()}},close(){queue.dispose();engine.dispose()}};
}
test('initial idle has unresolved times and creates no pending operation, timer or visual work',async()=>{
 const s=fixture();try{const a=s.animation;expect([a.currentTime,a.startTime,a.playState,a.pending]).toEqual([null,null,'idle',false]);expect(s.counts()).toEqual({timers:0,wakes:0,invalidations:0});expect(s.animations()).toEqual([]);expect(await a.ready).toBe(a);let done=false;a.finished.then(()=>done=true);await Promise.resolve();expect(done).toBe(false);a.cancel();expect(s.events).toEqual([]);expect(s.counts()).toEqual({timers:0,wakes:0,invalidations:0});}finally{s.close()}
});
test('mutating an idle effect or rate keeps its time unresolved without rendering',()=>{
 const s=fixture();try{const a=s.animation;s.effect.setKeyframes({opacity:[1,0]});s.effect.updateTiming({duration:2000});a.playbackRate=2;a.updatePlaybackRate(3);expect([a.currentTime,a.startTime,a.playState,a.pending,a.playbackRate]).toEqual([null,null,'idle',false,3]);expect(s.counts()).toEqual({timers:0,wakes:0,invalidations:0});}finally{s.close()}
});
test('play activates an initially idle effect only when explicitly requested',()=>{
 const s=fixture();try{const a=s.animation;a.play();expect([a.currentTime,a.playState,a.pending]).toEqual([0,'running',true]);expect(s.animations()).toEqual([a]);s.frame(20);s.advance(120);expect([a.currentTime,a.startTime,a.pending]).toEqual([100,20,false]);}finally{s.close()}
});
test('null target effects pause, seek and finish with timing but no visual invalidation',async()=>{
 const s=fixture({target:null});try{const a=s.animation;a.pause();expect(s.effect.getComputedTiming().progress).toBe(0);a.currentTime=500;expect(s.effect.getComputedTiming().progress).toBe(.5);a.finish();expect(s.effect.getComputedTiming().progress).toBe(1);expect(await a.finished).toBe(a);s.advance(0);expect(s.events).toEqual(['finish']);expect(s.counts().invalidations).toBe(0);expect(s.animations()).toEqual([]);}finally{s.close()}
});
test('null target playback completes naturally without entering the visual scheduler',async()=>{
 const s=fixture({target:null});try{const a=s.animation;a.play();s.frame(10);s.advance(1010);expect(a.playState).toBe('finished');expect(await a.finished).toBe(a);s.advance(1010);expect(s.events).toEqual(['finish']);expect(s.counts().invalidations).toBe(0);expect(s.animations()).toEqual([]);}finally{s.close()}
});

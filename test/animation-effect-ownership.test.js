import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
function fixture(){
 let time=0,next=0;const timers=new Map(),events=[],invalidated=[];
 const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}}),prototype={};
 const ready=createAnimationReadyInterface({global:()=>globalThis,queue});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);effects.installAnimationPrototype(prototype);
 const engine=createCSSAnimations({now:()=>time,invalidate:el=>invalidated.push(el),setTimer(fn,delay){timers.set(++next,{fn,at:time+delay});return next},clearTimer:id=>timers.delete(id)});
 const makeEffect=(target=null,duration=1000)=>effects.create(target,{opacity:[0,1]},{duration,fill:'both'});
 const create=effect=>{const a=Object.create(prototype),binding=effects.bind(a,effect);binding.playback=ready.bind(a);binding.initiallyIdle=true;engine.animate(effect===null?null:effects.record(effect).target,null,null,a,type=>events.push({a,type}),binding);return a};
 return {create,makeEffect,effects,engine,prototype,events,invalidated,frame(t){time=t;queue.flush(t)},time(t){time=t},close(){queue.dispose();engine.dispose()}};
}
test('transferring an effect detaches the old animation without canceling it',()=>{
 const s=fixture();try{const target={isConnected:true},effect=s.makeEffect(target),a=s.create(effect);a.play();const b=s.create(effect);
 expect(a.effect).toBeNull();expect(a.playState).toBe('finished');expect(a.pending).toBe(true);expect(a.currentTime).toBe(0);
 expect(b.effect).toBe(effect);expect(b.playState).toBe('idle');expect(effect.getComputedTiming().localTime).toBeNull();expect(s.events).toEqual([]);
 b.play();s.frame(10);s.time(110);expect(effect.getComputedTiming().localTime).toBe(100);expect(s.engine.getAnimations(target)).toEqual([b]);
 }finally{s.close()}
});
test('effect replacement preserves playback time and migrates visual target registration',()=>{
 const s=fixture();try{const one={isConnected:true},two={isConnected:true},old=s.makeEffect(one),next=s.makeEffect(two,2000),a=s.create(old);a.play();s.frame(10);s.time(110);a.effect=next;
 expect([a.currentTime,a.playState,a.startTime]).toEqual([100,'running',10]);expect(s.engine.getAnimations(one)).toEqual([]);expect(s.engine.getAnimations(two)).toEqual([a]);expect(old.getComputedTiming().localTime).toBeNull();expect(next.getComputedTiming().localTime).toBe(100);
 old.updateTiming({duration:1});old.setKeyframes({opacity:[1,0]});expect(a.playState).toBe('running');expect(a.effect).toBe(next);
 a.effect=null;expect(a.effect).toBeNull();expect(a.playState).toBe('finished');expect(s.engine.getAnimations(two)).toEqual([]);
 }finally{s.close()}
});
test('null effects are branded idle animations and invalid replacements leave ownership intact',()=>{
 const s=fixture();try{const a=s.create(null),effect=s.makeEffect(),b=s.create(effect);expect(a.effect).toBeNull();expect(a.playState).toBe('idle');
 expect(()=>{a.effect={}}).toThrow(TypeError);expect(a.effect).toBeNull();expect(b.effect).toBe(effect);
 a.effect=effect;expect(b.effect).toBeNull();expect(a.effect).toBe(effect);const count=s.invalidated.length;a.effect=effect;expect(s.invalidated.length).toBe(count);
 a.effect=undefined;expect(a.effect).toBeNull();expect(effect.getComputedTiming().localTime).toBeNull();
 }finally{s.close()}
});
test('borrowed effect accessors recognize foreign factory animations and reject forged receivers',()=>{
 const a=fixture(),b=fixture();try{const effect=a.makeEffect(),first=a.create(effect),second=b.create(null),d=Object.getOwnPropertyDescriptor(a.prototype,'effect');
 d.set.call(second,effect);expect(first.effect).toBeNull();expect(d.get.call(second)).toBe(effect);
 expect(()=>d.set.call({},effect)).toThrow(TypeError);expect(()=>d.get.call({})).toThrow(TypeError);expect(second.effect).toBe(effect);
 }finally{a.close();b.close()}
});
test('an effect transferred from reverse playback uses its new owner playback direction',()=>{
 const s=fixture();try{const effect=s.effects.create(null,{opacity:[0,1]},{duration:1000,fill:'forwards'}),a=s.create(effect);a.play();s.frame(10);a.playbackRate=-1;
 const b=s.create(effect);b.pause();expect(effect.getComputedTiming().progress).toBe(0);expect(b.playbackRate).toBe(1);
 }finally{s.close()}
});

import {normalizeKeyframes} from './keyframe-values.js';
import {normalizeEffectTiming,readEffectTiming,convertTimingUpdate} from './animation-effect-timing.js';
import {encodingString} from './encoding-string.js';

// Genuine effect brands survive same-origin realm boundaries without exposing
// the sampler, its declaration Maps, or callback capabilities to page script.
const records=new WeakMap();

export function createKeyframeEffectInterface({global,unwrap,number=Number}) {
  let intrinsics;
  const error=message=>new (intrinsics?.TypeError??global().TypeError)(message);
  const string=value=>encodingString(value,(_name,message)=>error(message));
  const state=value=>{const record=records.get(value);if(!record)throw error('Illegal invocation');return record;};
  const snapshot=values=>{
    const copy=Object.create(intrinsics?.ObjectPrototype??global().Object.prototype);
    for(const [name,value]of Object.entries(values))Object.defineProperty(copy,name,{value,writable:true,enumerable:true,configurable:true});
    return copy;
  };
  const specified=timing=>({delay:timing.delay,direction:timing.direction,duration:timing.specifiedDuration,
    easing:timing.easing,endDelay:timing.endDelay,fill:timing.fill,iterationStart:timing.iterationStart,iterations:timing.iterations});
  function AnimationEffect(){throw error('Illegal constructor');}
  const timingMembers={
    getTiming(){return snapshot(specified(state(this).timing));},
    getComputedTiming(){
      const record=state(this),timing=record.timing;
      const {localTime,progress,currentIteration}=readEffectTiming(timing,record.currentTime?.()??null);
      return snapshot({...specified(timing),duration:timing.duration,fill:timing.fill==='auto'?'none':timing.fill,
        activeDuration:timing.activeDuration,endTime:timing.endTime,localTime,progress,currentIteration});
    },
    updateTiming(options={}) {
      const record=state(this),patch=convertTimingUpdate(options,error,number,string);
      // Conversion may have reentered updateTiming. Merge into the current
      // specified state, not a stale snapshot taken before author getters ran.
      const current=specified(record.timing),next=normalizeEffectTiming({...current,...patch},error,number,string);
      if(Object.keys(current).every(name=>Object.is(current[name],name==='duration'?next.specifiedDuration:next[name])))return;
      // Keep the private object identity used by the sampler and deadline
      // closures. No author code can observe a partially updated dictionary.
      Object.assign(record.timing,next);record.timingChanged?.();
    },
  };
  for(const [name,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(timingMembers)))
    Object.defineProperty(AnimationEffect.prototype,name,{...descriptor,enumerable:true});
  Object.defineProperty(AnimationEffect,'prototype',{writable:false});
  Object.defineProperty(AnimationEffect.prototype,Symbol.toStringTag,{value:'AnimationEffect',configurable:true});
  function initializeEffect(value,target,keyframes,options) {
    const timing=normalizeEffectTiming(options,error,number,string);
    const frames=normalizeKeyframes(keyframes,error);
    records.set(value,{target,timing,frames,changed:null});return value;
  }
  function KeyframeEffect(target,keyframes,options={}) {
    if(!new.target)throw error("Constructor KeyframeEffect requires 'new'");
    if(arguments.length<2)throw error('KeyframeEffect requires a target and keyframes');
    const element=target===null?null:unwrap(target);
    if(target!==null&&element?.nodeType!==1)throw error('KeyframeEffect target must be an Element or null');
    initializeEffect(this,element,keyframes,options);
  }
  Object.setPrototypeOf(KeyframeEffect,AnimationEffect);
  Object.setPrototypeOf(KeyframeEffect.prototype,AnimationEffect.prototype);
  const members={
    getKeyframes() {
      const {frames}=state(this),page=intrinsics??global(),result=new page.Array();
      for(const frame of frames) {
        const copy=Object.create(page.ObjectPrototype??page.Object.prototype);
        for(const [name,value]of frame.values)Object.defineProperty(copy,name,{value,writable:true,enumerable:true,configurable:true});
        for(const [name,value]of Object.entries({offset:frame.specifiedOffset,computedOffset:frame.offset,easing:frame.easing,composite:frame.composite}))
          Object.defineProperty(copy,name,{value,writable:true,enumerable:true,configurable:true});
        Object.defineProperty(result,result.length,{value:copy,writable:true,enumerable:true,configurable:true});
      }
      return result;
    },
    setKeyframes(keyframes) {
      const record=state(this);
      if(!arguments.length)throw error('setKeyframes requires keyframes');
      // All author getters, iterators and conversions finish before publishing
      // any state. A failed outer conversion never rolls back an author's
      // successful reentrant setKeyframes() call.
      const frames=normalizeKeyframes(keyframes,error);
      record.frames=frames;record.changed?.(frames);
    },
  };
  for(const [name,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(members)))
    Object.defineProperty(KeyframeEffect.prototype,name,{...descriptor,enumerable:true});
  Object.defineProperty(KeyframeEffect,'prototype',{writable:false});
  Object.defineProperty(KeyframeEffect.prototype,Symbol.toStringTag,{value:'KeyframeEffect',configurable:true});
  const animationEffects=new WeakMap();
  const effectGetter=function(){const effect=animationEffects.get(this);if(!effect)throw error('Illegal invocation');return effect;};
  Object.defineProperty(effectGetter,'name',{value:'get effect',configurable:true});
  return {
    AnimationEffect,KeyframeEffect,
    create(target,keyframes,options){return initializeEffect(Object.create(KeyframeEffect.prototype),target,keyframes,options);},
    bind(animation,effect) {
      const record=state(effect);animationEffects.set(animation,effect);
      // Host-only, one-time bridge. Sampling keeps direct frames/timing access;
      // explicit effect mutations alone notify these invalidation callbacks.
      return {frames:record.frames,timing:record.timing,attach:(changed,currentTime,timingChanged)=>{record.changed=changed;record.currentTime=currentTime;record.timingChanged=timingChanged;}};
    },
    installAnimationPrototype(prototype){Object.defineProperty(prototype,'effect',{get:effectGetter,enumerable:true,configurable:true});},
    initialize(page) {
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,Array:page.Array,ObjectPrototype:page.Object.prototype};
      Object.setPrototypeOf(AnimationEffect,page.Function.prototype);
      Object.setPrototypeOf(AnimationEffect.prototype,page.Object.prototype);
      for(const fn of [effectGetter,...Object.values(members),...Object.values(timingMembers)])Object.setPrototypeOf(fn,page.Function.prototype);
    },
  };
}

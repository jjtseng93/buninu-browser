import {normalizeKeyframes} from './keyframe-values.js';
import {normalizeEffectTiming} from './animation-effect-timing.js';
import {encodingString} from './encoding-string.js';

// Genuine effect brands survive same-origin realm boundaries without exposing
// the sampler, its declaration Maps, or callback capabilities to page script.
const records=new WeakMap();

export function createKeyframeEffectInterface({global,unwrap,number=Number}) {
  let intrinsics;
  const error=message=>new (intrinsics?.TypeError??global().TypeError)(message);
  const string=value=>encodingString(value,(_name,message)=>error(message));
  const state=value=>{const record=records.get(value);if(!record)throw error('Illegal invocation');return record;};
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
    KeyframeEffect,
    create(target,keyframes,options){return initializeEffect(Object.create(KeyframeEffect.prototype),target,keyframes,options);},
    bind(animation,effect) {
      const record=state(effect);animationEffects.set(animation,effect);
      // Host-only, one-time bridge. Sampling continues to read effect.frames
      // directly; only replacing keyframes invokes this invalidation callback.
      return {frames:record.frames,timing:record.timing,attach:changed=>{record.changed=changed;}};
    },
    installAnimationPrototype(prototype){Object.defineProperty(prototype,'effect',{get:effectGetter,enumerable:true,configurable:true});},
    initialize(page) {
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,Array:page.Array,ObjectPrototype:page.Object.prototype};
      Object.setPrototypeOf(KeyframeEffect,page.Function.prototype);
      Object.setPrototypeOf(KeyframeEffect.prototype,page.Object.prototype);
      for(const fn of [effectGetter,...Object.values(members)])Object.setPrototypeOf(fn,page.Function.prototype);
    },
  };
}

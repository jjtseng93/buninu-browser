import {normalizeSelectorPseudos} from '../happy-dom/selector-pseudo-tokens.js';
import {normalizeKeyframes} from './keyframe-values.js';
import {normalizeEffectTiming,readEffectTiming,convertTimingUpdate} from './animation-effect-timing.js';
import {encodingString} from './encoding-string.js';

// Genuine effect brands survive same-origin realm boundaries without exposing
// the sampler, its declaration Maps, or callback capabilities to page script.
const records=new WeakMap();
const animationRecords=new WeakMap();
const simplePseudos=new Set(['before','after','first-letter','first-line','backdrop','marker','placeholder','selection','file-selector-button','details-content','grammar-error','spelling-error','target-text','view-transition']);


export function createKeyframeEffectInterface({global,unwrap,wrap=value=>value,number=Number}) {
  let intrinsics;
  const error=message=>new (intrinsics?.TypeError??global().TypeError)(message);
  const string=value=>encodingString(value,(_name,message)=>error(message));
  const pseudoSelector=value=>{
    if(value==null)return null;
    const text=string(value),normalized=normalizeSelectorPseudos(text),match=/^(:{1,2})([a-z-]+)$/.exec(normalized);
    if(!match||!simplePseudos.has(match[2])||match[1]===':'&&!['before','after','first-line','first-letter'].includes(match[2]))
      throw new (intrinsics?.DOMException??global().DOMException)('Invalid pseudo-element selector','SyntaxError');
    return text.startsWith('::')?text.toLowerCase():'::'+text.slice(1).toLowerCase();
  };
  const state=value=>{const record=records.get(value);if(!record)throw error('Illegal invocation');return record;};
  const current=value=>{const record=state(value);record.owner?.playback?.flushStyle?.();return record;};
  const snapshot=values=>{
    const copy=Object.create(intrinsics?.ObjectPrototype??global().Object.prototype);
    for(const [name,value]of Object.entries(values))Object.defineProperty(copy,name,{value,writable:true,enumerable:true,configurable:true});
    return copy;
  };
  const specified=timing=>({delay:timing.delay,direction:timing.direction,duration:timing.specifiedDuration,
    easing:timing.easing,endDelay:timing.endDelay,fill:timing.fill,iterationStart:timing.iterationStart,iterations:timing.iterations});
  function AnimationEffect(){throw error('Illegal constructor');}
  const timingMembers={
    getTiming(){return snapshot(specified(current(this).timing));},
    getComputedTiming(){
      const record=current(this),owner=record.owner?.playback;
      const timing=owner?.progress?owner.effect.timing:record.timing;
      const {localTime,progress,currentIteration}=readEffectTiming(timing,record.currentTime?.()??null);
      const expose=value=>owner?.progress&&value!==null?owner.progress.unit(value):value;
      return snapshot({...specified(record.timing),duration:expose(timing.duration),fill:timing.fill==='auto'?'none':timing.fill,
        activeDuration:expose(timing.activeDuration),endTime:expose(timing.endTime),localTime:expose(localTime),progress,currentIteration});
    },
    updateTiming(options={}) {
      const record=state(this),patch=convertTimingUpdate(options,error,number,string);
      // Conversion may have reentered updateTiming. Merge into the current
      // specified state, not a stale snapshot taken before author getters ran.
      const current=specified(record.timing),next=normalizeEffectTiming({...current,...patch},error,number,string);
      if(record.owner?.playback?.progress&&next.iterations===Infinity)throw error('Infinite iterations on a progress-based timeline');
      // Once script explicitly supplies a field, a later CSS declaration
      // can still update every other field. Invalid updates change nothing.
      if(record.owner?.cssAnimation)for(const name of Object.keys(patch))
        (record.timingOverrides??=new Set()).add(name);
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
  function mode(value,iteration=false) {
    const result=string(value);
    if(result!=='replace'&&result!=='accumulate'&&(iteration||result!=='add'))throw error('Invalid composite operation');
    return result;
  }
  // Normalized stops are immutable. Changing effect options gives the track
  // caches a new key without rewriting authored 'auto' keyframes.
  function setFrames(record,frames) {
    if(record.composite!=='replace'||record.iterationComposite!=='replace'){
      frames.effectComposite=record.composite;
      frames.accumulateIterations=record.iterationComposite==='accumulate';
    }
    record.frames=frames;
    record.changed?.(frames);
  }
  function setMode(record,name,value) {
    if(record[name]===value)return;
    record[name]=value;
    setFrames(record,record.frames.slice());
  }
  function initializeEffect(value,target,keyframes,options,readAnimationOptions) {
    const timing=normalizeEffectTiming(options,error,number,string);
    const c=options?.composite,composite=c===undefined?'replace':mode(c);
    const i=options?.iterationComposite,iterationComposite=i===undefined?'replace':mode(i,true);
    const pseudo=pseudoSelector(options?.pseudoElement);
    const animationOptions=readAnimationOptions?.(options);
    const frames=normalizeKeyframes(keyframes,error);
    const record={target,pseudo,timing,composite,iterationComposite,changed:null,wrap};
    setFrames(record,frames);
    if(animationOptions)record.animationOptions=animationOptions;
    records.set(value,record);return value;
  }
  function KeyframeEffect(target,keyframes,options={}) {
    if(!new.target)throw error("Constructor KeyframeEffect requires 'new'");
    if(arguments.length===1){
      const source=state(target);
      const {target:element,pseudo,timing,frames,composite,iterationComposite}=source;
      const copy={target:element,pseudo,timing:{...timing,playbackBackwards:false},composite,iterationComposite,changed:null,wrap};
      setFrames(copy,frames.slice());
      records.set(this,copy);return;
    }
    if(arguments.length<2)throw error('KeyframeEffect requires a target and keyframes');
    const element=target===null?null:unwrap(target);
    if(target!==null&&element?.nodeType!==1)throw error('KeyframeEffect target must be an Element or null');
    initializeEffect(this,element,keyframes,options);
  }
  Object.setPrototypeOf(KeyframeEffect,AnimationEffect);
  Object.setPrototypeOf(KeyframeEffect.prototype,AnimationEffect.prototype);
  const members={
    get composite(){return current(this).composite;},
    set composite(value){setMode(state(this),'composite',mode(value));},
    get iterationComposite(){return state(this).iterationComposite;},
    set iterationComposite(value){setMode(state(this),'iterationComposite',mode(value,true));},
    get target(){const record=state(this);return record.target===null?null:record.wrap(record.target);},
    set target(value){
      const record=state(this),target=value==null?null:unwrap(value);
      if(value!=null&&target?.nodeType!==1)throw error('KeyframeEffect target must be an Element or null');
      if(record.target===target)return;
      record.target=target;
      // Reuse ownership migration without restarting or transferring the
      // animation. An unowned effect has no visual work to invalidate.
      record.owner?.replaced?.(record.frames,record.timing,target,record.pseudo);
    },
    get pseudoElement(){return state(this).pseudo;},
    set pseudoElement(value){
      const record=state(this),pseudo=pseudoSelector(value);
      if(record.pseudo===pseudo)return;
      record.pseudo=pseudo;
      record.owner?.replaced?.(record.frames,record.timing,record.target,pseudo);
    },
    getKeyframes() {
      const {frames}=current(this),page=intrinsics??global(),result=new page.Array();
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
      setFrames(record,frames);
    },
  };
  for(const [name,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(members)))
    Object.defineProperty(KeyframeEffect.prototype,name,{...descriptor,enumerable:true});
  Object.defineProperty(KeyframeEffect,'prototype',{writable:false});
  Object.defineProperty(KeyframeEffect.prototype,Symbol.toStringTag,{value:'KeyframeEffect',configurable:true});
  const animationState=value=>{const record=animationRecords.get(value);if(!record)throw error('Illegal invocation');return record;};
  function assignEffect(binding,effect){
    // Validate the new brand before detaching anything. No authored getter is
    // involved in inspecting an effect's private record.
    const record=effect===null?null:state(effect);
    if(binding.effect===effect)return;
    if(record?.owner&&record.owner!==binding)assignEffect(record.owner,null);
    const previous=binding.record;
    if(previous?.owner===binding){previous.owner=null;previous.changed=null;previous.currentTime=null;previous.timingChanged=null;}
    binding.effect=effect;binding.record=record;
    if(record){record.owner=binding;record.changed=binding.changed;record.currentTime=binding.currentTime;record.timingChanged=binding.timingChanged;}
    binding.frames=record?.frames??[];binding.timing=record?.timing??normalizeEffectTiming({});
    binding.replaced?.(binding.frames,binding.timing,record?.target??null,record?.pseudo??null);
  }
  class EffectBinding {
    constructor(){this.effect=null;this.record=null;this.changed=null;this.currentTime=null;this.timingChanged=null;this.replaced=null;this.frames=[];this.timing=null;}
    attach(changed,currentTime,timingChanged,replaced){
      this.changed=changed;this.currentTime=currentTime;this.timingChanged=timingChanged;this.replaced=replaced;
      if(this.record){this.record.changed=changed;this.record.currentTime=currentTime;this.record.timingChanged=timingChanged;}
    }
  }
  const effectGetter=function(){return animationState(this).effect;};
  const effectSetter=function(value){assignEffect(animationState(this),value==null?null:value);};
  Object.defineProperty(effectGetter,'name',{value:'get effect',configurable:true});
  Object.defineProperty(effectSetter,'name',{value:'set effect',configurable:true});
  return {
    AnimationEffect,KeyframeEffect,
    create(target,keyframes,options){return initializeEffect(Object.create(KeyframeEffect.prototype),target,keyframes,options);},
    createForAnimation(target,keyframes,options,readOptions){return initializeEffect(Object.create(KeyframeEffect.prototype),target,keyframes,options,readOptions);},
    record(value){return state(value);},
    bind(animation,effect) {
      if(effect!==null)state(effect);
      const binding=new EffectBinding();
      animationRecords.set(animation,binding);assignEffect(binding,effect);
      binding.timing??=normalizeEffectTiming({});
      // Reuse the owner record as the host-only sampler bridge. No additional
      // per-animation wrapper or attach closure is needed.
      return binding;
    },
    installAnimationPrototype(prototype){Object.defineProperty(prototype,'effect',{get:effectGetter,set:effectSetter,enumerable:true,configurable:true});},
    initialize(page) {
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,DOMException:page.DOMException,Array:page.Array,ObjectPrototype:page.Object.prototype};
      Object.setPrototypeOf(AnimationEffect,page.Function.prototype);
      Object.setPrototypeOf(AnimationEffect.prototype,page.Object.prototype);
      for(const fn of [effectGetter,effectSetter])Object.setPrototypeOf(fn,page.Function.prototype);
      for(const group of [members,timingMembers])for(const d of Object.values(Object.getOwnPropertyDescriptors(group)))
        for(const fn of [d.value,d.get,d.set])if(fn)Object.setPrototypeOf(fn,page.Function.prototype);
    },
  };
}

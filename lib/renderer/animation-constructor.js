import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
// Public construction shares the same engine and playback capabilities as
// Element.animate. These records are not exposed to page code.
const inactiveClock=()=>null;
const playbackMembers = new WeakMap();
export function createAnimationInterface({global,EventTarget,effects,timelines,ready,start}){
 let intrinsics;
 const transitionNames=new WeakMap(),animationNames=new WeakMap();
 const fail=message=>{throw new intrinsics.TypeError(message)};
 function setTimeline(value){
  const timeline=value==null?null:value;
  const record=timeline===null?null:timelines.record(timeline);
  if(timeline===this.timeline)return;
  this.control('timeline',{timeline,progress:record?.progress?record:null,timeOrigin:record?.timeOrigin??0,
   clock:timeline===timelines.defaultTimeline?null:record?.clock??inactiveClock});
 }
 function create(effect,timeline,newTarget,initiallyIdle,options){
  const record=effect===null?null:effects.record(effect);
  const clock=timeline===null?null:timelines.record(timeline);
  // Validate both interfaces before transferring an effect from its owner.
  const animation=Reflect.construct(EventTarget,[],newTarget);
  const prepared=effects.bind(animation,effect);
  if(options?.transition){
   prepared.transition=options.transition;
   transitionNames.set(animation,options.transition.name);
  }
  if(options?.cssAnimation){
   prepared.cssAnimation=options.cssAnimation;
   animationNames.set(animation,options.cssAnimation.config.name);
  }
  prepared.playback=ready.bind(animation,clock?.timeOrigin??0);
  if(options?.cssAnimation)prepared.playback.documentTime=timelines.record(timelines.defaultTimeline).relative;
  if(options?.id)prepared.playback.id=options.id;
  if(options?.rangeStart)prepared.playback.rangeStart=options.rangeStart;
  if(options?.rangeEnd)prepared.playback.rangeEnd=options.rangeEnd;
  prepared.playback.ranges=timelines;
  if(clock?.progress)prepared.playback.progress=clock;
  prepared.playback.timeline=timeline;
  prepared.playback.setTimeline=setTimeline;
  prepared.bindPlaybackMembers = members => playbackMembers.set(animation, members);
  prepared.initiallyIdle=initiallyIdle;
  if(timeline!==timelines.defaultTimeline)prepared.timelineNow=clock?.clock??inactiveClock;
  start(animation,record?.target??null,prepared);
  return animation;
 }
 function Animation(effect=null,timeline=undefined){
  if(!new.target)fail("Constructor Animation requires 'new'");
  return create(effect==null?null:effect,timeline===undefined?timelines.defaultTimeline:timeline,new.target,true);
 }
 Object.setPrototypeOf(Animation,EventTarget);
 Object.setPrototypeOf(Animation.prototype,EventTarget.prototype);
 function members(receiver) {
  return playbackMembers.get(receiver) ?? fail('Illegal invocation');
 }
 Object.defineProperties(Animation.prototype, {
  currentTime:{enumerable:true, configurable:true, get(){ return members(this).currentTime; },
   set(value){ members(this).currentTime = value; }},
  playState:{enumerable:true, configurable:true, get(){ return members(this).playState; }},
 });
 for (const name of ['pause','play','finish','cancel']) {
  const method = { [name]() { return members(this)[name](); } }[name];
  Object.defineProperty(Animation.prototype,name,{value:method,writable:true,enumerable:true,configurable:true});
 }
 Object.defineProperty(Animation,'prototype',{writable:false});
 Object.defineProperty(Animation.prototype,Symbol.toStringTag,{value:'Animation',configurable:true});
 class CSSTransition extends Animation {
  constructor(){fail('Illegal constructor')}
  get transitionProperty(){return transitionNames.get(this)??fail('Illegal invocation')}
 }
 Object.defineProperty(CSSTransition.prototype,'transitionProperty',{enumerable:true});
 Object.defineProperty(CSSTransition.prototype,Symbol.toStringTag,{value:'CSSTransition',configurable:true});
 class CSSAnimation extends Animation {
  constructor(){fail('Illegal constructor')}
  get animationName(){return animationNames.get(this)??fail('Illegal invocation')}
 }
 Object.defineProperty(CSSAnimation.prototype,'animationName',{enumerable:true});
 Object.defineProperty(CSSAnimation.prototype,Symbol.toStringTag,{value:'CSSAnimation',configurable:true});
 return {Animation,CSSTransition,CSSAnimation,
  stylesheet(element,transition,keyframes,options){
   if(options){
    const effect=effects.create(element,[],options);
    effects.record(effect).frames=keyframes;
    transition.documentTimeline=timelines.defaultTimeline;
    const attachment=transition.attachment;
    const timeline=attachment?.timeline!==undefined?attachment.timeline:
      transition.config.timeline==='none'?null:transition.documentTimeline;
    return create(effect,timeline,CSSAnimation,false,{cssAnimation:transition,
      rangeStart:attachment?.rangeStart,rangeEnd:attachment?.rangeEnd});
   }
   const {duration,delay,easing}=transition;
   const effect=effects.create(element,keyframes,{duration,delay,easing,fill:'backwards'});
   return create(effect,timelines.defaultTimeline,CSSTransition,false,{transition});
  },
  durationOption(value){return geometryNumber(value,fail);},
  readOptions(options){
   const rawId=options.id;
   const id=rawId===undefined?'':encodingString(rawId,(name,message)=>new intrinsics.TypeError(message));
   const end=options.rangeEnd,start=options.rangeStart;
   const rangeEnd=end===undefined?null:timelines.parseRange(end,true);
   const rangeStart=start===undefined?null:timelines.parseRange(start,false);
   const rawTimeline=options.timeline;
   const timeline=rawTimeline===undefined?timelines.defaultTimeline:rawTimeline;
   if(timeline!==null)timelines.record(timeline);
   return id||rangeStart||rangeEnd||timeline!==timelines.defaultTimeline?{id,timeline,rangeStart,rangeEnd}:null;
  },
  animate(effect){const options=effects.record(effect).animationOptions,timeline=options?options.timeline:timelines.defaultTimeline;return create(effect,timeline,Animation,timeline===null,options)},
  initialize(page=global()){if(intrinsics)return;intrinsics={TypeError:page.TypeError}},
 };
}

import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
// Public construction shares the same engine and playback capabilities as
// Element.animate. These records are not exposed to page code.
const inactiveClock=()=>null;
const playbackMembers = new WeakMap();
export function createAnimationInterface({global,EventTarget,effects,timelines,ready,start}){
 let intrinsics;
 const fail=message=>{throw new intrinsics.TypeError(message)};
 function setTimeline(value){
  const timeline=value==null?null:value;
  const record=timeline===null?null:timelines.record(timeline);
  if(timeline===this.timeline)return;
  this.control('timeline',{timeline,timeOrigin:record?.timeOrigin??0,
   clock:timeline===timelines.defaultTimeline?null:record?.clock??inactiveClock});
 }
 function create(effect,timeline,newTarget,initiallyIdle,id){
  const record=effect===null?null:effects.record(effect);
  const clock=timeline===null?null:timelines.record(timeline);
  // Validate both interfaces before transferring an effect from its owner.
  const animation=Reflect.construct(EventTarget,[],newTarget);
  const prepared=effects.bind(animation,effect);
  prepared.playback=ready.bind(animation,clock?.timeOrigin??0);
  if(id)prepared.playback.id=id;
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
 return {Animation,
  durationOption(value){return geometryNumber(value,fail);},
  readOptions(options){
   const rawId=options.id;
   const id=rawId===undefined?'':encodingString(rawId,(name,message)=>new intrinsics.TypeError(message));
   const rawTimeline=options.timeline;
   const timeline=rawTimeline===undefined?timelines.defaultTimeline:rawTimeline;
   if(timeline!==null)timelines.record(timeline);
   return id||timeline!==timelines.defaultTimeline?{id,timeline}:null;
  },
  animate(effect){const options=effects.record(effect).animationOptions,timeline=options?options.timeline:timelines.defaultTimeline;return create(effect,timeline,Animation,timeline===null,options?.id)},
  initialize(page=global()){if(intrinsics)return;intrinsics={TypeError:page.TypeError}},
 };
}

// Public construction shares the same engine and playback capabilities as
// Element.animate. These records are not exposed to page code.
const inactiveClock=()=>null;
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
 function create(effect,timeline,newTarget,initiallyIdle){
  const record=effect===null?null:effects.record(effect);
  const clock=timeline===null?null:timelines.record(timeline);
  // Validate both interfaces before transferring an effect from its owner.
  const animation=Reflect.construct(EventTarget,[],newTarget);
  const prepared=effects.bind(animation,effect);
  prepared.playback=ready.bind(animation,clock?.timeOrigin??0);
  prepared.playback.timeline=timeline;
  prepared.playback.setTimeline=setTimeline;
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
 Object.defineProperty(Animation,'prototype',{writable:false});
 Object.defineProperty(Animation.prototype,Symbol.toStringTag,{value:'Animation',configurable:true});
 return {Animation,
  animate(effect){return create(effect,timelines.defaultTimeline,Animation,false)},
  initialize(page=global()){if(intrinsics)return;intrinsics={TypeError:page.TypeError}},
 };
}

import {createScrollTimelines} from './scroll-timeline.js';
import {geometryNumber} from './geometry-number.js';
// Host-private brands also recognize a timeline created by another same-origin
// realm. Its clock and activity always belong to the creating document.
const records=new WeakMap();
export function createDocumentTimelineInterface({global,now,offset=0,relative=value=>value-offset,active=()=>true,scroll}){
 let intrinsics,defaultTimeline;const inactiveDocuments=new WeakMap();
 const fail=message=>{throw new intrinsics.TypeError(message);};
 const state=value=>{const record=records.get(value);if(!record)fail('Illegal invocation');return record;};
 const read=origin=>active()?Math.max(0,relative(now()))-origin:null;
 const clock=()=>active()?now():null;
 function AnimationTimeline(){fail('Illegal constructor');}
 const members={
  get currentTime(){const record=state(this);return record.read(record.origin);},
  get duration(){return state(this).duration?.()??null;},
 };
 for(const [name,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(members)))
  Object.defineProperty(AnimationTimeline.prototype,name,{...descriptor,enumerable:true});
 function DocumentTimeline(options={}){
  if(!new.target)fail("Constructor DocumentTimeline requires 'new'");
  if(options!=null&&typeof options!=='object'&&typeof options!=='function')fail('DocumentTimeline options must be a dictionary');
  const raw=options?.originTime;
  const origin=raw===undefined?0:geometryNumber(raw,fail);
  if(!Number.isFinite(origin))fail('DocumentTimeline originTime must be finite');
  records.set(this,{origin,read,clock,relative,timeOrigin:offset+origin,owner:interfaceObject});
 }
 Object.setPrototypeOf(DocumentTimeline,AnimationTimeline);
 Object.setPrototypeOf(DocumentTimeline.prototype,AnimationTimeline.prototype);
 for(const [name,ctor]of [['AnimationTimeline',AnimationTimeline],['DocumentTimeline',DocumentTimeline]]){
  Object.defineProperty(ctor,'prototype',{writable:false});
  Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
 }
 const progress=scroll&&createScrollTimelines({AnimationTimeline,active,records,fail,now,...scroll});
 const interfaceObject={
  ...progress?.interfaces,
  sample:progress?.sample,parseRange:progress?.parseRange,readRange:progress?.readRange,bindStyle:progress?.bindStyle,
  AnimationTimeline,DocumentTimeline,
  get defaultTimeline(){return defaultTimeline??=new DocumentTimeline();},
  forDocument(document,isDefault){
   if(isDefault)return interfaceObject.defaultTimeline;
   let timeline=inactiveDocuments.get(document);
   if(!timeline){timeline=Object.create(DocumentTimeline.prototype);records.set(timeline,{origin:0,read:()=>null,clock:()=>null,timeOrigin:0,owner:interfaceObject});inactiveDocuments.set(document,timeline);}
   return timeline;
  },
  // The engine consumes records through this capability, never a page getter.
  record(value){return state(value);},
  initialize(page=global()){
   if(intrinsics)return;intrinsics={TypeError:page.TypeError};
   progress?.initialize(page);
   Object.setPrototypeOf(AnimationTimeline,page.Function.prototype);
   Object.setPrototypeOf(AnimationTimeline.prototype,page.Object.prototype);
   for(const d of Object.values(Object.getOwnPropertyDescriptors(members)))if(d.get)Object.setPrototypeOf(d.get,page.Function.prototype);
  },
 };
 return interfaceObject;
}

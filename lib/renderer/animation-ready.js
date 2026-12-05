import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';
// The host capability stays private. Attach the internal rejection observer
// before exposing the fresh promise with its owner's page-local prototype.
// A private species record avoids consulting author-modified Promise hooks.
const NativePromise=Promise,nativeThen=Promise.prototype.then;
const internalSpecies=Object.freeze({[Symbol.species]:NativePromise});
const records=new WeakMap();
function handledPromise(prototype){
 let resolve,reject;const value=new NativePromise((yes,no)=>{resolve=yes;reject=no;});
 Object.defineProperty(value,'constructor',{value:internalSpecies,configurable:true});
 Reflect.apply(nativeThen,value,[undefined,()=>{}]);
 delete value.constructor;Object.setPrototypeOf(value,prototype);
 return {value,resolve,reject};
}

export function createAnimationReadyInterface({global,queue,timeOrigin=0,numericTime}){
 let intrinsics;
 const state=value=>{const record=records.get(value);if(!record)throw new intrinsics.TypeError('Illegal invocation');return record;};
 const finite=value=>{const result=geometryNumber(value,message=>{throw new intrinsics.TypeError(message);});if(!Number.isFinite(result))throw new intrinsics.TypeError('Animation time and rate must be finite');return result;};
 const time=value=>{if(value==null)return null;if(typeof value==='number')return finite(value);const typed=numericTime?.(value);return typed===undefined?finite(value):finite(typed);};
 const members={
  get id(){return state(this).id??'';},
  set id(value){const record=state(this);record.id=encodingString(value,(name,message)=>record.error(name,message));},
  get timeline(){return state(this).timeline;},
  set timeline(value){state(this).setTimeline(value);},
  reverse(){state(this).control('reverse');},
  updatePlaybackRate(value){const record=state(this),rate=finite(value);record.control('updateRate',rate);},
  get playbackRate(){return state(this).effect?.rate??1;},
  set playbackRate(value){const record=state(this),rate=finite(value);record.control('rate',rate);},
  get startTime(){const record=state(this),start=record.effect?.start;return start==null?null:start-record.timeOrigin;},
  set startTime(value){const record=state(this),converted=time(value);record.control('start',converted===null?null:converted+record.timeOrigin);},
  get pending(){return state(this).pending;},
  get replaceState(){return state(this).replaceState ?? "active";},
  persist(){state(this).replaceState="persisted";},
  get finished(){
   const record=state(this);let promise=record.finishedPromise;
   if(!promise){
    promise=handledPromise(record.promisePrototype);record.finishedPromise=promise;
    if(record.finishedCommitted)promise.resolve(record.animation);
   }
   return promise.value;
  },
  get ready(){
   const record=state(this);let promise=record.promise;
   if(!promise){
    promise=handledPromise(record.promisePrototype);record.promise=promise;
    if(!record.pending)promise.resolve(record.animation);
   }
   return promise.value;
  },
 };
 // This bridge is host-private. Its methods are shared per realm; each
 // animation needs only its own state, not six new closure functions.
 class Playback {
  constructor(animation){this.animation=animation;this.pending=false;this.promise=null;this.promisePrototype=intrinsics.PromisePrototype;this.finishedPromise=null;this.finishedCommitted=false;this.timeOrigin=timeOrigin;this.effect=null;this.control=null;}
  time(value){return time(value);}
  error(name,message){return name==='TypeError'?new intrinsics.TypeError(message):new intrinsics.DOMException(message,name);}
  queue(callback){queue.request(callback);}
  dequeue(callback){queue.cancel(callback);}
  begin(){if(!this.pending)this.promise=null;this.pending=true;}
  resolve(){const promise=this.promise;this.pending=false;promise?.resolve(this.animation);}
  finish(){
   // Save state before Promise resolution can call an authored Animation.then.
   const promise=this.finishedPromise;this.finishedCommitted=true;promise?.resolve(this.animation);
  }
  leaveFinished(){if(this.finishedCommitted){this.finishedCommitted=false;this.finishedPromise=null;}}
  cancelFinished(){
   const promise=this.finishedPromise,committed=this.finishedCommitted;
   this.finishedPromise=null;this.finishedCommitted=false;
   if(!committed)promise?.reject(new intrinsics.DOMException('The animation was canceled','AbortError'));
  }
  cancel(){if(!this.pending)return;const promise=this.promise;this.pending=false;this.promise=null;
   promise?.reject(new intrinsics.DOMException('The animation was canceled','AbortError'));}
 }
 return {
  install(prototype){for(const [name,descriptor]of Object.entries(Object.getOwnPropertyDescriptors(members)))
   Object.defineProperty(prototype,name,{...descriptor,enumerable:true});},
  bind(animation,origin=timeOrigin){
   const record=new Playback(animation);record.timeOrigin=origin;records.set(animation,record);return record;
  },
  initialize(page=global()){
   if(intrinsics)return;
   intrinsics={TypeError:page.TypeError,DOMException:page.DOMException,PromisePrototype:page.Promise.prototype};
   for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(members)))for(const fn of [descriptor.get,descriptor.set,descriptor.value])if(fn)Object.setPrototypeOf(fn,page.Function.prototype);
  },
 };
}

// One document wake serves all pending animations. Remove replaced callbacks
// from every active batch so they can only run at the next requested flush.
// Retain an empty Set for immediate animate/cancel loops instead of allocating
// a new Map and a token for every operation. No callback survives cancellation.
export function createAnimationReadyQueue({requestFrame,cancelFrame,invoke=fn=>fn(),report=error=>{throw error;}}){
 let waiting=null,spare=null,active=null,disposed=false;
 const removeActive=callback=>{for(let batch=active;batch;batch=batch.parent)batch.items.delete(callback);};
 return {
  request(callback){
   if(disposed)return;
   removeActive(callback);
   const wake=waiting===null;
   if(wake){waiting=spare??new Set();spare=null;}
   waiting.add(callback);
   if(wake)requestFrame();
  },
  cancel(callback){
   removeActive(callback);
   if(waiting?.delete(callback)&&waiting.size===0){spare=waiting;waiting=null;cancelFrame();}
  },
  flush(time){
   if(disposed||!waiting)return;
   const batch={items:waiting,parent:active};waiting=null;active=batch;
   try{invoke(()=>{for(const callback of batch.items){
    batch.items.delete(callback);
    if(disposed)break;
    try{callback(time);}catch(error){report(error);}
   }});}finally{
    active=batch.parent;batch.items.clear();spare??=batch.items;
   }
  },
  dispose(){
   disposed=true;waiting?.clear();waiting=null;spare=null;
   for(let batch=active;batch;batch=batch.parent)batch.items.clear();
   cancelFrame();
  },
 };
}

import {test,expect} from 'bun:test';
import {textCueInterfaces} from '../lib/renderer/text-tracks.js';

function setup(){
 const tasks=[],captions=[],indexedTargets=new WeakMap();
 // The renderer's EventTarget adapter also unwraps indexed list proxies.
 class PageEventTarget extends EventTarget {
  dispatchEvent(event){return super.dispatchEvent.call(indexedTargets.get(this)??this,event);}
 }
 class Media extends PageEventTarget {
  children=[];currentTime=0;paused=false;pauses=0;localName='video';
  pause(){this.paused=true;this.pauses++;}
 }
 const api=textCueInterfaces({EventTarget:PageEventTarget,Event,TrackEvent:Event,dispatchTrusted:(list,event)=>list.dispatchEvent(event),DOMException,mediaPrototype:Media.prototype,trackPrototype:{},
  defineHandler(){},registerIndexedTarget:(target,proxy)=>indexedTargets.set(proxy,target),queueTask:fn=>tasks.push(fn),document:{},fetchResource:()=>{throw Error('Unexpected fetch');},
  mediaReceiver:node=>node,nodeOf:node=>node,wrap:node=>node,observe:()=>({observe(){}}),isDisposed:()=>false,captionsChanged:(node,lines)=>captions.push(lines)});
 const media=new Media(),track=media.addTextTrack('subtitles'),events=[];
 track.mode='showing';track.addEventListener('cuechange',()=>events.push('change'));
 const add=(start,end,id,{pause=false}={})=>{
  const cue=new api.interfaces.VTTCue(start,end,id);cue.id=id;cue.pauseOnExit=pause;
  cue.addEventListener('enter',()=>events.push('enter '+id));cue.addEventListener('exit',()=>events.push('exit '+id));track.addCue(cue);return cue;
 };
 const flush=async()=>{await Promise.resolve();while(tasks.length)tasks.shift()();await Promise.resolve();};
 const move=async(time,advancing=true)=>{media.currentTime=time;api.timeChanged(media,advancing,time);await flush();};
 return {api,media,track,events,captions,add,flush,move};
}

test('ordinary cue entry and exit follow controlled playback time',async()=>{
 const f=setup();f.add(.3,1.3,'short',{pause:true});await f.flush();f.events.length=0;
 await f.move(.5);expect(f.events).toEqual(['enter short','change']);expect(f.track.activeCues.length).toBe(1);
 await f.move(1.5);expect(f.events).toEqual(['enter short','change','exit short','change']);expect(f.media.pauses).toBe(1);
});

test('a normal playback jump across a whole cue emits enter and exit and honors pauseOnExit',async()=>{
 const f=setup();f.add(.3,1.3,'short',{pause:true});await f.flush();f.events.length=0;f.captions.length=0;
 await f.move(2);
 expect(f.events).toEqual(['enter short','exit short','change']);expect(f.media.pauses).toBe(1);
 expect(f.track.activeCues.length).toBe(0);expect(f.captions).toEqual([]);
});

test('missed cues dispatch once in boundary order, including overlapping and instantaneous cues',async()=>{
 const f=setup();f.add(.3,1.3,'long');f.add(.5,.7,'short');f.add(.9,.9,'instant');await f.flush();f.events.length=0;
 await f.move(2);
 expect(f.events).toEqual(['enter long','enter short','exit short','enter instant','exit instant','exit long','change']);
 f.events.length=0;await f.move(3);expect(f.events).toEqual([]);
});

test('seeking across cues does not invent missed events or pause, and playback after seeking still works',async()=>{
 const f=setup();f.add(.3,1.3,'short',{pause:true});await f.flush();f.events.length=0;
 await f.move(2,false);expect(f.events).toEqual([]);expect(f.media.pauses).toBe(0);
 await f.move(.5,false);expect(f.events).toEqual(['enter short','change']);
 f.events.length=0;await f.move(2,false);expect(f.events).toEqual(['exit short','change']);expect(f.media.pauses).toBe(0);
 f.events.length=0;await f.move(0,false);await f.move(2);expect(f.events).toEqual(['enter short','exit short','change']);expect(f.media.pauses).toBe(1);
});

test('adding a cue after its interval or disabling a track does not replay missed events',async()=>{
 const f=setup();await f.flush();await f.move(2);f.events.length=0;
 f.add(.3,1.3,'past',{pause:true});await f.flush();expect(f.events).toEqual([]);
 await f.move(3);expect(f.events).toEqual([]);expect(f.media.pauses).toBe(0);
 f.add(4,5,'disabled',{pause:true});f.track.mode='disabled';await f.flush();f.events.length=0;
 await f.move(6);expect(f.events).toEqual([]);expect(f.media.pauses).toBe(0);
});

test('exact end boundaries and instantaneous cues are delivered once across adjacent playback ticks',async()=>{
 const f=setup();f.add(.3,1.3,'short');f.add(1.3,1.3,'instant');await f.flush();f.events.length=0;
 await f.move(1.3);expect(f.events).toEqual(['enter short','exit short','enter instant','exit instant','change']);
 f.events.length=0;await f.move(1.3);await f.move(2);expect(f.events).toEqual([]);
});

test('editing a cue at the same media time preserves instantaneous-event deduplication',async()=>{
 const f=setup(),instant=f.add(1,1,'instant');f.add(1.5,1.7,'next');await f.flush();f.events.length=0;
 await f.move(1);expect(f.events).toEqual(['enter instant','exit instant','change']);
 f.events.length=0;instant.text='edited';await f.flush();expect(f.events).toEqual([]);
 await f.move(2);expect(f.events).toEqual(['enter next','exit next','change']);
});

test('coalesced seeking and playback only report the interval after the seek',async()=>{
 const f=setup();f.add(.3,1.3,'seek-over',{pause:true});f.add(2.3,2.5,'play-over');await f.flush();f.events.length=0;
 f.media.currentTime=2;f.api.timeChanged(f.media,false,2);
 f.media.currentTime=3;f.api.timeChanged(f.media,true,3);await f.flush();
 expect(f.events).toEqual(['enter play-over','exit play-over','change']);expect(f.media.pauses).toBe(0);
});

test('new cue insertion and caption edits do not erase a pending playback interval',async()=>{
 const f=setup(),old=f.add(.3,1.3,'old');await f.flush();f.events.length=0;
 f.media.currentTime=2;f.api.timeChanged(f.media,true,2);
 f.add(.5,1,'new',{pause:true});old.text='edited';await f.flush();
 expect(f.events).toEqual(['enter old','exit old','change']);expect(f.media.pauses).toBe(0);
});

test('ticks inside unchanged cue boundaries retain the cached timeline and avoid caption paints',async()=>{
 const f=setup(),cue=f.add(1,2,'future');await f.flush();f.events.length=0;f.captions.length=0;
 let startReads=0;
 Object.defineProperty(cue,'startTime',{get(){startReads++;return 1;}});
 for(const time of [.1,.2,.3,.4,.5])await f.move(time);
 expect(startReads).toBe(0);expect(f.events).toEqual([]);expect(f.captions).toEqual([]);
});

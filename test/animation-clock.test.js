import {test,expect} from 'bun:test';
import {createAnimationClock} from '../lib/renderer/animation-clock.js';
import {createAnimationFrames} from '../lib/renderer/animation-frames.js';

test('animation clock reads lazily and remains stable until task cleanup',()=>{
 let time=10,reads=0,inTask=true;
 const clock=createAnimationClock({now:()=>{reads++;return time;},inTask:()=>inTask});
 clock.clearTask();expect(reads).toBe(0);
 expect(clock.now()).toBe(10);time=20;expect(clock.now()).toBe(10);expect(reads).toBe(1);
 clock.clearTask();expect(clock.now()).toBe(20);
 inTask=false;clock.clearTask();time=30;expect(clock.now()).toBe(30);
 time=40;expect(clock.now()).toBe(40);
});

test('a render batch preserves its frame timestamp across task checkpoints',()=>{
 let time=100,inTask=true;
 const clock=createAnimationClock({now:()=>time,inTask:()=>inTask});
 clock.beginSampling(80);expect(clock.now()).toBe(80);
 clock.clearTask();time=120;expect(clock.now()).toBe(80);
 clock.beginSampling();expect(clock.now()).toBe(80);clock.endSampling();
 clock.clearTask();inTask=false;expect(clock.now()).toBe(80);
 clock.endSampling();expect(clock.now()).toBe(120);
});

test('style sampling uses the task clock and does not advance it on return',()=>{
 let time=10,inTask=true;
 const clock=createAnimationClock({now:()=>time,inTask:()=>inTask});
 clock.beginSampling();expect(clock.now()).toBe(10);time=20;
 clock.endSampling();expect(clock.now()).toBe(10);
 clock.clearTask();inTask=false;
 clock.beginSampling();expect(clock.now()).toBe(20);time=30;expect(clock.now()).toBe(20);
 clock.endSampling();expect(clock.now()).toBe(30);
});

test('ordinary style scopes read no clock when no animation requests a sample',()=>{
 let reads=0;
 const clock=createAnimationClock({now:()=>++reads,inTask:()=>false});
 clock.beginSampling();clock.beginSampling();clock.endSampling();clock.endSampling();clock.clearTask();
 expect(reads).toBe(0);
});

test('frame sampling retains the raw monotonic clock while callback timestamps stay coarsened',()=>{
 let time=100.19,inTask=true;
 const clock=createAnimationClock({now:()=>time,inTask:()=>inTask});
 const taskTime=clock.now();clock.clearTask();inTask=false;time=100.195;
 const frameTimers={schedule(){return 1},cancel(){},dispose(){}};
 const seen=[];
 const frames=createAnimationFrames({now:()=>time,toTimestamp:value=>Math.floor(value*10)/10,
  frameTimers,checkpoint:null,beginFrame:clock.beginSampling,endFrame:clock.endSampling,
  invoke:(callback,timestamp)=>callback(timestamp)});
 frames.request(timestamp=>seen.push([timestamp,clock.now()]));frames.flush();frames.dispose();
 expect(seen).toEqual([[100.1,100.195]]);expect(seen[0][1]).toBeGreaterThan(taskTime);
});

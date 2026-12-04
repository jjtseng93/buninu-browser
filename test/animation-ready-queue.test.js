import {test,expect} from 'bun:test';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';

test('replacing a later callback during a flush defers it and preserves queued order',()=>{
 const events=[];let wakes=0;
 const queue=createAnimationReadyQueue({requestFrame(){wakes++;},cancelFrame(){}});
 const later=t=>events.push(['later',t]),third=t=>events.push(['third',t]);
 queue.request(t=>{events.push(['first',t]);queue.request(later);queue.request(later);});
 queue.request(later);queue.request(third);queue.flush(10);
 expect(events).toEqual([['first',10],['third',10]]);expect(wakes).toBe(2);
 queue.flush(20);expect(events).toEqual([['first',10],['third',10],['later',20]]);queue.dispose();
});

test('nested flush cancellation removes callbacks from all older active batches',()=>{
 const events=[];const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}});
 const target=t=>events.push(['target',t]);
 queue.request(t=>{events.push(['outer',t]);queue.request(t=>{events.push(['inner',t]);queue.cancel(target);queue.request(target);});queue.flush(20);});
 queue.request(target);queue.flush(10);expect(events).toEqual([['outer',10],['inner',20]]);
 queue.flush(30);expect(events).toEqual([['outer',10],['inner',20],['target',30]]);queue.dispose();
});

test('reused empty queues preserve wake cancellation and disposal stops an active batch',()=>{
 let wakes=0,cancels=0,calls=0;const queue=createAnimationReadyQueue({requestFrame(){wakes++;},cancelFrame(){cancels++;}});
 const callback=()=>calls++;
 for(let i=0;i<100;i++){queue.request(callback);queue.request(callback);queue.cancel(callback);queue.cancel(callback);}
 expect([wakes,cancels,calls]).toEqual([100,100,0]);queue.flush(10);
 queue.request(()=>{calls++;queue.request(callback);queue.dispose();});queue.request(callback);queue.flush(20);
 queue.flush(30);queue.request(callback);expect([calls,wakes,cancels]).toEqual([1,102,101]);
});

test('throwing delivery abandons its old batch without corrupting newly queued work',()=>{
 const sentinel={failure:true},events=[];const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}});
 queue.request(()=>{queue.request(t=>events.push(['new',t]));throw sentinel;});
 queue.request(()=>events.push('abandoned'));
 let caught;try{queue.flush(10);}catch(error){caught=error;}expect(caught).toBe(sentinel);
 queue.flush(20);expect(events).toEqual([['new',20]]);queue.dispose();
});

test('shared host bridges keep independent owner state and ready resolution reentry',async()=>{
 const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}}),prototype={};
 const api=createAnimationReadyInterface({global:()=>globalThis,queue});api.initialize();api.install(prototype);
 const first=Object.create(prototype),second=Object.create(prototype),a=api.bind(first),b=api.bind(second);
 a.begin();b.begin();const old=first.ready,other=second.ready;
 let calls=0;Object.defineProperty(first,'then',{configurable:true,get(){calls++;a.begin();return undefined;}});
 a.resolve();delete first.then;const next=first.ready;
 expect(calls).toBe(1);expect(next).not.toBe(old);expect(first.pending).toBe(true);expect(second.ready).toBe(other);
 expect(await old).toBe(first);b.resolve();expect(await other).toBe(second);expect(second.pending).toBe(false);
 a.resolve();expect(await next).toBe(first);queue.dispose();
});

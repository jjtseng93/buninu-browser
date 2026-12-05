import {test,expect} from 'bun:test';
import {createAnimationClock,enterAnimationTask,leaveAnimationTask} from '../lib/renderer/animation-clock.js';
test('nested windows share a lazy timestamp and release only at outer cleanup',()=>{
 let time=10,reads=0;const make=()=>createAnimationClock({now:()=>{reads++;return time},inTask:()=>false});const a=make(),b=make();
 enterAnimationTask();try{
  expect(reads).toBe(0);expect(a.now()).toBe(10);time=20;
  enterAnimationTask();try{expect(b.now()).toBe(10);b.beginSampling();expect(b.now()).toBe(10);b.endSampling()}finally{leaveAnimationTask()}
  expect(a.now()).toBe(10);expect(reads).toBe(1);
 }finally{leaveAnimationTask()}
 expect(b.now()).toBe(20);time=30;enterAnimationTask();try{expect(b.now()).toBe(30)}finally{leaveAnimationTask()}
});
test('tasks with no animation reads never query the host clock',()=>{
 let reads=0;createAnimationClock({now:()=>++reads,inTask:()=>false});
 for(let i=0;i<100;i++){enterAnimationTask();leaveAnimationTask()}
 expect(reads).toBe(0);
});

test('frame callbacks share their established sample even when another window is read first',()=>{
 let time=100;const make=()=>createAnimationClock({now:()=>time,inTask:()=>false});const a=make(),b=make();
 a.beginSampling(80);a.enterTask();try{expect(b.now()).toBe(80);expect(a.now()).toBe(80)}finally{leaveAnimationTask();a.endSampling()}
 expect(b.now()).toBe(100);
});

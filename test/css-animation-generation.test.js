import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';

test('document resets discard old finish microtasks and allow new animation finish notifications',async()=>{
 let time=0,next=0;const jobs=new Map(),events=[];
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:value=>value});api.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},setTimer(fn,delay){jobs.set(++next,{fn,at:time+delay});return next;},clearTimer(id){jobs.delete(id);}});
 const make=name=>{
  const controller={},element={isConnected:true},effect=api.create(element,{opacity:[0,1]},{duration:100,fill:'both'});
  engine.animate(element,null,null,controller,type=>events.push(name+':'+type),api.bind(controller,effect));
  controller.currentTime=50;effect.updateTiming({duration:20});return {controller,element};
 };
 try{
  make('old');engine.dispose();expect(jobs.size).toBe(0);
  const fresh=make('new');expect(fresh.controller.playState).toBe('finished');
  expect(engine.sample(fresh.element,{opacity:.2}).opacity).toBe(1);
  await Promise.resolve();
  for(const [id,job]of [...jobs])if(job.at<=time){jobs.delete(id);job.fn();}
  expect(events).toEqual(['new:finish']);
 }finally{engine.dispose();}
});

test('expensive repeating animation samples leave room for input without slowing their timeline',()=>{
  let time=0;
  const timers=new Set(), element={isConnected:true}, samples=[];
  const engine=createCSSAnimations({now:()=>time, invalidate:()=>samples.push(time), dispatch(){},
    setTimer(fn){timers.add(fn);return fn;},clearTimer(fn){timers.delete(fn);}});
  function tick(now) {
    time=now;
    for (const fn of [...timers]) {timers.delete(fn);fn();}
  }
  try {
    engine.animate(element,[{opacity:0},{opacity:1}],{duration:1000,iterations:Infinity},{},()=>{});
    engine.sample(element,{opacity:1});
    samples.length=0;
    engine.paceRepeatingSamples(80);
    tick(16);
    expect(samples).toEqual([]);
    tick(170);
    expect(samples).toEqual([170]);
    expect(engine.sample(element,{opacity:1}).opacity).toBeCloseTo(0.17,4);
  } finally {engine.dispose();}
});

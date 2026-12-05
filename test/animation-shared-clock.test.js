import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createAnimationReadyInterface,createAnimationReadyQueue} from '../lib/renderer/animation-ready.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
test('shared engine clocks keep each animation rate and hold independent',()=>{
 let time=0,id=0;const queue=createAnimationReadyQueue({requestFrame(){},cancelFrame(){}}),prototype={};
 const ready=createAnimationReadyInterface({global:()=>globalThis,queue});ready.initialize();ready.install(prototype);
 const effects=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});effects.initialize(globalThis);
 const engine=createCSSAnimations({now:()=>time,invalidate(){},setTimer(){return ++id},clearTimer(){}});
 const create=()=>{const el={isConnected:true},a=Object.create(prototype),binding=effects.bind(a,effects.create(el,{opacity:[0,1]},{duration:1000,fill:'both'}));binding.playback=ready.bind(a);engine.animate(el,null,null,a,()=>{},binding);return a;};
 try{
  const a=create(),b=create();queue.flush(0);time=100;a.playbackRate=2;b.playbackRate=-1;
  time=125;expect([a.currentTime,b.currentTime]).toEqual([150,75]);
  a.pause();queue.flush(time);time=150;expect([a.currentTime,b.currentTime]).toEqual([150,50]);
  b.playbackRate=0;time=175;expect([a.currentTime,b.currentTime]).toEqual([150,50]);
  a.playbackRate=1;a.play();queue.flush(time);time=200;expect([a.currentTime,b.currentTime]).toEqual([175,50]);
  b.cancel();expect(a.currentTime).toBe(175);expect(b.currentTime).toBeNull();
 }finally{queue.dispose();engine.dispose()}
});
test('animation descriptor installation isolates recursive targets and thrown traps',()=>{
 let time=0,id=0,nested=null,reentered=false;
 const engine=createCSSAnimations({now:()=>time,invalidate(){},setTimer(){return ++id},clearTimer(){}});
 const create=controller=>engine.animate({isConnected:true},{opacity:[0,1]},{duration:1000,fill:'both'},controller,()=>{});
 try{
  const target={},outer=new Proxy(target,{defineProperty(object,key,descriptor){
   if(!reentered){reentered=true;nested={};create(nested);nested.currentTime=200;}
   return Reflect.defineProperty(object,key,descriptor);
  }});
  create(outer);outer.currentTime=100;time=10;
  expect([outer.currentTime,nested.currentTime]).toEqual([110,210]);
  for(const name of ['pause','play','finish','cancel']){
   const d=Object.getOwnPropertyDescriptor(target,name);expect([d.enumerable,d.configurable,d.writable,d.value.name]).toEqual([true,true,true,name]);
   expect(d.value).not.toBe(nested[name]);expect(()=>Reflect.construct(d.value,[])).toThrow(TypeError);
  }
  expect(Object.getOwnPropertyDescriptor(target,'currentTime').get.name).toBe('get currentTime');
  const sentinel={};let caught;try{create(new Proxy({},{defineProperty(){throw sentinel;}}));}catch(e){caught=e;}expect(caught).toBe(sentinel);
  const next={};create(next);next.currentTime=300;time=20;
  expect([outer.currentTime,nested.currentTime,next.currentTime]).toEqual([120,220,310]);
 }finally{engine.dispose()}
});

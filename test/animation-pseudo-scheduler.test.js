import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
test('pseudo-only playback keeps requesting frames and cancels cleanly after target migration',()=>{
 let time=0,id=0;const tasks=new Map(),samples=[],target={isConnected:true},style={display:'block',opacity:1};
 const engine=createCSSAnimations({now:()=>time,setTimer(fn,delay){tasks.set(++id,{fn,delay});return id},clearTimer(id){tasks.delete(id)},invalidate(node){if(node===target)samples.push(engine.samplePseudo(target,'before',style).opacity)}});
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:x=>x});api.initialize(globalThis);
 const effect=api.create(target,{opacity:[0,1]},{duration:1000,pseudoElement:'::before'}),controller={},binding=api.bind(controller,effect);
 try{
 engine.animate(target,null,null,controller,()=>{},binding);
 expect(engine.hasPseudoAnimation(target)).toBe(true);expect(engine.sample(target,style).opacity).toBe(1);
 for(let i=0;i<3;i++) {const entry=[...tasks].find(([,t])=>t.delay===16);expect(entry).toBeDefined();tasks.delete(entry[0]);time+=16;entry[1].fn()}
 expect(samples.at(-1)).toBeCloseTo(.048,5);
 effect.pseudoElement=null;expect(engine.hasPseudoAnimation(target)).toBe(false);expect(engine.sample(target,style).opacity).toBeCloseTo(.048,5);
 controller.cancel();expect(engine.getAnimations(target)).toEqual([]);
 }finally{engine.dispose();expect(tasks.size).toBe(0)}
});

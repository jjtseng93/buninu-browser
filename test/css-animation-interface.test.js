import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function evaluate(script){
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://animation.test/',source:`<!doctype html>
      <style>
        @keyframes expand { from { width:10px } to { width:110px } }
        @keyframes fade { from { opacity:1 } to { opacity:0 } }
        #box { width:20px; animation:expand 2s linear paused both; animation-composition:add }
      </style>
      <div id="box"></div>`});
    return await host.call('evaluate','(()=>{'+script+'})()');
  } finally {await host.close();}
}

test('CSS animations expose a single live effect to elements and the document',async()=>{
  expect(await evaluate(`
    const [a]=box.getAnimations();
    const identity=[a instanceof CSSAnimation,a instanceof Animation,a.animationName,
      a===document.getAnimations()[0],a.effect.target===box,a.effect.composite,a.playState];
    const frames=a.effect.getKeyframes().map(f=>[f.offset,f.easing,f.width]);
    a.currentTime=1000;
    const first=getComputedStyle(box).width;
    box.style.animationDuration='4s';
    const second=getComputedStyle(box).width;
    a.effect.updateTiming({duration:1000});
    const third=getComputedStyle(box).width;
    a.cancel();
    return [identity,frames,first,second,third,getComputedStyle(box).width,box.getAnimations().length,a.playState];
  `)).toEqual([[true,true,'expand',true,true,'add','paused'],
    [[0,'linear','10px'],[1,'linear','110px']],'80px','55px','130px','20px',0,'idle']);
},40000);

test('CSS animation list changes reuse the last matching occurrence and cancel only removed animations',async()=>{
  expect(await evaluate(`
    box.style.animation='expand 2s paused, fade 2s paused, expand 2s paused';
    const [first,fade,last]=box.getAnimations();
    last.currentTime=900;
    box.style.animationName='expand, fade';
    const updated=box.getAnimations();
    return [updated.length,updated[0]===last,updated[1]===fade,updated[0].currentTime,first.playState];
  `)).toEqual([2,true,true,900,'idle']);
},40000);

test('escaped and quoted CSS names match keyframe rules by decoded name',async()=>{
  expect(await evaluate(String.raw`
    const sheet=document.styleSheets[0];
    sheet.insertRule('@keyframes "two words" {to{opacity:0}}',0);
    box.style.animation='two\\ words 1s paused, e\\78 pand 1s paused';
    const names=box.getAnimations().map(animation=>animation.animationName);
    box.style.animationName='"none", "my name"';
    box.style.animationName='""';
    return [names,sheet.cssRules[0].name,box.style.animationName,CSS.supports('animation-name','""')];
  `)).toEqual([['two words','expand'],'two words','"none", my\\ name',false]);
},40000);

test('script changes override specific CSS animation timing fields and explicitly controlled play state',async()=>{
  expect(await evaluate(`
    const animation=box.getAnimations()[0];
    animation.effect.updateTiming({duration:3000,endDelay:700});
    animation.pause();
    box.style.animationDuration='10s';
    box.style.animationDelay='1s';
    box.style.animationPlayState='running';
    const timing=animation.effect.getTiming();
    return [timing.duration,timing.endDelay,timing.delay,animation.playState];
  `)).toEqual([3000,700,1000,'paused']);
},40000);

test('script effects remain above later CSS animations and disappearing effects restore the lower stack',async()=>{
  expect(await evaluate(`
    box.style.animation='none';
    const script=box.animate([{width:'12px'},{width:'12px'}],50000);
    box.style.animation='expand 2s linear paused both';
    const width=getComputedStyle(box).width;
    const order=box.getAnimations()[1]===script;
    script.cancel();
    return [order,width,getComputedStyle(box).width];
  `)).toEqual([true,'12px','30px']);
},40000);

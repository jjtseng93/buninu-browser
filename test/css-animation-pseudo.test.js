import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('CSS pseudo animations share an originating element while retaining independent order, timing and lifetimes',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://animation.test/',source:`<!doctype html>
      <style>
        @keyframes grow {from{width:10px}to{width:110px}}
        #box,#box::after,#box::before,#box::marker {animation:grow 100s linear both paused}
        #box::before {content:"left"}
        #box::after {content:"right"}
        #box.hidden::before {content:none}
        #box::marker {content:"item"}
      </style>
      <ol><li id="box"></li></ol>`});
    expect(await host.call('evaluate',`(()=>{
      const [base,marker,before,after]=document.getAnimations();
      const order=box.getAnimations({subtree:true}).map(a=>[a.effect.target===box,a.effect.pseudoElement]);
      const count=box.getAnimations().length;
      before.currentTime=75000;after.currentTime=10000;
      const widths=[getComputedStyle(box,'::before').width,getComputedStyle(box,'::after').width];
      box.className='hidden';
      const rest=document.getAnimations();
      return [order,count,widths,rest.length,rest[2]===after,before.playState];
    })()`)).toEqual([[[true,null],[true,'::marker'],[true,'::before'],[true,'::after']],1,['85px','20px'],3,true,'idle']);
  } finally {await host.close();}
},40000);

test('a filling display animation can hide its own pseudo-element without canceling itself',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://animation.test/',source:`<!doctype html>
      <style>
        @keyframes hide {from{display:block}to{display:none}}
        #box::after {content:"value";animation:hide 10s linear paused forwards}
      </style>
      <div id="box"></div>`});
    expect(await host.call('evaluate',`(()=>{
      const [animation]=document.getAnimations();
      animation.currentTime=9000;
      const display=getComputedStyle(box,'::after').display;
      animation.finish();
      const after=getComputedStyle(box,'::after').display;
      return [display,after,document.getAnimations()[0]===animation,animation.playState];
    })()`)).toEqual(['block','none',true,'finished']);
  } finally {await host.close();}
},40000);

test('generated CSS animation events reach capture listeners on the originating element during load',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://animation.test/',source:`<!doctype html>
      <style>
        @keyframes slide {to{transform:translateX(50px)}}
        #box::before,#box::marker {content:"";animation:slide 1s}
        #box {display:list-item}
      </style>
      <div id="box"></div>
      <script>
        var events=[];
        document.getElementById("box").addEventListener("animationstart",e=>{
          events.push([e.pseudoElement,e instanceof AnimationEvent,e.target.id,e.animationName]);
        },true);
      </script>`});
    await host.call('whenLoaded');
    for(let i=0;i<20;i++){
      if(await host.call('evaluate','events.length>=2'))break;
      await Bun.sleep(25);
    }
    expect(await host.call('evaluate','events.slice().sort()')).toEqual([
      ['::before',true,'box','slide'],['::marker',true,'box','slide']]);
  } finally {await host.close();}
},40000);

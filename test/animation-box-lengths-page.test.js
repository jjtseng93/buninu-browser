import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(body){const host=new RendererHost({timeout:15000});try{await host.call('loadDocument',{url:'https://animation-box.test/',source:'<!doctype html><style>body{margin:0}#box{width:100px;height:20px;margin-left:10px;padding-left:0}</style><div id="box"></div><div id="other" style="margin-left:20px"></div>'});return await host.call('evaluate',`(()=>{${body}})()`)}finally{await host.close()}}
test('box animations affect layout and restore the old target when retargeted',async()=>{
 expect(await page(`const box=document.getElementById('box'),other=document.getElementById('other'),a=box.animate({marginLeft:['0px','100px'],paddingLeft:['0px','40px']},1000);a.pause();a.currentTime=500;
 const first=[getComputedStyle(box).marginLeft,getComputedStyle(box).paddingLeft,Math.round(box.getBoundingClientRect().x),Math.round(box.getBoundingClientRect().width)];a.effect.target=other;const next=[getComputedStyle(box).marginLeft,getComputedStyle(other).marginLeft];a.currentTime=750;const later=getComputedStyle(other).marginLeft;a.effect.target=null;const last=getComputedStyle(other).marginLeft;a.cancel();return {first,next,later,last};`)).toEqual({first:['50px','20px',50,120],next:['10px','50px'],later:'75px',last:'20px'});
});
test('effect easing overshoot survives the linear keyframe segment and clamps only padding',async()=>{
 expect(await page(`const box=document.getElementById('box');
 const a=box.animate({marginLeft:['0px','20px'],paddingLeft:['0px','20px']},{duration:1000,easing:'cubic-bezier(0, 1.8333333333333333, 1, 1.8333333333333333)'});
 a.pause();a.currentTime=500;const upper=[getComputedStyle(box).marginLeft,getComputedStyle(box).paddingLeft].map(parseFloat);
 a.effect.updateTiming({easing:'cubic-bezier(0, -0.8333333333333334, 1, -0.8333333333333334)'});
 const lower=[getComputedStyle(box).marginLeft,getComputedStyle(box).paddingLeft].map(parseFloat);a.cancel();return [...upper,...lower].map(Math.round);`)).toEqual([30,30,-10,0]);
});

test('shape values, text sizing and integer stacking interpolate at a shared exact midpoint',async()=>{
 expect(await page(`const box=document.getElementById('box');
 const a=box.animate([
   {shapeMargin:'10px',shapeImageThreshold:0.2,fontWeight:'200',textSizeAdjust:'120%',zIndex:8},
   {shapeMargin:'30px',shapeImageThreshold:0.8,fontWeight:'500',textSizeAdjust:'160%',zIndex:9}
 ],{duration:1000,easing:'cubic-bezier(0,0,1,1)'});
 a.pause();a.currentTime=500;
 const s=getComputedStyle(box);
 const mid=[s.shapeMargin,s.shapeImageThreshold,s.fontWeight,s.textSizeAdjust,s.zIndex];
 a.cancel();
 const b=box.animate({fontWeight:['800','500']},{duration:1000,easing:'cubic-bezier(0,-0.5666666666666667,1,-0.5666666666666667)'});
 b.pause();b.currentTime=500;
 const absolute=getComputedStyle(box).fontWeight;b.cancel();
 box.style.fontWeight=500;
 const c=box.animate([{fontWeight:100,composite:'add'},{fontWeight:500,composite:'add'}],
   {duration:1000,easing:'cubic-bezier(0,-0.5666666666666667,1,-0.5666666666666667)'});
 c.pause();c.currentTime=500;
 return [...mid,absolute,getComputedStyle(box).fontWeight];`)).toEqual(['20px','0.5','350','140%','9','889.75','480']);
});

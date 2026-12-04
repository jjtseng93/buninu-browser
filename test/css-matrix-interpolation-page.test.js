import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(run){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('resize',420,260,1);
  await host.call('loadDocument',{url:'https://matrix-interpolation.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}#box{position:absolute;left:100px;top:50px;width:40px;height:20px;background:rgb(30,140,220);transform-origin:0 0}</style><div id="box"></div>'});
  return await run(host);
 }finally{await host.close();}
}
test('animated matrix computed Typed OM, used geometry, hit test and paint share the true midpoint',async()=>{
 await page(async host=>{
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),animation=globalThis.animation=box.animate([
    {transform:'matrix(2,0,0,2,10,30)'},{transform:'matrix(4,0,0,6,14,10)'}],{duration:2000,fill:'both'});
   animation.pause();animation.currentTime=1000;
   const value=box.computedStyleMap().get('transform'),rect=box.getBoundingClientRect();
   return {typed:String(value),used:getComputedStyle(box).transform,
    bounds:[rect.x,rect.y,rect.width,rect.height],hit:document.elementFromPoint(113,71)===box};
  })()`)).toEqual({typed:'matrix(3, 0, 0, 4, 12, 20)',used:'matrix(3, 0, 0, 4, 12, 20)',bounds:[112,70,120,80],hit:true});
  const animated=await host.call('screenshot');
  await host.call('evaluate',`animation.cancel();document.getElementById('box').style.transform='matrix(3,0,0,4,12,20)'`);
  expect(await host.call('screenshot')).toBe(animated);
 });
},25000);
test('matrix neighbor percentages and transform-origin remain live when the reference box changes',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box');box.style.transformOrigin='100% 100%';
  const animation=box.animate([{transform:'translate(0%,0%) matrix(1,0,0,1,0,0)'},
   {transform:'translate(100%,100%) matrix(3,0,0,3,0,0)'}],{duration:1000,fill:'both'});
  animation.pause();animation.currentTime=500;
  const read=()=>{const r=box.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
  const first=read();box.style.width='80px';box.style.height='40px';const second=read();
  const op=box.computedStyleMap().get('transform')[1],coefficients=[op.matrix.a,op.matrix.d];
  animation.cancel();return {first,second,coefficients};
 })()`))).toEqual({first:[80,40,80,40],second:[60,30,160,80],coefficients:[2,2]});
},25000);
test('reflection midpoint stays finite and CSS zoom does not alter computed matrix coefficients',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box');box.style.zoom='1.25';
  const animation=box.animate([{transform:'matrix(1,0,0,1,100,150)'},
   {transform:'matrix(-1,0,0,1,400,150)'}],{duration:1000,fill:'both'});
  animation.pause();const values=[];
  for(const time of [250,500,750]){animation.currentTime=time;
   const op=box.computedStyleMap().get('transform')[0].matrix;values.push([op.a,op.b,op.c,op.d,op.e,op.f]);}
  animation.cancel();return values;
 })()`))).toEqual([[.5,0,0,1,175,150],[0,0,0,1,250,150],[-.5,0,0,1,325,150]]);
},25000);

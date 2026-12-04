import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(code){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://animation-insets.test/',source:'<!doctype html><style>body{margin:0}#container{position:relative;width:200px;height:100px}#box{position:absolute;width:20px;height:10px;font-size:10px;left:0;top:0}</style><div id="container"><div id="box"></div></div>'});
  return await host.call('evaluate',`(()=>{${code}})()`);
 }finally{await host.close();}
}

test('setKeyframes changes all physical inset styles immediately while paused and restores them when cleared',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),a=box.animate({left:['100px','200px'],right:['10px','30px'],top:['-20px','20px'],bottom:['0px','100px']},{duration:1000,fill:'both'});
  a.pause();a.currentTime=500;const cs=getComputedStyle(box),effect=a.effect;
  const read=()=>[cs.top,cs.right,cs.bottom,cs.left];const before=read();
  effect.setKeyframes([{left:'200px'},{left:'300px'}]);const after=read();
  const same=a.effect===effect&&a.currentTime===500&&a.playState==='paused';
  effect.setKeyframes(null);return {before,after,cleared:read(),same,inline:box.style.left};
 `)).toEqual({before:['0px','20px','50px','150px'],after:['0px','auto','auto','250px'],cleared:['0px','auto','auto','0px'],same:true,inline:''});
},20000);

test('sampled inset lengths move real layout and remain responsive to font changes',async()=>{
 expect(await page(`
  const box=document.getElementById('box'),container=document.getElementById('container');
  const a=box.animate({left:['10%','50%'],top:['1em','3em']},{duration:1000,fill:'both'});a.pause();a.currentTime=500;
  const read=()=>{const b=box.getBoundingClientRect(),p=container.getBoundingClientRect();return [Math.round(b.x-p.x),Math.round(b.y-p.y)];};
  const before=read();box.style.fontSize='20px';const font=read();
  a.effect.setKeyframes({left:['10px','30px'],top:['auto','40px']});a.currentTime=499;
  const discreteBefore=getComputedStyle(box).top;a.currentTime=500;
  return {before,font,discreteBefore,after:read(),top:getComputedStyle(box).top};
 `)).toEqual({before:[60,20],font:[60,40],discreteBefore:'auto',after:[20,40],top:'40px'});
},20000);

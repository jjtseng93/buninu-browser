import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
test('paused prepared transforms follow font custom-property and keyframe replacement changes',async()=>{
 const host=new RendererHost({timeout:15000});try{
  await host.call('resize',500,300,1);
  await host.call('loadDocument',{url:'https://transform-preparation.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}#box{position:absolute;left:0;top:0;width:100px;height:20px;font-size:10px;--offset:10px;transform:translateX(var(--offset));transform-origin:0 0}</style><div id="box"></div>'});
  const result=await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),a=box.animate([{offset:1,transform:'translateX(100px)'}],{duration:1000,fill:'both'});a.pause();a.currentTime=500;
   const read=()=>({x:box.getBoundingClientRect().x,used:getComputedStyle(box).transform});
   const first=read();box.style.setProperty('--offset','30px');const second=read();
   a.effect.setKeyframes({transform:['translateX(calc(1em + 10px))','translateX(calc(3em + 30px))']});const relative=read();box.style.fontSize='20px';const resized=read();
   a.effect.setKeyframes({transform:['translateX(0%)','translateX(50%)']});const saved=box.computedStyleMap().get('transform'),percent=read();box.style.width='200px';const wider=read();
   a.effect.setKeyframes({transform:['scale(2)','scale(4)']});const scale=String(box.computedStyleMap().get('transform')),snapshot=String(saved);
   const state=[a.currentTime,a.playState];a.cancel();return {first,second,relative,resized,percent,wider,scale,snapshot,state};
  })()`);
  expect(result).toEqual({first:{x:55,used:'matrix(1, 0, 0, 1, 55, 0)'},second:{x:65,used:'matrix(1, 0, 0, 1, 65, 0)'},relative:{x:40,used:'matrix(1, 0, 0, 1, 40, 0)'},resized:{x:60,used:'matrix(1, 0, 0, 1, 60, 0)'},percent:{x:25,used:'matrix(1, 0, 0, 1, 25, 0)'},wider:{x:50,used:'matrix(1, 0, 0, 1, 50, 0)'},scale:'scale(3, 3)',snapshot:'translate(25%, 0px)',state:[500,'paused']});
 }finally{await host.close();}
},25000);

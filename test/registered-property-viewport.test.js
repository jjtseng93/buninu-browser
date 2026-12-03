import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
test('registered initial values follow real page resize for sheets and JS-only registries',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();await host.call('resize',400,200,1);
  await host.call('loadDocument',{url:'https://viewport.test/',source:'<style id=sheet>@property --height {syntax:"<length>";inherits:false;initial-value:10vh}</style><div id=box></div>'});
  await host.call('evaluate',`CSS.registerProperty({name:'--width',syntax:'<length>',inherits:false,initialValue:'10vw'})`);
  const read=()=>host.call('evaluate',`(()=>{const s=getComputedStyle(document.getElementById('box'));return [s.getPropertyValue('--width'),s.getPropertyValue('--height')]})()`);
  expect(await read()).toEqual(['40px','20px']);
  await host.call('resize',100,300,1);expect(await read()).toEqual(['10px','30px']);
  await host.call('evaluate',`document.getElementById('sheet').remove()`);
  await host.call('resize',800,300,1);expect(await read()).toEqual(['80px','']);
  await host.call('resize',200,300,1);expect(await read()).toEqual(['20px','']);
 }finally{await host.close();}
},30000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('computed style follows the element document and synchronously flushes embedded viewport changes',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  const child='<style>body{margin:0}#target{width:25vw;color:blue;--token:child}</style><div id=target></div>';
  await host.call('loadDocument',{url:'https://styles.test/',source:'<style>body{color:red;--token:parent}</style><iframe id=frame style="width:400px;height:200px;border:0" srcdoc="'+child.replaceAll('"','&quot;')+'"></iframe>'});
  expect(await host.call('evaluate',`(()=>{
   const frame=document.getElementById('frame');
   const target=frame.contentDocument.getElementById('target');
   const live=getComputedStyle(target);
   const read=()=>[live.width,live.color,live.getPropertyValue('--token')];
   const first=read();
   frame.style.width='100px';const resized=read();
   const childRead=frame.contentWindow.getComputedStyle(target).width;
   target.remove();const removed=read();
   document.body.append(target);const adopted=[live.color,live.getPropertyValue('--token')];
   return {first,resized,childRead,removed,adopted};
  })()`)).toEqual({first:['100px','rgb(0, 0, 255)','child'],resized:['25px','rgb(0, 0, 255)','child'],childRead:'25px',removed:['','',''],adopted:['rgb(255, 0, 0)','parent']});
 }finally{await host.close();}
},30000);

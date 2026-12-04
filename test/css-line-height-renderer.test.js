import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('CSSOM root font and line-height changes invalidate rlh geometry through insulated descendants',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://line-height.test/',source:`<!doctype html><style>
   html{font-size:40px;line-height:2}body{font:20px/5 monospace}
   #box{font:12px/9px serif;width:10rlh}#child{width:2rlh;height:1lh}
   </style><div id=box><div id=child></div></div>`});
  expect(await host.call('evaluate',`(()=>{
   const root=document.documentElement,box=document.getElementById('box'),child=document.getElementById('child');
   const read=()=>[box.getBoundingClientRect().width,getComputedStyle(child).width,getComputedStyle(child).height];
   const result=[read()];root.style.lineHeight='4';result.push(read());
   root.style.fontSize='41px';result.push(read());root.style.lineHeight='1lh';result.push([root.style.lineHeight,getComputedStyle(root).lineHeight]);
   return result;
  })()`)).toEqual([[800,'160px','9px'],[1600,'320px','9px'],[1640,'328px','9px'],['1lh','19px']]);
 }finally{await host.close();}
},30000);

test('normal lh and rlh follow font completion and definition changes with fresh-render parity',async()=>{
 const child=Bun.spawn([process.execPath,new URL('./fixtures/line-height-font-invalidation.js',import.meta.url).pathname],{stdout:'pipe',stderr:'pipe'});
 const [output,error,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
 expect({code,error}).toEqual({code:0,error:''});
 expect(output).toContain('line-height font invalidation passed');
},30000);

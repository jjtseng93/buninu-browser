import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://multi-dash.test/',source:'<canvas width=80 height=80></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('Window stroke hit tests use the full dash after author conversion resets the canvas',async()=>{
  expect(await page(`(()=>{
    const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d'),path=new Path2D();path.moveTo(0,10);path.lineTo(60,10);
    ctx.setLineDash([1,1]);const x={valueOf(){canvas.width=80;ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);return 6;}};
    const gap=ctx.isPointInStroke(path,x,10);return [gap,ctx.isPointInStroke(path,9,10),ctx.getLineDash()];
  })()`)).toEqual([false,true,[4,4,2,6]]);
},30000);

test('OffscreenCanvas worker stroke hit tests use more than two dash entries',async()=>{
  expect(await page(`new Promise(resolve=>{
    const code="const ctx=new OffscreenCanvas(80,80).getContext('2d'),p=new Path2D();p.moveTo(0,10);p.lineTo(60,10);ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);postMessage([2,6,9,13,18].map(x=>ctx.isPointInStroke(p,x,10)));";
    const worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));worker.onmessage=e=>{resolve(e.data);worker.terminate();};worker.onerror=e=>{resolve(e.message);worker.terminate();};
  })`)).toEqual([true,false,true,false,true]);
},30000);

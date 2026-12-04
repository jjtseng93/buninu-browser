import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://path-coercion.test/',source:'<canvas width=32 height=32></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('CanvasPath methods preserve captured realm errors and genuine receiver brands',async()=>{
  expect(await page(`(()=>{
    const x=document.querySelector('canvas').getContext('2d'),T=TypeError,D=DOMException;
    const type=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===T.prototype;}};
    const radius=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===D.prototype&&e.name==='IndexSizeError';}};
    window.TypeError=function(){throw Error('author TypeError')};window.DOMException=function(){throw Error('author DOMException')};
    return [type(()=>x.ellipse(1,1,1,1,0,0,1n)),type(()=>x.arc(0,0)),radius(()=>x.arc(1,1,-1,0,1)),
      type(()=>CanvasRenderingContext2D.prototype.ellipse.call({},1,1,1,1,0,0,1)),
      type(()=>CanvasRenderingContext2D.prototype.ellipse.call(new Proxy(x,{}),1,1,1,1,0,0,1)),
      CanvasRenderingContext2D.prototype.ellipse.length,CanvasRenderingContext2D.prototype.arc.length,
      CanvasRenderingContext2D.prototype.rect.length];
  })()`)).toEqual([true,true,true,true,true,7,5,4]);
},30000);

test('page numeric path hooks may reset the canvas without using stale native handles',async()=>{
  expect(await page(`(()=>{
    const c=document.querySelector('canvas'),x=c.getContext('2d'),order=[];x.rect(20,20,4,4);
    x.rect({valueOf(){order.push('x');c.width=32;x.translate(10,0);return '2';}},
      {valueOf(){order.push('y');return true;}},'4','4');
    const hit=[x.isPointInPath(13,2),x.isPointInPath(21,21)];x.beginPath();x.ellipse(10,10,5,5,0,2*Math.PI,false);
    return [hit,order,x.isPointInPath(20,10)];
  })()`)).toEqual([[true,false],['x','y'],true]);
},30000);

test('worker OffscreenCanvas also converts boolean end angles before CanvasKit',async()=>{
  expect(await page(`new Promise(resolve=>{
    const source="const x=new OffscreenCanvas(32,32).getContext('2d');x.ellipse(10,10,5,5,0,2*Math.PI,false);postMessage([x.isPointInPath(10,10),x.isPointInStroke(15,10)]);";
    const worker=new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
    worker.onmessage=e=>{resolve(e.data);worker.terminate();};worker.onerror=e=>{resolve(e.message);worker.terminate();};
  })`)).toEqual([true,true]);
},30000);

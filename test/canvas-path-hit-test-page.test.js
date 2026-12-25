import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://path-hit-test.test/',source:'<canvas width=32 height=32></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('page hit-test overloads preserve realm errors even after global TypeError is replaced',async()=>{
  expect(await page(`(()=>{
    const x=document.querySelector('canvas').getContext('2d'),p=new Path2D(),ErrorType=TypeError;p.rect(2,2,8,8);x.rect(2,2,8,8);
    const check=fn=>{try{fn();return false}catch(e){return Object.getPrototypeOf(e)===ErrorType.prototype}};
    const before=[x.isPointInPath(4,4),x.isPointInPath(p,4,4),x.isPointInStroke(p,2,4)];
    window.TypeError=function(){throw Error('author TypeError must not run')};
    return [...before,check(()=>x.isPointInPath()),check(()=>x.isPointInPath(p,1n,4)),check(()=>x.isPointInPath(p,NaN,4,Symbol())),check(()=>x.isPointInStroke({},2,4)),
      CanvasRenderingContext2D.prototype.isPointInPath.length,CanvasRenderingContext2D.prototype.isPointInStroke.length];
  })()`)).toEqual([true,true,true,true,true,true,true,2,2]);
},30000);

test('page hit-test conversions use current state after canvas reset and preserve author exceptions',async()=>{
  expect(await page(`(()=>{
    const c=document.querySelector('canvas'),x=c.getContext('2d'),p=new Path2D();p.rect(20,20,2,2);const sentinel={};let same=false;
    const inside=x.isPointInPath(p,{valueOf(){c.width=32;x.translate(10,0);p.rect(2,2,4,4);return 13}},3);
    try{x.isPointInStroke(p,{valueOf(){throw sentinel}},3)}catch(e){same=e===sentinel}
    const order=[];let invalid=false;try{x.isPointInPath(p,{valueOf(){order.push('x');return NaN}},{valueOf(){order.push('y');return 3}},{toString(){order.push('rule');return 'wrong'}})}catch(e){invalid=Object.getPrototypeOf(e)===TypeError.prototype}
    return [inside,same,invalid,order];
  })()`)).toEqual([true,true,true,['x','y','rule']]);
},30000);

test('worker OffscreenCanvas hit tests accept its realm Path2D without exposing native handles',async()=>{
  expect(await page(`new Promise(resolve=>{
    const source="const p=new Path2D();p.rect(2,2,8,8);const x=new OffscreenCanvas(0,0).getContext('2d');x.rect(2,2,8,8);x.lineWidth=2;const base=[x.isPointInPath(4,4),x.isPointInPath(p,4,4),x.isPointInStroke(p,2,4)];const line=new Path2D();line.moveTo(0,20);line.lineTo(30,20);x.setLineDash([4,4]);postMessage([...base,x.isPointInStroke(line,2,20),x.isPointInStroke(line,6,20),p.ge===undefined]);";
    const worker=new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
    worker.onmessage=e=>{resolve(e.data);worker.terminate()};worker.onerror=e=>{resolve(e.message);worker.terminate()};
  })`)).toEqual([true,true,true,true,false,true]);
},30000);

test('canvas transforms accept 2D dictionaries and return independent DOMMatrix snapshots',async()=>{
  expect(await page(`(()=>{
    const ctx=document.querySelector('canvas').getContext('2d'),result=[];
    ctx.setTransform({a:2,d:3,m41:5,get is2D(){throw Error('3D member')}});
    const first=ctx.getTransform();first.a=7;
    result.push(first instanceof DOMMatrix,first.is2D,ctx.getTransform().a,first.d,first.e);
    try{ctx.setTransform({b:1,m12:2});}catch(e){result.push(e instanceof TypeError);}
    ctx.transform(1,0,0,1,NaN,3);
    result.push(ctx.getTransform().e);
    ctx.setTransform();
    result.push(ctx.getTransform().isIdentity);
    ctx.scale(Number.MAX_VALUE,Number.MAX_VALUE);
    ctx.beginPath();ctx.rect(-10,-10,20,20);
    result.push(ctx.isPointInPath(0,0),ctx.isPointInPath(0,0,'evenodd'));
    return result;
  })()`)).toEqual([true,true,2,3,5,true,5,true,true,true]);
},30000);

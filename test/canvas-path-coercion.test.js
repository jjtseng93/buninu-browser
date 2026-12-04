import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {createPath2DInterface} from '../lib/renderer/canvas-path2d.js';
import {canvasContext,disposeDocumentCanvases,resetCanvas,setCanvasKit} from '../lib/renderer/canvas-2d.js';
let kit,Path2D;const documents=[];
beforeAll(async()=>{
  kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});
  setCanvasKit(kit);Path2D=createPath2DInterface({getKit:()=>kit}).Path2D;
});
afterEach(()=>{for(const doc of documents.splice(0))disposeDocumentCanvases(doc);});
function canvas(options={}){const ownerDocument={};documents.push(ownerDocument);const node={width:32,height:32,tagName:'CANVAS',ownerDocument};return {node,ctx:canvasContext(node,'2d',{canvas:node,...options})};}
const capture=fn=>{try{fn();return null;}catch(e){return e;}};
const cases=[['moveTo',2],['lineTo',2],['quadraticCurveTo',4],['bezierCurveTo',6],['rect',4],['arcTo',5],['arc',5],['ellipse',7]];

test('current CanvasPath methods convert every numeric parameter in order and ignore extras',()=>{
  const {ctx}=canvas();
  for(const [name,count]of cases){
    const order=[];const args=Array.from({length:count},(_,i)=>({valueOf(){order.push(i);return i+1;}}));
    ctx.beginPath();expect(capture(()=>ctx[name](...args,false,Symbol()))).toBe(null);
    expect(order).toEqual(Array.from({length:count},(_,i)=>i));
  }
  ctx.beginPath();ctx.rect('2',true,'8',null);expect(ctx.isPointInStroke(4,1)).toBe(true);
  ctx.beginPath();ctx.moveTo('2',true);ctx.lineTo('8',true);expect(ctx.isPointInStroke(4,1)).toBe(true);
});

test('boolean end angles use Web IDL numeric conversion on current and reusable circles',()=>{
  const {ctx}=canvas();const p=new Path2D();p.ellipse(6,10,5,5,0,2*Math.PI,false);
  ctx.setLineDash([10,21.4159]);ctx.scale(20,20);ctx.ellipse(6,10,5,5,0,2*Math.PI,false);
  const points=[[11,10],[8.70,14.21],[4.10,14.63],[3.74,14.46]],expected=[true,true,true,false];
  expect(points.map(([x,y])=>ctx.isPointInStroke(x*20,y*20))).toEqual(expected);
  expect(points.map(([x,y])=>ctx.isPointInStroke(p,x*20,y*20))).toEqual(expected);
  ctx.resetTransform();ctx.setLineDash([]);ctx.beginPath();ctx.arc(10,10,5,2*Math.PI,false);
  expect(ctx.isPointInPath(10,10)).toBe(true);
});

test('path arity and unsupported numeric primitives fail before native operations',()=>{
  const {ctx}=canvas();
  for(const [name,count]of cases){
    const args=Array(count).fill(1);
    expect(capture(()=>ctx[name](...args.slice(1)))?.name).toBe('TypeError');
    for(const value of [Symbol(),1n,{valueOf:()=>1n},{[Symbol.toPrimitive]:()=>({})}]){
      const bad=args.slice();bad[count-1]=value;
      expect(capture(()=>ctx[name](...bad))?.name).toBe('TypeError');
    }
  }
});

test('nonfinite coordinates do not stop later author conversions or modify the path',()=>{
  const {ctx}=canvas();ctx.rect(2,2,8,8);
  for(const [name,count]of cases){
    const order=[];const args=Array.from({length:count},(_,i)=>({valueOf(){order.push(i);return i===0?NaN:1;}}));
    expect(capture(()=>ctx[name](...args))).toBe(null);expect(order).toEqual(Array.from({length:count},(_,i)=>i));
  }
  expect(ctx.isPointInPath(4,4)).toBe(true);expect(ctx.isPointInPath(20,20)).toBe(false);
  const sentinel={};expect(capture(()=>ctx.ellipse(NaN,1,1,1,1,1,{valueOf(){throw sentinel;}}))).toBe(sentinel);
});

test('negative radii throw the configured DOMException only after finite conversion',()=>{
  class LocalTypeError extends Error{};class LocalDOMException extends Error{constructor(message,name){super(message);this.name=name;}}
  const {ctx}=canvas({typeError:message=>new LocalTypeError(message),domException:(message,name)=>new LocalDOMException(message,name)});
  for(const [name,args]of [['arcTo',[0,0,10,10,-1]],['arc',[0,0,-1,0,1]],['ellipse',[0,0,1,-1,0,0,1]]]){
    const error=capture(()=>ctx[name](...args));expect(Object.getPrototypeOf(error)).toBe(LocalDOMException.prototype);expect(error.name).toBe('IndexSizeError');
    const nonfinite=args.slice();nonfinite[0]=Infinity;expect(capture(()=>ctx[name](...nonfinite))).toBe(null);
    const invalid=args.slice();invalid[0]=Symbol();expect(Object.getPrototypeOf(capture(()=>ctx[name](...invalid)))).toBe(LocalTypeError.prototype);
  }
});

test('numeric conversions reenter and reset the current canvas before adding the path',()=>{
  const {ctx,node}=canvas();ctx.rect(20,20,4,4);
  ctx.rect({valueOf(){node.width=32;resetCanvas(node);ctx.translate(10,0);return 2;}},2,4,4);
  expect(ctx.isPointInPath(13,3)).toBe(true);expect(ctx.isPointInPath(21,21)).toBe(false);
  const saved=ctx.ellipse;node.width=32;resetCanvas(node);saved(10,10,5,5,0,0,2*Math.PI);
  expect(ctx.isPointInPath(10,10)).toBe(true);
});

test('author conversion exceptions preserve identity and do not draw partial geometry',()=>{
  const {ctx}=canvas();const sentinel={};ctx.rect(20,20,4,4);
  expect(capture(()=>ctx.rect(2,2,{valueOf(){throw sentinel;}},4))).toBe(sentinel);
  expect(ctx.isPointInPath(3,3)).toBe(false);expect(ctx.isPointInPath(21,21)).toBe(true);
  let touched=false;ctx.beginPath();ctx.arc(10,10,5,0,Math.PI,{valueOf(){touched=true;throw sentinel;}});
  expect(touched).toBe(false);expect(ctx.isPointInStroke(10,5)).toBe(true);
});

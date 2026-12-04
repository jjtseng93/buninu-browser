import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {canvasContext,disposeDocumentCanvases,resetCanvas,setCanvasKit} from '../lib/renderer/canvas-2d.js';
import {createPath2DInterface} from '../lib/renderer/canvas-path2d.js';
let kit,Path2D;const documents=[];
beforeAll(async()=>{
 kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});
 setCanvasKit(kit);Path2D=createPath2DInterface({getKit:()=>kit}).Path2D;
});
afterEach(()=>{for(const document of documents.splice(0))disposeDocumentCanvases(document);});
function canvas(options={}){const ownerDocument={};documents.push(ownerDocument);const node={width:32,height:32,tagName:'CANVAS',ownerDocument};return {node,ctx:canvasContext(node,'2d',{canvas:node,...options})};}
const capture=fn=>{try{fn();return null;}catch(error){return error;}};
function targets(){const {ctx}=canvas();return [ctx,new Path2D()];}

test('roundRect converts coordinates and complete DOMPoint dictionaries in shared argument order',()=>{
 for(const target of targets()){
  const order=[],coordinate=i=>({valueOf(){order.push(i);return i==='x'||i==='y'?2:20;}});
  const point={};for(const key of ['w','x','y','z'])Object.defineProperty(point,key,{get(){order.push('point.'+key);return key==='x'||key==='y'?3:0;}});
  target.roundRect(coordinate('x'),coordinate('y'),coordinate('width'),coordinate('height'),point,Symbol());
  expect(order).toEqual(['x','y','width','height','point.w','point.x','point.y','point.z']);
  expect(capture(()=>target.roundRect(2n,2,20,20,0))?.name).toBe('TypeError');
  for(const radii of [1n,[1n],{x:1n},{w:1n},{z:1n}])expect(capture(()=>target.roundRect(2,2,20,20,radii))?.name).toBe('TypeError');
 }
});

test('roundRect union treats nullish sequence elements as empty DOMPoint dictionaries',()=>{
 const {ctx}=canvas();
 for(const radii of [null,[null],[undefined],[[]],[[25]],{foo:'bar'},undefined]){
  ctx.beginPath();ctx.roundRect(2,2,20,20,radii);expect(ctx.isPointInPath(3,3)).toBe(true);
  const path=new Path2D();path.roundRect(2,2,20,20,radii);expect(ctx.isPointInPath(path,3,3)).toBe(true);
 }
});

test('roundRect finishes conversion before finite checks and validates corners in order',()=>{
 for(const target of targets()){
  const seen=[];const corner={get w(){seen.push('w');return 1;},get x(){seen.push('x');return -1;},get y(){seen.push('y');return 1;},get z(){seen.push('z');return 0;}};
  expect(capture(()=>target.roundRect(Infinity,0,10,10,corner))).toBe(null);expect(seen).toEqual(['w','x','y','z']);
  expect(capture(()=>target.roundRect(0,0,10,10,[-1,NaN]))?.name).toBe('RangeError');
  expect(capture(()=>target.roundRect(0,0,10,10,[NaN,-1]))).toBe(null);
  expect(capture(()=>target.roundRect(0,0,10,10,[{x:-1,y:NaN}]))).toBe(null);
  expect(capture(()=>target.roundRect(Infinity,0,10,10,[]))?.name).toBe('RangeError');
  expect(capture(()=>target.roundRect(0,0,10,10,[1,2,3,4,5]))?.name).toBe('RangeError');
 }
});

test('roundRect rejects malformed iterator protocols with captured interface errors',()=>{
 class LocalTypeError extends Error{};class LocalRangeError extends Error{};
 const {ctx}=canvas({typeError:message=>new LocalTypeError(message),rangeError:message=>new LocalRangeError(message)});
 const malformed=[{[Symbol.iterator]:1},{[Symbol.iterator](){return 1;}},{[Symbol.iterator](){return {next:1};}},{[Symbol.iterator](){return {next(){return 1;}};}}];
 for(const radii of malformed)expect(Object.getPrototypeOf(capture(()=>ctx.roundRect(0,0,10,10,radii)))).toBe(LocalTypeError.prototype);
 expect(Object.getPrototypeOf(capture(()=>ctx.roundRect(0,0,10,10,-1)))).toBe(LocalRangeError.prototype);
 expect(Object.getPrototypeOf(capture(()=>ctx.roundRect(0,0,10)))).toBe(LocalTypeError.prototype);
});

test('roundRect propagates failed element conversions without closing the iterator',()=>{
 // Web IDL does not perform IteratorClose here; the former close assertion was incorrect.
 for(const target of targets()){
  const sentinel={},events=[];
  const radii={ [Symbol.iterator](){events.push('iterator');return {
   next(){events.push('next');return {done:false,value:{get x(){events.push('x');throw sentinel;}}};},
   get return(){events.push('return');throw Error('return must not be read');}
  };}};
  expect(capture(()=>target.roundRect(0,0,10,10,radii))).toBe(sentinel);expect(events).toEqual(['iterator','next','x']);
  let closed=false;
  const nextFailure={ [Symbol.iterator](){return {next(){throw sentinel;},return(){closed=true;return {};}};}};
  expect(capture(()=>target.roundRect(0,0,10,10,nextFailure))).toBe(sentinel);expect(closed).toBe(false);
 }
});

test('roundRect reacquires native context after coordinate and radius conversion resets',()=>{
 const {ctx,node}=canvas();ctx.rect(20,20,4,4);
 ctx.roundRect({valueOf(){node.width=32;resetCanvas(node);ctx.translate(10,0);return 2;}},2,10,10,0);
 expect(ctx.isPointInPath(13,3)).toBe(true);expect(ctx.isPointInPath(21,21)).toBe(false);
 const saved=ctx.roundRect;
 saved(2,2,10,10,{get w(){return 1;},get x(){node.width=32;resetCanvas(node);return 0;},y:0});
 expect(ctx.isPointInPath(3,3)).toBe(true);expect(ctx.isPointInPath(13,3)).toBe(false);
});

test('roundRect keeps existing geometry and applies an iterator-triggered reset to the new path',()=>{
 const {ctx,node}=canvas();ctx.roundRect(2,2,20,20,4);ctx.fillStyle='red';ctx.fill();
 expect([...ctx.getImageData(2,2,1,1).data]).toEqual([0,0,0,0]);expect([...ctx.getImageData(10,10,1,1).data]).toEqual([255,0,0,255]);
 const radii={*[Symbol.iterator](){yield 0;node.width=32;resetCanvas(node);yield 0;}};
 ctx.roundRect(4,4,8,8,radii);expect(ctx.isPointInPath(5,5)).toBe(true);expect(ctx.isPointInPath(20,20)).toBe(false);
});

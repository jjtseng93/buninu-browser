import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {canvasContext,canvasRenderingContextInterface,disposeDocumentCanvases,resetCanvas,setCanvasKit} from '../lib/renderer/canvas-2d.js';
const documents=[];
beforeAll(async()=>setCanvasKit(await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()})));
afterEach(()=>{for(const doc of documents.splice(0))disposeDocumentCanvases(doc);});
function canvas(options={}){const ownerDocument={};documents.push(ownerDocument);const node={width:32,height:32,tagName:'CANVAS',ownerDocument};return {node,ctx:canvasContext(node,'2d',{canvas:node,...options})};}
const capture=fn=>{try{fn();return null;}catch(error){return error;}};

test('line dash owns its normalized sequence without changing or retaining author arrays',()=>{
 const {ctx}=canvas(),odd=[3,2,1];ctx.setLineDash(odd);
 expect(odd).toEqual([3,2,1]);expect(ctx.getLineDash()).toEqual([3,2,1,3,2,1]);
 const even=[4,2];ctx.setLineDash(even);even[0]=99;even.push(8);
 expect(ctx.getLineDash()).toEqual([4,2]);
 const frozen=Object.freeze([2,3,4]);expect(capture(()=>ctx.setLineDash(frozen))).toBe(null);
 expect(ctx.getLineDash()).toEqual([2,3,4,2,3,4]);
 const a=ctx.getLineDash(),b=ctx.getLineDash();expect(a).not.toBe(b);a[0]=77;a.push(9);
 expect(ctx.getLineDash()).toEqual([2,3,4,2,3,4]);
});

test('line dash accepts iterable sequences and converts every value before native assignment',()=>{
 const {ctx}=canvas();ctx.setLineDash(['2',true,null]);expect(ctx.getLineDash()).toEqual([2,1,0,2,1,0]);
 ctx.setLineDash(new Set([4,'2']));expect(ctx.getLineDash()).toEqual([4,2]);
 ctx.setLineDash(new Float64Array([8,3]));expect(ctx.getLineDash()).toEqual([8,3]);
 ctx.setLineDash((function*(){yield '6';yield 2;})());expect(ctx.getLineDash()).toEqual([6,2]);
 const custom=[99];custom[Symbol.iterator]=function*(){yield 5;yield 1;};ctx.setLineDash(custom);
 expect(ctx.getLineDash()).toEqual([5,1]);expect(custom.length).toBe(1);expect(custom[0]).toBe(99);
});

test('line dash rejects missing and malformed IDL sequences with the supplied realm error',()=>{
 class LocalTypeError extends Error{};const {ctx}=canvas({typeError:message=>new LocalTypeError(message)});
 const bad=[undefined,null,1,true,'12',Symbol(),{}, {length:2,0:2,1:1},
  {[Symbol.iterator]:1},{[Symbol.iterator](){return null;}},
  {[Symbol.iterator](){return {next:1};}},{[Symbol.iterator](){return {next(){return 1;}};}}];
 expect(Object.getPrototypeOf(capture(()=>ctx.setLineDash()))).toBe(LocalTypeError.prototype);
 for(const value of bad)expect(Object.getPrototypeOf(capture(()=>ctx.setLineDash(value)))).toBe(LocalTypeError.prototype);
 for(const value of [1n,Object(1n),Symbol(),{[Symbol.toPrimitive](){return 1n;}}])
  expect(Object.getPrototypeOf(capture(()=>ctx.setLineDash([value])))).toBe(LocalTypeError.prototype);
});

test('line dash validates the completed sequence and preserves state on negative or nonfinite values',()=>{
 const {ctx}=canvas();ctx.setLineDash([4,2]);const seen=[];
 for(const bad of [-1,NaN,Infinity,-Infinity]){
  ctx.setLineDash([bad,{valueOf(){seen.push(bad);return 3;}}]);expect(ctx.getLineDash()).toEqual([4,2]);
 }
 expect(seen.length).toBe(4);ctx.setLineDash([0,0]);expect(ctx.getLineDash()).toEqual([0,0]);
 ctx.setLineDash([]);expect(ctx.getLineDash()).toEqual([]);
});

test('line dash propagates iterator and conversion exceptions atomically without IteratorClose',()=>{
 const {ctx}=canvas(),sentinel={};ctx.setLineDash([4,2]);
 for(const where of ['iterator','next-get','next','result','done','value','number']){
  let closed=false,step=0;
  const source={get [Symbol.iterator](){if(where==='iterator')throw sentinel;return function(){return {
   get next(){if(where==='next-get')throw sentinel;return function(){
    if(where==='next')throw sentinel;
    if(step++===0)return {done:false,value:5};
    if(where==='result')return 1;
    return {get done(){if(where==='done')throw sentinel;return false;},get value(){if(where==='value')throw sentinel;return {valueOf(){throw sentinel;}};}};
   };},get return(){closed=true;throw Error('must not close a Web IDL sequence');}
  };};}};
  const error=capture(()=>ctx.setLineDash(source));
  if(where==='result')expect(error?.name).toBe('TypeError');else expect(error).toBe(sentinel);
  expect(closed).toBe(false);expect(ctx.getLineDash()).toEqual([4,2]);
 }
});

test('line dash iterator and numeric reentry update the newly reset context',()=>{
 const {ctx,node}=canvas();ctx.setLineDash([9,3]);let i=0;
 ctx.setLineDash({get [Symbol.iterator](){resetCanvas(node);return function(){return {get next(){ctx.setLineDash([7,7]);return ()=>i++===0?{done:false,value:'3'}:{done:true};}};};}});
 expect(ctx.getLineDash()).toEqual([3,3]);
 const saved=ctx.setLineDash;saved([{valueOf(){resetCanvas(node);ctx.setLineDash([8,2]);return 5;}},2]);
 expect(ctx.getLineDash()).toEqual([5,2]);
 saved([{valueOf(){resetCanvas(node);ctx.setLineDash([6,1]);return -1;}},2]);
 expect(ctx.getLineDash()).toEqual([6,1]);
 const sentinel={};expect(capture(()=>saved([{valueOf(){resetCanvas(node);ctx.setLineDash([2,2]);throw sentinel;}}]))).toBe(sentinel);
 expect(ctx.getLineDash()).toEqual([2,2]);
});

test('line dash getter uses the defining prototype realm and enforces its receiver brand',()=>{
 class RealmArray extends Array{};class OtherArray extends Array{};class LocalTypeError extends Error{};class OtherTypeError extends Error{};
 const A=canvasRenderingContextInterface('CanvasRenderingContext2D',m=>new LocalTypeError(m),()=>RealmArray.prototype);
 const B=canvasRenderingContextInterface('CanvasRenderingContext2D',m=>new OtherTypeError(m),()=>OtherArray.prototype);
 const {ctx}=canvas({prototype:A.prototype});ctx.setLineDash([3,1]);
 const own=ctx.getLineDash(),borrowed=B.prototype.getLineDash.call(ctx);
 expect(Array.isArray(own)).toBe(true);expect(Object.getPrototypeOf(own)).toBe(RealmArray.prototype);
 expect(Object.getPrototypeOf(borrowed)).toBe(OtherArray.prototype);expect(own).not.toBe(borrowed);
 expect(Object.getPrototypeOf(capture(()=>B.prototype.getLineDash.call({})))).toBe(OtherTypeError.prototype);
 expect(Object.getPrototypeOf(capture(()=>B.prototype.setLineDash.call(ctx,[1n])))).toBe(OtherTypeError.prototype);
 expect(A.prototype.setLineDash.length).toBe(1);expect(A.prototype.getLineDash.length).toBe(0);
 let read=false;expect(Object.getPrototypeOf(capture(()=>A.prototype.setLineDash.call({}, {get [Symbol.iterator](){read=true;}})))).toBe(LocalTypeError.prototype);
 expect(read).toBe(false);
});

test('line dash save restore and reset retain independent normalized values',()=>{
 const {ctx}=canvas(),source=[2,1,3];ctx.setLineDash(source);ctx.save();ctx.setLineDash([8,4]);ctx.restore();
 expect(ctx.getLineDash()).toEqual([2,1,3,2,1,3]);source[0]=99;expect(ctx.getLineDash()[0]).toBe(2);
 ctx.reset();expect(ctx.getLineDash()).toEqual([]);
 ctx.lineWidth=2;ctx.strokeStyle='red';ctx.setLineDash([2,2,4,2]);ctx.beginPath();ctx.moveTo(0,5);ctx.lineTo(30,5);ctx.stroke();
 expect(ctx.getImageData(1,5,1,1).data[3]).toBe(255);expect(ctx.getImageData(3,5,1,1).data[3]).toBe(0);
 expect(ctx.getImageData(5,5,1,1).data[3]).toBe(255);expect(ctx.getImageData(9,5,1,1).data[3]).toBe(0);
});

test('line dash odd duplication does not depend on the function argument-count limit',()=>{
 const {ctx}=canvas(),values=Array(65537).fill(1);ctx.setLineDash(values);const dash=ctx.getLineDash();
 expect(values.length).toBe(65537);expect(dash.length).toBe(131074);expect(dash[0]).toBe(1);expect(dash.at(-1)).toBe(1);
});

import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {createPath2DInterface,path2DRecord} from '../lib/renderer/canvas-path2d.js';
import {canvasContext,disposeDocumentCanvases,resetCanvas,setCanvasKit} from '../lib/renderer/canvas-2d.js';
import {prepareIDBValue} from '../lib/indexeddb/value-codec.js';
let kit,Path2D;
const documents=[];
beforeAll(async()=>{
  kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});
  setCanvasKit(kit);Path2D=createPath2DInterface({getKit:()=>kit}).Path2D;
});
afterEach(()=>{for(const document of documents.splice(0))disposeDocumentCanvases(document);});
function canvas(){const ownerDocument={};documents.push(ownerDocument);const node={width:24,height:24,tagName:'CANVAS',ownerDocument};return {node,ctx:canvasContext(node,'2d',{canvas:node})};}
const pixel=(ctx,x,y)=>[...ctx.getImageData(x,y,1,1).data];
const bounds=path=>[...path2DRecord(path).builder.getBounds()];
const error=fn=>{try{fn();return null;}catch(e){return e.name;}};

test('Path2D owns geometry without a bitmap and exposes no native protocol',()=>{
  const p=new Path2D();p.rect(2,3,8,6);
  expect(bounds(p)).toEqual([2,3,10,9]);
  expect(Reflect.ownKeys(p)).toEqual([]);expect(p.ge).toBeUndefined();expect(p.Vd).toBeUndefined();expect(p.delete).toBeUndefined();
  expect(Object.prototype.toString.call(p)).toBe('[object Path2D]');
  expect(error(()=>Path2D())).toBe('TypeError');
  expect(error(()=>Path2D.prototype.rect.call(Object.create(Path2D.prototype),0,0,2,2))).toBe('TypeError');
});

test('copy and SVG construction produce independent reusable paths',()=>{
  const p=new Path2D('M2 2h6v6h-6z'),copy=new Path2D(p);
  p.rect(16,16,4,4);expect(bounds(copy)).toEqual([2,2,8,8]);
  expect(bounds(p)).toEqual([2,2,20,20]);
  const {ctx,node}=canvas();ctx.fillStyle='red';ctx.fill(copy);
  expect(pixel(ctx,4,4)).toEqual([255,0,0,255]);expect(pixel(ctx,18,18)[3]).toBe(0);
  node.width=24;resetCanvas(node);ctx.fillStyle='blue';ctx.fill(copy);
  expect(pixel(ctx,4,4)).toEqual([0,0,255,255]);
  const other=canvas().ctx;other.fill(copy);expect(pixel(other,4,4)[3]).toBe(255);
});

test('legitimate paths share private brands across interface factories',()=>{
  const Other=createPath2DInterface({getKit:()=>kit}).Path2D;
  const p=new Other();Path2D.prototype.rect.call(p,2,2,4,4);
  const copy=new Path2D(p),combined=new Path2D();combined.addPath(p,{e:8});
  const {ctx}=canvas();ctx.fill(copy);ctx.fill(combined);
  expect(pixel(ctx,4,4)[3]).toBe(255);expect(pixel(ctx,12,4)[3]).toBe(255);
});

test('constructor string conversion preserves exceptions and rejects Symbols',()=>{
  const sentinel={};let caught;try{new Path2D({toString(){throw sentinel;}});}catch(e){caught=e;}expect(caught).toBe(sentinel);
  expect(error(()=>new Path2D(Symbol()))).toBe('TypeError');
  expect(bounds(new Path2D({toString(){return 'M1 2h3v4z';}}))).toEqual([1,2,4,6]);
  expect(path2DRecord(new Path2D()).builder.isEmpty()).toBe(true);
});

test('path methods enforce required arguments and numeric conversion before mutation',()=>{
  const p=new Path2D();p.rect(1,1,2,2);const original=bounds(p);
  for(const method of ['moveTo','lineTo','rect','quadraticCurveTo','bezierCurveTo','arcTo','arc','ellipse','roundRect'])expect(error(()=>p[method]())).toBe('TypeError');
  expect(error(()=>p.moveTo(1n,2))).toBe('TypeError');expect(error(()=>p.lineTo(Symbol(),2))).toBe('TypeError');
  const order=[];p.rect({valueOf(){order.push('x');return NaN;}},{valueOf(){order.push('y');return 0;}},2,2);
  expect(order).toEqual(['x','y']);expect(bounds(p)).toEqual(original);
  expect(error(()=>p.arc(0,0,-1,0,1))).toBe('IndexSizeError');
  expect(error(()=>p.arcTo(1,2,3,4,-1))).toBe('IndexSizeError');
  expect(error(()=>p.ellipse(0,0,1,-1,0,0,1))).toBe('IndexSizeError');
  p.arc(NaN,0,-1,0,1);expect(bounds(p)).toEqual(original);
});

test('all CanvasPath geometry methods draw a closed path',()=>{
  const p=new Path2D();p.moveTo(2,2);p.lineTo(12,2);p.arcTo(16,2,16,6,4);
  p.bezierCurveTo(16,10,14,12,12,12);p.quadraticCurveTo(2,12,2,8);p.closePath();
  const {ctx}=canvas();ctx.fillStyle='lime';ctx.fill(p);
  expect(pixel(ctx,6,6)).toEqual([0,255,0,255]);expect(pixel(ctx,20,20)[3]).toBe(0);
});

test('arc and rotated ellipse connect to the current point and include full circles',()=>{
  const p=new Path2D();p.arc(6,6,4,0,2*Math.PI);p.ellipse(16,16,5,2,Math.PI/2,0,2*Math.PI);
  const {ctx}=canvas();ctx.fillStyle='blue';ctx.fill(p);
  expect(pixel(ctx,6,6)[2]).toBe(255);expect(pixel(ctx,16,12)[2]).toBe(255);
  expect(pixel(ctx,20,16)[3]).toBe(0);
});

test('opposite-direction integral arc turns still produce full circles',()=>{
  for(const [end,ccw] of [[2*Math.PI,false],[2*Math.PI,true],[-2*Math.PI,false],[-2*Math.PI,true],[4*Math.PI,true],[-4*Math.PI,false]]){
    const p=new Path2D();p.arc(10,10,6,0,end,ccw);const {ctx}=canvas();ctx.fill(p);
    expect(pixel(ctx,10,10)[3]).toBe(255);expect(pixel(ctx,20,20)[3]).toBe(0);
  }
});

test('zero-radius and zero-sweep geometry preserves connecting lines and ellipse extrema',()=>{
  const arc=new Path2D();arc.moveTo(1,1);arc.arc(8,9,0,0,1);expect(bounds(arc)).toEqual([1,1,8,9]);
  const zeroSweep=new Path2D();zeroSweep.moveTo(1,1);zeroSweep.arc(8,9,4,Math.PI/2,Math.PI/2);expect(bounds(zeroSweep)).toEqual([1,1,8,13]);
  const ellipse=new Path2D();ellipse.ellipse(10,10,0,5,0,0,2*Math.PI);expect(bounds(ellipse)).toEqual([10,5,10,15]);
  const rotated=new Path2D();rotated.ellipse(10,10,5,0,Math.PI/2,0,2*Math.PI);expect(bounds(rotated)).toEqual([10,5,10,15]);
  const rect=new Path2D();rect.rect(2,3,0,0);expect(path2DRecord(rect).builder.countPoints()).toBe(1);
});

test('rect and roundRect preserve negative dimensions and radius conversion',()=>{
  const p=new Path2D();p.rect(10,10,-8,-8);const {ctx}=canvas();ctx.fill(p);expect(pixel(ctx,4,4)[3]).toBe(255);
  const rounded=new Path2D();rounded.roundRect(20,20,-12,-12,[{x:3,y:2},1]);ctx.clearRect(0,0,24,24);ctx.fill(rounded);
  expect(pixel(ctx,14,14)[3]).toBe(255);expect(pixel(ctx,8,8)[3]).toBeLessThan(255);
  expect(error(()=>rounded.roundRect(0,0,4,4,[]))).toBe('RangeError');
  expect(error(()=>rounded.roundRect(0,0,4,4,-1))).toBe('RangeError');
  expect(error(()=>rounded.roundRect(0,0,4,4,[1n]))).toBe('TypeError');
});

test('addPath reads only DOMMatrix2DInit once in lexical order and accepts aliases',()=>{
  const p=new Path2D();p.rect(1,2,3,4);const out=new Path2D(),reads=[];
  const matrix={};for(const name of ['a','b','c','d','e','f','m11','m12','m21','m22','m41','m42'])Object.defineProperty(matrix,name,{get(){reads.push(name);return name==='e'?7:undefined;}});
  for(const name of ['is2D','m13','m44'])Object.defineProperty(matrix,name,{get(){throw Error('unexpected '+name);}});
  out.addPath(p,matrix);expect(bounds(out)).toEqual([8,2,11,6]);
  expect(reads).toEqual(['a','b','c','d','e','f','m11','m12','m21','m22','m41','m42']);
  const aliases=new Path2D();aliases.addPath(p,{m11:2,m22:3,m41:1,m42:2});expect(bounds(aliases)).toEqual([3,8,9,20]);
});

test('addPath supports self-add, reentrant getters, default dictionaries and nonfinite no-op',()=>{
  const p=new Path2D();p.rect(0,0,2,2);const out=new Path2D();
  out.addPath(p,{get a(){p.rect(5,5,2,2);return 1;}});expect(bounds(out)).toEqual([0,0,7,7]);
  out.addPath(out,{e:10});expect(bounds(out)).toEqual([0,0,17,7]);
  const before=path2DRecord(out).builder.countPoints();out.addPath(p,{a:NaN,m11:NaN});out.addPath(p,{e:Infinity});
  expect(path2DRecord(out).builder.countPoints()).toBe(before);
  expect(error(()=>out.addPath(p,{a:1,m11:2}))).toBe('TypeError');
  expect(error(()=>out.addPath(p,1))).toBe('TypeError');expect(error(()=>out.addPath({ge(){throw Error('do not call');}}))).toBe('TypeError');
  new Path2D().addPath(p,null);new Path2D().addPath(p,[]);
});

test('fill stroke and clip overloads preserve the current path and fill rule',()=>{
  const p=new Path2D();p.rect(2,2,16,16);p.rect(6,6,8,8);
  const {ctx}=canvas();ctx.rect(20,20,3,3);ctx.fillStyle='red';ctx.fill(p,'evenodd');
  expect(pixel(ctx,3,3)).toEqual([255,0,0,255]);expect(pixel(ctx,10,10)[3]).toBe(0);
  ctx.fillStyle='blue';ctx.fill();expect(pixel(ctx,21,21)).toEqual([0,0,255,255]);
  ctx.clearRect(0,0,24,24);ctx.fill(p);expect(pixel(ctx,10,10)[3]).toBe(255);
  ctx.clearRect(0,0,24,24);ctx.save();ctx.clip(p,'evenodd');ctx.fillRect(0,0,24,24);ctx.restore();
  expect(pixel(ctx,3,3)[3]).toBe(255);expect(pixel(ctx,10,10)[3]).toBe(0);
  const line=new Path2D();line.moveTo(2,10);line.lineTo(20,10);ctx.clearRect(0,0,24,24);ctx.lineWidth=4;ctx.strokeStyle='lime';ctx.stroke(line);
  expect(pixel(ctx,10,10)).toEqual([0,255,0,255]);
});

test('draw conversion completes before canvas reset and never invokes an author native protocol',()=>{
  const p=new Path2D();p.rect(2,2,4,4);const {ctx,node}=canvas();
  ctx.fill(p,{toString(){node.width=24;resetCanvas(node);ctx.fillStyle='red';p.rect(10,10,2,2);return 'nonzero';}});
  expect(pixel(ctx,11,11)).toEqual([255,0,0,255]);
  const fake={ge(){throw Error('unsafe native access');}};
  expect(error(()=>ctx.fill(fake))).toBe('TypeError');expect(error(()=>ctx.clip(fake))).toBe('TypeError');expect(error(()=>ctx.stroke(fake))).toBe('TypeError');
  for(const method of ['fill','clip'])expect(error(()=>ctx[method](p,'EvenOdd'))).toBe('TypeError');
});

test('empty Path2D with copy and filters does not clear the destination',()=>{
  const {ctx}=canvas();ctx.fillStyle='red';ctx.fillRect(0,0,24,24);ctx.globalCompositeOperation='copy';ctx.filter='blur(2px)';
  ctx.fill(new Path2D());ctx.stroke(new Path2D());
  expect(pixel(ctx,10,10)).toEqual([255,0,0,255]);
});

test('drawing snapshots are deleted on success and native exceptions',()=>{
  const p=new Path2D();p.rect(2,2,4,4);const builder=path2DRecord(p).builder;
  const original=builder.snapshot;let deleted=0,throwing=false;
  builder.snapshot=function(){const path=original.call(this),remove=path.delete.bind(path);path.delete=()=>{deleted++;remove();};if(throwing)path.setFillType=()=>{throw new Error('native drawing failure');};return path;};
  try{const {ctx}=canvas();ctx.fill(p);ctx.stroke(p);ctx.clip(p);expect(deleted).toBe(3);
    throwing=true;expect(()=>ctx.fill(p)).toThrow('native drawing failure');expect(deleted).toBe(4);
  }finally{builder.snapshot=original;}
});

test('Path2D cannot be structured cloned or stored as an empty IndexedDB object',()=>{
  const p=new Path2D();
  for(const value of [p,{nested:p},new Map([[p,p]])]){
    expect(error(()=>structuredClone(value))).toBe('DataCloneError');
    expect(error(()=>prepareIDBValue(value))).toBe('DataCloneError');
  }
});

test('failed construction deletes both its new builder and borrowed snapshot',()=>{
  let deletedBuilders=0,deletedPaths=0;
  const fake={PathBuilder:class{addPath(){throw Error('add failed');}delete(){deletedBuilders++;}},Path:{MakeFromSVGString(){return {delete(){deletedPaths++;}};}}};
  const P=createPath2DInterface({getKit:()=>fake}).Path2D;
  expect(()=>new P('M0 0')).toThrow('add failed');
  expect([deletedBuilders,deletedPaths]).toEqual([1,1]);
});

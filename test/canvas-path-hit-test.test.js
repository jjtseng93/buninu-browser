import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {createPath2DInterface,path2DRecord} from '../lib/renderer/canvas-path2d.js';
import {canvasContext,disposeDocumentCanvases,resetCanvas,setCanvasKit} from '../lib/renderer/canvas-2d.js';
let kit,Path2D;
const documents=[];
beforeAll(async()=>{
  kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});
  setCanvasKit(kit);Path2D=createPath2DInterface({getKit:()=>kit}).Path2D;
});
afterEach(()=>{for(const document of documents.splice(0))disposeDocumentCanvases(document);});
function canvas(width=32,height=32){const ownerDocument={};documents.push(ownerDocument);const node={width,height,tagName:'CANVAS',ownerDocument};return {node,ctx:canvasContext(node,'2d',{canvas:node})};}
const error=fn=>{try{fn();return null;}catch(e){return e.name;}};
function rectangle(){const p=new Path2D();p.rect(2,2,20,20);return p;}

test('fill hit testing accepts default rules for current and private reusable paths',()=>{
  const {ctx}=canvas(),p=rectangle();ctx.rect(2,2,20,20);
  expect([ctx.isPointInPath(4,4),ctx.isPointInPath(30,30),ctx.isPointInPath(p,4,4),ctx.isPointInPath(p,30,30)]).toEqual([true,false,true,false]);
  p.rect(6,6,8,8);ctx.rect(6,6,8,8);
  expect([ctx.isPointInPath(10,10,'nonzero'),ctx.isPointInPath(10,10,'evenodd'),ctx.isPointInPath(p,10,10,'nonzero'),ctx.isPointInPath(p,10,10,'evenodd')]).toEqual([true,false,true,false]);
  // Fill-rule changes belong to the snapshot, not the stored path/builder.
  expect([ctx.isPointInPath(10,10),ctx.isPointInPath(p,10,10)]).toEqual([true,true]);
  ctx.fillStyle='red';ctx.fill(p);expect([...ctx.getImageData(10,10,1,1).data]).toEqual([255,0,0,255]);
});

test('hit-test overload resolution enforces arity and never calls native-looking author methods',()=>{
  const {ctx}=canvas(),p=rectangle();ctx.rect(2,2,20,20);let nativeCalls=0;
  const fake={ge(){nativeCalls++;},copy(){nativeCalls++;}};
  for(const method of ['isPointInPath','isPointInStroke']){
    expect(error(()=>ctx[method]())).toBe('TypeError');expect(error(()=>ctx[method](1))).toBe('TypeError');
    expect(error(()=>ctx[method](fake,4,4,'nonzero'))).toBe('TypeError');
  }
  expect(error(()=>ctx.isPointInPath(4,4,'nonzero',undefined))).toBe('TypeError');
  expect(error(()=>ctx.isPointInStroke(4,4,undefined))).toBe('TypeError');
  expect(ctx.isPointInPath(p,4,4,undefined,Symbol())).toBe(true);
  expect(ctx.isPointInStroke(p,2,4,Symbol())).toBe(true);
  // A Path2D in a two-argument call still occupies the numeric overload.
  expect(ctx.isPointInPath(p,4)).toBe(false);p.valueOf=()=>4;
  expect(ctx.isPointInPath(p,4)).toBe(true);
  expect(ctx.isPointInPath({valueOf:()=>4},4,'nonzero')).toBe(true);
  expect(nativeCalls).toBe(0);
});

test('all conversions finish in argument order before finite-coordinate checks',()=>{
  const {ctx}=canvas(),p=rectangle(),order=[];
  expect(ctx.isPointInPath(p,{valueOf(){order.push('x');return NaN;}},{valueOf(){order.push('y');return 4;}},{toString(){order.push('rule');return 'nonzero';}})).toBe(false);
  expect(order).toEqual(['x','y','rule']);
  for(const value of [Symbol(),1n,{valueOf:()=>1n}])expect(error(()=>ctx.isPointInPath(p,value,4))).toBe('TypeError');
  expect(error(()=>ctx.isPointInPath(p,NaN,4,Symbol()))).toBe('TypeError');
  expect(error(()=>ctx.isPointInPath(NaN,4,'invalid'))).toBe('TypeError');
  expect(ctx.isPointInStroke(p,Infinity,4)).toBe(false);
  const sentinel={};let caught;try{ctx.isPointInStroke(p,{valueOf(){throw sentinel;}},4);}catch(e){caught=e;}expect(caught).toBe(sentinel);
});

test('author conversions can reset the canvas and mutate paths before a hit-test snapshot',()=>{
  const {ctx,node}=canvas(),p=new Path2D();p.rect(20,20,4,4);
  const x={valueOf(){node.width=32;resetCanvas(node);p.rect(2,2,4,4);ctx.translate(10,0);return 13;}};
  expect(ctx.isPointInPath(p,x,3)).toBe(true);
  ctx.resetTransform();ctx.beginPath();ctx.rect(20,20,4,4);
  expect(ctx.isPointInPath({valueOf(){ctx.beginPath();ctx.rect(2,2,4,4);return 3;}},3)).toBe(true);
  expect(ctx.isPointInPath(21,21)).toBe(false);
  const saved=ctx.isPointInStroke;
  node.width=32;resetCanvas(node);ctx.lineWidth=8;ctx.moveTo(2,10);ctx.lineTo(20,10);
  expect(saved(10,13)).toBe(true);
});

test('coordinates are canvas-space and transforms do not retroactively move the current path',()=>{
  const {ctx}=canvas(),p=new Path2D();p.rect(0,0,20,20);
  ctx.rect(50,0,20,20);ctx.translate(50,0);
  expect([-40,10,49,51,69,71].map(x=>ctx.isPointInPath(x,10))).toEqual([false,false,false,true,true,false]);
  expect([ctx.isPointInPath(p,10,10),ctx.isPointInPath(p,60,10)]).toEqual([false,true]);
  ctx.beginPath();ctx.scale(2,3);ctx.rect(0,0,10,10);
  expect([ctx.isPointInPath(60,20),ctx.isPointInPath(75,20),ctx.isPointInPath(p,80,40)]).toEqual([true,false,true]);
  const segment=new Path2D();segment.moveTo(0,5);segment.lineTo(10,5);ctx.lineWidth=2;
  expect([ctx.isPointInStroke(segment,60,16),ctx.isPointInStroke(segment,60,20)]).toEqual([true,false]);
});

test('hit tests ignore clipping, alpha and zero bitmap dimensions',()=>{
  const {ctx}=canvas(0,0),p=rectangle();ctx.rect(2,2,20,20);ctx.lineWidth=4;
  ctx.globalAlpha=0;const clip=new Path2D();clip.rect(100,100,1,1);ctx.clip(clip);
  expect([ctx.isPointInPath(4,4),ctx.isPointInPath(p,4,4),ctx.isPointInStroke(2,4),ctx.isPointInStroke(p,2,4)]).toEqual([true,true,true,true]);
  expect([ctx.isPointInPath(new Path2D(),0,0),ctx.isPointInStroke(new Path2D(),0,0)]).toEqual([false,false]);
});

test('singular transforms return false without attempting to invert a missing matrix',()=>{
  const {ctx}=canvas(),p=rectangle();ctx.rect(2,2,20,20);ctx.scale(0,1);
  expect([ctx.isPointInPath(4,4),ctx.isPointInPath(p,4,4),ctx.isPointInStroke(2,4),ctx.isPointInStroke(p,2,4)]).toEqual([false,false,false,false]);
  // Web IDL conversion still runs before this geometric early return.
  expect(error(()=>ctx.isPointInPath(p,4,4,'invalid'))).toBe('TypeError');
});

test('stroke hit tests use current line width and cap for both path kinds',()=>{
  const {ctx}=canvas(),p=new Path2D();p.moveTo(10,10);p.lineTo(20,10);ctx.moveTo(10,10);ctx.lineTo(20,10);ctx.lineWidth=4;
  for(const path of [null,p]){
    const hit=(x,y)=>path?ctx.isPointInStroke(path,x,y):ctx.isPointInStroke(x,y);
    ctx.lineCap='butt';expect([hit(15,11),hit(15,13),hit(9,10)]).toEqual([true,false,false]);
    ctx.lineCap='square';expect([hit(9,10),hit(8.2,11.8)]).toEqual([true,true]);
    ctx.lineCap='round';expect([hit(9,10),hit(8.2,11.8)]).toEqual([true,false]);
  }
});

test('stroke hit tests distinguish joins and miter limits',()=>{
  const {ctx}=canvas(),p=new Path2D();p.moveTo(10,20);p.lineTo(10,10);p.lineTo(20,10);ctx.lineWidth=4;
  ctx.lineJoin='miter';ctx.miterLimit=10;expect(ctx.isPointInStroke(p,8.2,8.2)).toBe(true);
  ctx.lineJoin='bevel';expect(ctx.isPointInStroke(p,8.2,8.2)).toBe(false);
  ctx.lineJoin='round';expect(ctx.isPointInStroke(p,8.2,8.2)).toBe(false);expect(ctx.isPointInStroke(p,8.8,8.8)).toBe(true);
  ctx.lineJoin='miter';ctx.miterLimit=1;expect(ctx.isPointInStroke(p,8.2,8.2)).toBe(false);
});

test('native two-interval dash and offset hit tests agree for current and reusable paths',()=>{
  const {ctx}=canvas(),p=new Path2D();p.moveTo(0,10);p.lineTo(40,10);ctx.moveTo(0,10);ctx.lineTo(40,10);ctx.lineWidth=2;ctx.setLineDash([4,4]);
  for(const path of [null,p]){
    const hit=x=>path?ctx.isPointInStroke(path,x,10):ctx.isPointInStroke(x,10);
    ctx.lineDashOffset=0;expect([hit(2),hit(6),hit(10)]).toEqual([true,false,true]);
    ctx.lineDashOffset=4;expect([hit(2),hit(6),hit(10)]).toEqual([false,true,false]);
    ctx.lineDashOffset=-4;expect([hit(2),hit(6),hit(10)]).toEqual([false,true,false]);
  }
  ctx.lineDashOffset=0;ctx.setLineDash([0,0]);expect(ctx.isPointInStroke(p,6,10)).toBe(true);
  ctx.setLineDash([4,0]);expect(ctx.isPointInStroke(p,6,10)).toBe(true);
});

test('dash lengths scale with the current transform rather than the query point',()=>{
  const {ctx}=canvas(),p=new Path2D();p.moveTo(0,5);p.lineTo(20,5);ctx.scale(2,3);ctx.moveTo(0,5);ctx.lineTo(20,5);ctx.lineWidth=2;ctx.setLineDash([4,4]);
  expect([ctx.isPointInStroke(p,4,15),ctx.isPointInStroke(p,12,15),ctx.isPointInStroke(4,15),ctx.isPointInStroke(12,15)]).toEqual([true,false,true,false]);
});

test('hit-test snapshots, dashed paths and outlines are released on success and exceptions',()=>{
  const {ctx}=canvas(),p=new Path2D();p.moveTo(0,10);p.lineTo(30,10);ctx.lineWidth=4;
  const builder=path2DRecord(p).builder,original=builder.snapshot,resources=[];let failure=null;
  const track=path=>{if(path)resources.push(path);return path;};
  builder.snapshot=function(){
    const path=track(original.call(this)),dash=path.makeDashed.bind(path),stroke=path.makeStroked.bind(path);
    path.makeDashed=(...args)=>{if(failure==='dash')throw Error('dash failure');const dashed=track(dash(...args));if(dashed){const make= dashed.makeStroked.bind(dashed);dashed.makeStroked=(...args)=>{if(failure==='stroke')throw Error('stroke failure');const outline=track(make(...args));if(outline&&failure==='contains')outline.contains=()=>{throw Error('contains failure');};return outline;};}return dashed;};
    path.makeStroked=(...args)=>{if(failure==='stroke')throw Error('stroke failure');const outline=track(stroke(...args));if(outline&&failure==='contains')outline.contains=()=>{throw Error('contains failure');};return outline;};
    return path;
  };
  try{
    ctx.isPointInPath(p,2,10);ctx.isPointInStroke(p,2,10);ctx.setLineDash([4,4]);ctx.isPointInStroke(p,2,10);
    for(failure of ['dash','stroke','contains'])expect(()=>ctx.isPointInStroke(p,2,10)).toThrow(failure+' failure');
    expect(resources.length).toBeGreaterThan(8);expect(resources.every(path=>path.isDeleted())).toBe(true);
  }finally{builder.snapshot=original;for(const resource of resources)if(!resource.isDeleted())resource.delete();}
});

test('point-sized paths with non-butt caps leave the destination untouched',()=>{
  const {ctx}=canvas();
  ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=8;
  for(const path of [ctx,new Path2D()]){
    path.moveTo(10,10);path.lineTo(10,10);path.closePath();
    if(path===ctx)ctx.stroke();else ctx.stroke(path);
    expect(ctx.getImageData(10,10,1,1).data[3]).toBe(0);
  }
  ctx.lineTo(20,10);ctx.stroke();
  expect(ctx.getImageData(15,10,1,1).data[3]).toBe(255);
});

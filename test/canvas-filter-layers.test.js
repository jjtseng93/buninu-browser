import {afterEach, beforeAll, expect, test} from 'bun:test';
import {captureQmlDomImage} from '../lib/qml/canvas-dom.js';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {canvasContext, canvasResource, disposeDocumentCanvases, setCanvasKit} from '../lib/renderer/canvas-2d.js';

const documents=[];
let kit;
beforeAll(async()=>{kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});setCanvasKit(kit);});
afterEach(()=>{for(const document of documents.splice(0))disposeDocumentCanvases(document);});
function setup(width=12,height=8){
  const ownerDocument={};documents.push(ownerDocument);
  const node={width,height,ownerDocument,tagName:'CANVAS'};
  return {node,ctx:canvasContext(node,'2d',{canvas:node,resolveImage:source=>canvasResource(source)})};
}
const pixel=(ctx,x=0,y=0)=>[...ctx.getImageData(x,y,1,1).data];

test('canvas filters validate CSS, preserve their source text, and restore/reset rendering state',()=>{
  const {ctx}=setup();
  expect(ctx.filter).toBe('none');
  ctx.filter='invert(1)';ctx.filter='not-a-filter';
  expect(ctx.filter).toBe('invert(1)');
  ctx.save();ctx.filter='opacity(0)';ctx.restore();
  ctx.fillStyle='red';ctx.fillRect(0,0,4,4);
  expect(pixel(ctx,1,1)).toEqual([0,255,255,255]);
  ctx.reset();expect(ctx.filter).toBe('none');
  ctx.fillStyle='red';ctx.fillRect(0,0,4,4);
  expect(pixel(ctx,1,1)).toEqual([255,0,0,255]);
});

test('canvas filter functions compose in declared order for paths, rectangles and image sources',()=>{
  const {ctx}=setup(),source=setup();
  source.ctx.fillStyle='red';source.ctx.fillRect(0,0,12,8);
  ctx.filter='brightness(0.5) invert(1)';
  ctx.fillStyle='red';ctx.fillRect(0,0,4,4);
  ctx.beginPath();ctx.rect(4,0,4,4);ctx.fill();
  ctx.drawImage(source.node,8,0,4,4);
  for(const x of [1,5,9]){
    const rgba=pixel(ctx,x,1);
    expect(rgba[0]).toBeGreaterThanOrEqual(127);expect(rgba[0]).toBeLessThanOrEqual(128);
    expect(rgba.slice(1)).toEqual([255,255,255]);
  }
});

test('context filter and alpha apply to the whole layer once and reset only inside it',()=>{
  const {ctx}=setup();
  ctx.globalAlpha=.5;ctx.filter='opacity(0.5)';ctx.beginLayer();
  expect([ctx.globalAlpha,ctx.filter]).toEqual([1,'none']);
  ctx.fillStyle='red';ctx.fillRect(0,0,8,8);
  ctx.fillStyle='blue';ctx.fillRect(4,0,8,8);
  ctx.endLayer();
  expect(pixel(ctx,2,2)).toEqual([255,0,0,64]);
  expect(pixel(ctx,6,2)).toEqual([0,0,255,64]);
  expect([ctx.globalAlpha,ctx.filter]).toEqual([.5,'opacity(0.5)']);
});

test('context filtering precedes shadow generation and preserves shadow color',()=>{
  for(const layer of [false,true]){
    const {ctx}=setup();ctx.filter='invert(1)';
    ctx.shadowColor='blue';ctx.shadowOffsetX=4;
    if(layer)ctx.beginLayer();
    ctx.fillStyle='red';ctx.fillRect(0,0,4,4);
    if(layer)ctx.endLayer();
    expect(pixel(ctx,1,1)).toEqual([0,255,255,255]);
    expect(pixel(ctx,5,1)).toEqual([0,0,255,255]);
  }
});

test('filter input outside the canvas or ancestor clip can contribute to visible output',()=>{
  for(const layer of [false,true]){
    const {ctx}=setup();ctx.filter='blur(2px)';
    if(layer)ctx.beginLayer();
    ctx.fillStyle='red';ctx.fillRect(-3,0,3,8);
    if(layer)ctx.endLayer();
    expect(pixel(ctx,0,4)[3]).toBeGreaterThan(0);
  }
  const {ctx}=setup();ctx.beginPath();ctx.rect(4,0,4,8);ctx.clip();
  ctx.filter='blur(2px)';ctx.fillStyle='red';ctx.fillRect(2,0,2,8);
  expect(pixel(ctx,3,4)[3]).toBe(0);
  expect(pixel(ctx,4,4)[3]).toBeGreaterThan(0);
});

test('clearRect and putImageData ignore filter while invalid or empty filtered copy draws are no-ops',()=>{
  const {ctx}=setup();ctx.fillStyle='blue';ctx.fillRect(0,0,12,8);
  ctx.filter='blur(2px)';ctx.globalCompositeOperation='copy';
  ctx.fillRect(NaN,0,4,4);expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.fillRect(0,0,0,4);expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.beginPath();ctx.fill();expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.lineWidth=8;ctx.stroke();expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.moveTo(2,2);ctx.stroke();expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.lineTo(2,2);ctx.stroke();expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.beginPath();ctx.moveTo(2,2);ctx.lineTo(4,4);ctx.fill();
  expect(pixel(ctx,1,1)).toEqual([0,0,255,255]);
  ctx.filter='opacity(0)';
  const data=ctx.createImageData(1,1);data.data.set([255,0,0,255]);ctx.putImageData(data,0,0);
  expect(pixel(ctx)).toEqual([255,0,0,255]);
  ctx.clearRect(0,0,1,1);expect(pixel(ctx)).toEqual([0,0,0,0]);
});

test('filter option getters may reset the canvas before a new layer is acquired',()=>{
  const {ctx}=setup();ctx.globalAlpha=.2;ctx.beginLayer();
  ctx.beginLayer({get filter(){ctx.reset();return 'invert(1)';}});
  ctx.fillStyle='red';ctx.fillRect(0,0,4,4);ctx.endLayer();
  expect(pixel(ctx,1,1)).toEqual([0,255,255,255]);
  expect(ctx.globalAlpha).toBe(1);
  expect(()=>ctx.endLayer()).toThrow();
});

test('filtered numeric argument conversion may reset the canvas without using its discarded context',()=>{
  const {ctx}=setup();ctx.filter='invert(1)';ctx.fillStyle='red';
  ctx.fillRect({valueOf(){ctx.reset();return 0;}},0,4,4);
  expect(ctx.filter).toBe('none');
  expect(pixel(ctx,1,1)).toEqual([0,0,0,255]);
});


test('recorded filter bounds are computed rather than retaining the initial cull rectangle',()=>{
  const largest=3.4028234663852886e38;
  function record(computeBounds,draw){
    const recorder=new kit.PictureRecorder();let picture;
    const paint=new kit.Paint();
    try{
      const canvas=recorder.beginRecording(kit.LTRBRect(-largest,-largest,largest,largest),computeBounds);
      canvas.save();canvas.translate(2,3);
      if(draw)canvas.drawRect(kit.XYWHRect(0,0,4,5),paint);
      canvas.restore();picture=recorder.finishRecordingAsPicture();
      return [...picture.cullRect()];
    }finally{picture?.delete();paint.delete();recorder.delete();}
  }
  expect(record(false,true)).toEqual([-largest,-largest,largest,largest]);
  expect(record(true,true)).toEqual([2,3,6,8]);
  const empty=record(true,false);
  expect(empty[2]>empty[0]&&empty[3]>empty[1]).toBe(false);
});

test('filtered strokes with one zero bounds dimension still draw and composite',()=>{
  const {ctx}=setup();ctx.fillStyle='blue';ctx.fillRect(0,0,12,8);
  ctx.filter='opacity(1)';ctx.globalCompositeOperation='copy';ctx.strokeStyle='red';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(2,4);ctx.lineTo(10,4);ctx.stroke();
  expect(pixel(ctx,6,4)).toEqual([255,0,0,255]);
  expect(pixel(ctx,0,0)).toEqual([0,0,0,0]);
});


test('filter rejects Symbol conversion without changing the previous filter',()=>{
 const {ctx}=setup();ctx.filter='invert(1)';
 expect(()=>{ctx.filter=Symbol('invert(1)')}).toThrow(TypeError);
 expect(ctx.filter).toBe('invert(1)');
});

test('zero-blur offset shadows work for rectangles, paths and images inside and outside layers',()=>{
 for(const layer of [false,true])for(const kind of ['rect','path','image']){
  const {ctx}=setup(),source=setup(4,4);source.ctx.fillStyle='red';source.ctx.fillRect(0,0,4,4);
  if(layer)ctx.beginLayer();
  ctx.fillStyle='red';ctx.shadowColor='blue';ctx.shadowOffsetX=4;
  if(kind==='rect')ctx.fillRect(0,0,4,4);
  else if(kind==='path'){ctx.beginPath();ctx.rect(0,0,4,4);ctx.fill()}
  else ctx.drawImage(source.node,0,0);
  if(layer)ctx.endLayer();
  expect(pixel(ctx,1,1)).toEqual([255,0,0,255]);
  expect(pixel(ctx,5,1)).toEqual([0,0,255,255]);
 }
});

test('QML ephemeral DOM image sources participate in the same filter and shadow pipeline',()=>{
 const {node,ctx}=setup();const document=node.ownerDocument;
 const source={nodeType:1,ownerDocument:document,isConnected:true,contains:()=>false};
 const root={id:1,domNode:source,children:[],style:{}};
 const make=()=>captureQmlDomImage(source,{document,kit,resources:new Map(),isOriginClean:()=>true,
  tree:{root,nodesById:new Map([[1,root]])},layout:{boxes:[{nodeId:1,x:0,y:0,width:4,height:4,style:{}}],fragments:[],width:4,height:4},
  paint(canvas){canvas.clear(kit.RED)}
 });
 canvasContext(node,'2d',{canvas:node,resolveImage:image=>image===source?make():canvasResource(image)});
 ctx.filter='invert(1)';ctx.shadowColor='blue';ctx.shadowOffsetX=4;ctx.drawImage(source,0,0);
 expect(pixel(ctx,1,1)).toEqual([0,255,255,255]);
 expect(pixel(ctx,5,1)).toEqual([0,0,255,255]);
});

test('Porter-Duff modes composite the transparent source across the clip and retain saved state',()=>{
  for (const mode of ['source-in','source-out','destination-in','destination-atop','copy']) {
    const {ctx}=setup();
    ctx.fillStyle='red';ctx.fillRect(0,0,12,8);
    ctx.save();
    ctx.beginPath();ctx.rect(2,0,8,8);ctx.clip();
    ctx.globalCompositeOperation=mode;
    ctx.translate(3,0);
    ctx.globalAlpha=0.5;
    ctx.fillStyle='blue';ctx.fillRect(0,0,3,8);
    expect(pixel(ctx,1,0)).toEqual([255,0,0,255]);
    expect(pixel(ctx,7,0)).toEqual([0,0,0,0]);
    const alpha=pixel(ctx,4,0)[3];
    expect(Math.abs(alpha - (mode==='source-out'?0:128))).toBeLessThanOrEqual(1);
    ctx.restore();
    expect(ctx.globalCompositeOperation).toBe('source-over');
    ctx.fillRect(6,0,1,1);
    expect(pixel(ctx,1,0)).toEqual([255,0,0,255]);
  }
});

test('blank canvas sources respect clipping without acquiring a context or accepting empty rectangles',()=>{
  const source = {blankCanvas:true,width:4,height:4};
  const {node,ctx}=setup();
  canvasContext(node,'2d',{canvas:node,resolveImage:()=>source});
  ctx.fillStyle='red';ctx.fillRect(0,0,12,8);
  ctx.beginPath();ctx.rect(0,0,6,8);ctx.clip();
  ctx.globalCompositeOperation='copy';
  ctx.drawImage(source,0,0,0,3);
  ctx.drawImage(source,4,0,1,1,0,0,1,1);
  expect(pixel(ctx,2,2)).toEqual([255,0,0,255]);
  ctx.drawImage(source,0,0);
  expect(pixel(ctx,2,2)).toEqual([0,0,0,0]);
  expect(pixel(ctx,9,2)).toEqual([255,0,0,255]);
});

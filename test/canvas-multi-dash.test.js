import {afterEach,beforeAll,expect,test} from 'bun:test';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
import {createPath2DInterface,path2DRecord} from '../lib/renderer/canvas-path2d.js';
import {canvasContext,disposeDocumentCanvases,setCanvasKit} from '../lib/renderer/canvas-2d.js';
let kit,Path2D;
const documents=[];
beforeAll(async()=>{
  kit=await CanvasKitInit({wasmBinary:await Bun.file(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url)).arrayBuffer()});
  setCanvasKit(kit);Path2D=createPath2DInterface({getKit:()=>kit}).Path2D;
});
afterEach(()=>{for(const document of documents.splice(0))disposeDocumentCanvases(document);});
function context(){const ownerDocument={};documents.push(ownerDocument);const node={width:80,height:80,tagName:'CANVAS',ownerDocument};return canvasContext(node,'2d',{canvas:node});}
function both(ctx,draw){const path=new Path2D();draw(ctx);draw(path);return [null,path];}
const strokeHit=(ctx,path,x,y)=>path?ctx.isPointInStroke(path,x,y):ctx.isPointInStroke(x,y);

test('multi-entry stroke hit tests reject gaps for current paths and Path2D',()=>{
  const ctx=context(),paths=both(ctx,p=>{p.moveTo(0,10);p.lineTo(60,10);});
  ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);
  for(const path of paths){
    ctx.lineDashOffset=0;expect([2,6,9,13,18].map(x=>strokeHit(ctx,path,x,10))).toEqual([true,false,true,false,true]);
    ctx.lineDashOffset=4;expect([2,6,9,13,18].map(x=>strokeHit(ctx,path,x,10))).toEqual([false,true,false,true,false]);
    // x=6 is the inclusive end of the on segment. Check its interior and
    // the following gap separately (confirmed against desktop Chromium).
    expect([5.75,6.25].map(x=>strokeHit(ctx,path,x,10))).toEqual([true,false]);
    ctx.lineDashOffset=-4;expect([2,6,9,13,18].map(x=>strokeHit(ctx,path,x,10))).toEqual([false,true,false,true,false]);
  }
});

test('odd sequences and each new contour restart at the requested phase',()=>{
  const ctx=context(),paths=both(ctx,p=>{p.moveTo(0,10);p.lineTo(30,10);p.moveTo(3,20);p.lineTo(33,20);});
  ctx.lineWidth=2;ctx.setLineDash([4,2,3]);
  for(const path of paths)for(const y of [10,20]){
    const origin=y===10?0:3;
    expect([2,5,7,11,14,17,20].map(x=>strokeHit(ctx,path,x+origin,y))).toEqual([true,false,true,false,true,false,true]);
  }
});

test('multi-entry dash lengths and caps follow the current transform',()=>{
  const ctx=context(),path=new Path2D();path.moveTo(0,10);path.lineTo(30,10);
  ctx.scale(2,3);ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);
  ctx.moveTo(0,10);ctx.lineTo(30,10);
  for(const item of [null,path]){
    expect([strokeHit(ctx,item,4,30),strokeHit(ctx,item,12,30),strokeHit(ctx,item,18,30)]).toEqual([true,false,true]);
    ctx.lineCap='round';expect(strokeHit(ctx,item,9,30)).toBe(true);expect(strokeHit(ctx,item,12,30)).toBe(false);ctx.lineCap='butt';
  }
});

test('dash crossing a closed-contour seam preserves its join instead of two caps',()=>{
  const ctx=context(),paths=both(ctx,p=>p.rect(10,10,40,40));ctx.lineWidth=4;ctx.lineCap='butt';ctx.setLineDash([15,5,10,20]);
  for(const path of paths){
    ctx.lineJoin='miter';expect(strokeHit(ctx,path,8.5,8.5)).toBe(true);
    ctx.lineJoin='bevel';expect(strokeHit(ctx,path,8.5,8.5)).toBe(false);
    expect(strokeHit(ctx,path,27,10)).toBe(false);expect(strokeHit(ctx,path,35,10)).toBe(true);
  }
});

test('zero on lengths retain round caps and all-zero patterns remain solid',()=>{
  const ctx=context(),paths=both(ctx,p=>{p.moveTo(10,10);p.lineTo(70,10);});ctx.lineWidth=4;ctx.setLineDash([0,8,2,6]);
  for(const path of paths){
    ctx.lineCap='round';expect([strokeHit(ctx,path,11,10),strokeHit(ctx,path,14,10),strokeHit(ctx,path,19,10)]).toEqual([true,false,true]);
    ctx.lineCap='butt';expect(strokeHit(ctx,path,11,10)).toBe(false);
    ctx.setLineDash([0,0,0,0]);expect(strokeHit(ctx,path,14,10)).toBe(true);ctx.setLineDash([0,8,2,6]);
  }
});

test('a single zero-length line preserves caps only in the on phase',()=>{
  const ctx=context(),paths=both(ctx,p=>{p.moveTo(20,20);p.lineTo(20,20);});ctx.lineWidth=4;ctx.setLineDash([4,4,2,6]);
  for(const path of paths)for(const cap of ['round','square']){
    ctx.lineCap=cap;ctx.lineDashOffset=0;expect(strokeHit(ctx,path,20.5,20)).toBe(true);
    ctx.lineDashOffset=6;expect(strokeHit(ctx,path,20.5,20)).toBe(false);
  }
});

test('the native zero-length preparation is released after success and iterator failure',()=>{
  const ctx=context(),path=new Path2D();path.moveTo(20,20);path.lineTo(20,20);ctx.lineWidth=4;ctx.lineCap='round';ctx.setLineDash([4,4,2,6]);
  const builder=path2DRecord(path).builder,snapshot=builder.snapshot,Iterator=kit.ContourMeasureIter,resources=[],sentinel=new Error('iterator failure');
  builder.snapshot=function(){
    const input=snapshot.call(this),prepare=input.makeDashed.bind(input);resources.push(input);
    input.makeDashed=(...args)=>{const prepared=prepare(...args);if(prepared)resources.push(prepared);return prepared;};return input;
  };
  try{
    expect(ctx.isPointInStroke(path,20.5,20)).toBe(true);
    kit.ContourMeasureIter=function(){throw sentinel;};
    expect(()=>ctx.isPointInStroke(path,20.5,20)).toThrow(sentinel);
    expect(resources.length).toBe(4);expect(resources.every(resource=>resource.isDeleted())).toBe(true);
  }finally{
    builder.snapshot=snapshot;kit.ContourMeasureIter=Iterator;
    for(const resource of resources)if(!resource.isDeleted())resource.delete();
  }
});

test('curve and closed-path multi-dash hit tests agree with opaque native drawing interiors',()=>{
  const ctx=context(),path=new Path2D();path.moveTo(8,20);path.bezierCurveTo(10,3,55,42,68,18);path.moveTo(14,45);path.quadraticCurveTo(32,22,62,48);path.lineTo(50,70);path.closePath();
  ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='miter';ctx.setLineDash([9,4,3,7]);ctx.lineDashOffset=-5;ctx.stroke(path);
  const pixels=ctx.getImageData(0,0,80,80).data;let tested=0,on=0,off=0;
  // Only inspect centers whose surrounding pixel neighborhood is fully
  // opaque or fully transparent; anti-aliasing coverage is not hit geometry.
  for(let y=2;y<78;y+=2)for(let x=2;x<78;x+=2){
    const alpha=pixels[(y*80+x)*4+3];if(alpha!==0&&alpha!==255)continue;
    let interior=true;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(pixels[((y+dy)*80+x+dx)*4+3]!==alpha)interior=false;
    if(!interior)continue;
    expect(ctx.isPointInStroke(path,x+.5,y+.5)).toBe(alpha===255);tested++;if(alpha)on++;else off++;
  }
  expect(tested).toBeGreaterThan(100);expect(on).toBeGreaterThan(5);expect(off).toBeGreaterThan(100);
});

test('multi-dash conversion preserves original paths and ignores canvas clipping',()=>{
  const ctx=context(),path=new Path2D();path.moveTo(0,10);path.lineTo(60,10);const record=path2DRecord(path),before=record.builder.snapshot();
  try{
    ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);ctx.beginPath();ctx.rect(100,100,1,1);ctx.clip();ctx.globalAlpha=0;
    expect(ctx.isPointInStroke(path,2,10)).toBe(true);expect(ctx.isPointInStroke(path,6,10)).toBe(false);
    const after=record.builder.snapshot();try{expect(before.equals(after)).toBe(true);}finally{after.delete();}
  }finally{before.delete();}
});

test('multi-dash native resources are released after extraction, append and detach failures',()=>{
  const ctx=context(),path=new Path2D();path.moveTo(0,10);path.lineTo(60,10);ctx.lineWidth=2;ctx.setLineDash([4,4,2,6]);
  const Builder=kit.PathBuilder,Iterator=kit.ContourMeasureIter,sentinel=new Error('dash failure');let failure=null;
  const resources=[],track=object=>{resources.push(object);return object;};
  kit.PathBuilder=function(){
    const builder=track(new Builder()),append=builder.addPath.bind(builder),detach=builder.detach.bind(builder);
    builder.addPath=(...args)=>{if(failure==='append')throw sentinel;return append(...args);};
    builder.detach=()=>{if(failure==='detach')throw sentinel;return track(detach());};return builder;
  };
  kit.ContourMeasureIter=function(...args){
    const iterator=track(new Iterator(...args)),next=iterator.next.bind(iterator);
    iterator.next=()=>{
      if(failure==='next')throw sentinel;
      const contour=next();if(!contour)return contour;track(contour);
      const segment=contour.getSegment.bind(contour);
      contour.getSegment=(...values)=>{if(failure==='segment')throw sentinel;return track(segment(...values));};return contour;
    };return iterator;
  };
  try{
    expect(ctx.isPointInStroke(path,6,10)).toBe(false);
    for(failure of ['next','segment','append','detach'])expect(()=>ctx.isPointInStroke(path,6,10)).toThrow(sentinel);
    expect(resources.length).toBeGreaterThan(10);expect(resources.every(resource=>resource.isDeleted())).toBe(true);
  }finally{
    kit.PathBuilder=Builder;kit.ContourMeasureIter=Iterator;
    for(const resource of resources)if(!resource.isDeleted())resource.delete();
  }
});

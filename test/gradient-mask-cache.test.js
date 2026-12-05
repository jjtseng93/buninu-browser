import {expect,test} from 'bun:test';
import {createPageRenderer,loadGraphics} from '../lib/renderer/page-renderer.js';

test('rounded composite gradient mask snapshots preserve uncached pixels across content changes',async()=>{
 const {CanvasKit:kit}=await loadGraphics();
 const original=kit.Surface.prototype.makeImageSnapshot;
 let caching=false,snapshots=0,dimensions=[];
 kit.Surface.prototype.makeImageSnapshot=function(...args){
  snapshots++;
  if(!caching)return null;
  const image=original.apply(this,args);dimensions.push([image.width(),image.height()]);return image;
 };
 async function frames(scale,composite,gradient,position){
  const renderer=await createPageRenderer({});
  try{
   renderer.resize(480*scale,280*scale,scale);
   const output=[];
   for(const color of ['red','blue','red']){
    await renderer.loadDocument({url:'https://mask-cache.test/',contentType:'text/html',source:
     '<style>body{margin:0;background:#def}#m{position:absolute;left:'+position[0]+'px;top:'+position[1]+'px;width:125.96px;height:40px;box-sizing:border-box;padding:.5px;border-radius:20px;background:'+color+';mask-image:'+gradient+',linear-gradient(23deg,#f00,#000);mask-origin:content-box,border-box;mask-clip:content-box,border-box;mask-composite:'+composite+'}#m:after{content:"";position:absolute;left:-190px;top:-160px;width:400px;height:260px;background:inherit}</style><div id=m></div>'});
    await renderer.whenLoaded();
    output.push((await renderer.screenshot({format:'rgba'})).pixels);
   }
   if(composite!=='subtract')expect(Bun.deepEquals(output[0],output[1])).toBe(false);
   expect(Bun.deepEquals(output[0],output[2])).toBe(true);
   return output;
  }finally{renderer.dispose();}
 }
 try{
  for(const position of [[221.2,180.03125],[-31.2,-15.75],[20,20]])for(const scale of [1,1.25,2])for(const composite of ['add','subtract','intersect','exclude'])for(const gradient of ['linear-gradient(#fff 0 0)','linear-gradient(35deg,transparent,#000)']){
   caching=false;const reference=await frames(scale,composite,gradient,position);
   caching=true;snapshots=0;dimensions=[];const actual=await frames(scale,composite,gradient,position);
   expect(snapshots).toBe(1);
   if(position[0]===221.2){
    expect(dimensions[0][0]).toBeLessThanOrEqual(Math.ceil(125.96*scale)+5);
    expect(dimensions[0][1]).toBeLessThanOrEqual(Math.ceil(40*scale)+5);
   }
   expect(Bun.deepEquals(actual,reference)).toBe(true);
  }
 }finally{kit.Surface.prototype.makeImageSnapshot=original;}
},30000);

import {expect,test} from 'bun:test';
import {createPageRenderer,loadGraphics} from '../lib/renderer/page-renderer.js';

test('gradient mask reuse across changing paint extents preserves uncached pixels',async()=>{
 const {CanvasKit:kit}=await loadGraphics();
 const original=kit.Surface.prototype.makeImageSnapshot;
 let caching=false,snapshots=0,dimensions=[];
 kit.Surface.prototype.makeImageSnapshot=function(...args){
  snapshots++;
  if(!caching)return null;
  const image=original.apply(this,args);dimensions.push([image.width(),image.height()]);return image;
 };
 async function frames(scale,composite,gradient,position,extents){
  const renderer=await createPageRenderer({});
  try{
   renderer.resize(480*scale,280*scale,scale);
   const output=[];
   for(let i=0;i<extents.length;i++){
    const color=i%2?'blue':'red',extent=extents[i];
    await renderer.loadDocument({url:'https://mask-cache.test/',contentType:'text/html',source:
     '<style>body{margin:0;background:#def}#m{position:absolute;left:'+position[0]+'px;top:'+position[1]+'px;width:125.96px;height:40px;box-sizing:border-box;padding:.5px;border-radius:20px;background:'+color+';mask-image:'+gradient+',linear-gradient(23deg,#f00,#000);mask-origin:content-box,border-box;mask-clip:content-box,border-box;mask-composite:'+composite+'}#m:after{content:"";position:absolute;left:-190px;top:-160px;width:'+extent+'px;height:260px;background:inherit}</style><div id=m></div>'});
    await renderer.whenLoaded();
    output.push((await renderer.screenshot({format:'rgba'})).pixels);
   }
   if(composite!=='subtract')expect(Bun.deepEquals(output[0],output[1])).toBe(false);
   expect(Bun.deepEquals(output[0],output.at(-1))).toBe(true);
   return output;
  }finally{renderer.dispose();}
 }
 try{
  for(const extents of [[400,400,440,440,460,460,400],[220,220,250,250,400,400,220]])
  for(const position of [[221.2,180.03125],[-31.2,-15.75],[20,20]])for(const scale of [1,1.25,2])for(const composite of ['add','subtract','intersect','exclude'])for(const gradient of ['linear-gradient(#fff 0 0)','linear-gradient(35deg,transparent,#000)']){
   caching=false;const reference=await frames(scale,composite,gradient,position,extents);
   caching=true;snapshots=0;dimensions=[];const actual=await frames(scale,composite,gradient,position,extents);
   if(extents[0]===400)expect(snapshots).toBe(1);
   // The two smaller extents share the box edge; growing past it
   // changes the retained bounds and must build a second snapshot.
   else if(position[0]===221.2)expect(snapshots).toBe(2);
   else expect(snapshots).toBeGreaterThan(0);
   if(position[0]===221.2){
    expect(dimensions[0][0]).toBeLessThanOrEqual(Math.ceil(125.96*scale)+5);
    expect(dimensions[0][1]).toBeLessThanOrEqual(Math.ceil(40*scale)+5);
   }
   expect(Bun.deepEquals(actual,reference)).toBe(true);
  }
 }finally{kit.Surface.prototype.makeImageSnapshot=original;}
},120000);

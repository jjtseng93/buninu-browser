import {expect,test} from 'bun:test';
import {createPageRenderer,loadGraphics} from '../lib/renderer/page-renderer.js';

test('rounded composite gradient mask snapshots preserve uncached pixels across content changes',async()=>{
 const {CanvasKit:kit}=await loadGraphics();
 const original=kit.Surface.prototype.makeImageSnapshot;
 let caching=false,snapshots=0;
 kit.Surface.prototype.makeImageSnapshot=function(...args){
  snapshots++;
  return caching?original.apply(this,args):null;
 };
 async function frames(scale,composite,gradient){
  const renderer=await createPageRenderer({});
  try{
   renderer.resize(480*scale,280*scale,scale);
   const output=[];
   for(const color of ['red','blue','red']){
    await renderer.loadDocument({url:'https://mask-cache.test/',contentType:'text/html',source:
     '<style>body{margin:0;background:#def}#m{position:absolute;left:221.2px;top:180.03125px;width:125.96px;height:40px;box-sizing:border-box;padding:.5px;border-radius:20px;background:'+color+';mask-image:'+gradient+',linear-gradient(23deg,#f00,#000);mask-origin:content-box,border-box;mask-clip:content-box,border-box;mask-composite:'+composite+'}</style><div id=m></div>'});
    await renderer.whenLoaded();
    output.push((await renderer.screenshot({format:'rgba'})).pixels);
   }
   if(composite!=='subtract')expect(Bun.deepEquals(output[0],output[1])).toBe(false);
   expect(Bun.deepEquals(output[0],output[2])).toBe(true);
   return output;
  }finally{renderer.dispose();}
 }
 try{
  for(const scale of [1,1.25,2])for(const composite of ['add','subtract','intersect','exclude'])for(const gradient of ['linear-gradient(#fff 0 0)','linear-gradient(35deg,transparent,#000)']){
   caching=false;const reference=await frames(scale,composite,gradient);
   caching=true;snapshots=0;const actual=await frames(scale,composite,gradient);
   expect(snapshots).toBe(1);
   expect(Bun.deepEquals(actual,reference)).toBe(true);
  }
 }finally{kit.Surface.prototype.makeImageSnapshot=original;}
},30000);

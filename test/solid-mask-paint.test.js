import {test,expect} from 'bun:test';
import {createPageRenderer,loadGraphics} from '../lib/renderer/page-renderer.js';
import reference from './fixtures/solid-mask-pixels.json';

// RGBA digests captured with the original tiled-gradient renderer (777ea95).
// Text-free scenes cover clipped descendants, fractional origins, composite
// operators, alpha and device scales, without depending on system fonts.
test('uniform repeated mask gradients preserve the original tiled pixels',async()=>{
 const {CanvasKit:kit}=await loadGraphics();
 const original=kit.Picture.prototype.makeShader;
 let pictures=0;
 kit.Picture.prototype.makeShader=function(...args){pictures++;return original.apply(this,args);};
 try {
  for(const {position,scale,color,composite,sha256} of reference){
   const r=await createPageRenderer({});
   try {
    r.resize(480,280,scale);
    const source=`<style>body{margin:0;background:#def}div{position:absolute;left:${position[0]}px;top:${position[1]}px;width:40px;height:40px;box-sizing:border-box;padding:.5px;border-radius:20px;background:red;mask-image:linear-gradient(${color} 0 0),linear-gradient(${color} 0 0);mask-origin:content-box,border-box;mask-clip:content-box,border-box;mask-composite:${composite}}div:after{content:"";position:absolute;left:-190px;top:-160px;width:400px;height:260px;background:inherit}</style><div></div>`;
    pictures=0;
    await r.loadDocument({url:'https://mask-solid.test/',source,contentType:'text/html'});
    await r.whenLoaded();
    const pixels=(await r.screenshot({format:'rgba'})).pixels;
    expect(new Bun.CryptoHasher('sha256').update(pixels).digest('hex')).toBe(sha256);
    if(scale===1 || scale===2)expect(pictures).toBe(0);
    else expect(pictures).toBeGreaterThan(0); // Fractional tile: keep original sampling.
   }finally {r.dispose();}
  }
 }finally {kit.Picture.prototype.makeShader=original;}
},15000);

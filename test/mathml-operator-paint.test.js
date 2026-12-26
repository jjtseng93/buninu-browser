import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

test('MathML measures the loaded face and paints generic stretched operators without widening them', async () => {
  const {CanvasKit:kit}=await loadGraphics();
  const file=Bun.file(new URL('../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url));
  const host=new RendererHost({timeout:25000,fetch:async()=>new Response(file,{headers:{'content-type':'font/ttf'}})});
  try {
    await host.call('resize',330,220,1);
    await host.call('loadDocument',{url:'https://math.test/',contentType:'text/html',source:`
      <style>body{margin:10px;background:white}math{font:32px Formula,sans-serif}</style>
      <math>
        <mo style="color:red" stretchy="false">◇</mo>
        <mo style="color:blue" stretchy="true" symmetric="false">◇</mo>
        <mo style="color:green" stretchy="true" symmetric="true">◇</mo>
        <mspace height="80px"></mspace>
      </math>`});
    await host.call('whenLoaded');
    const [plain,stretched,symmetric]=await host.call('evaluate',`(async()=>{
      const face=new FontFace('Formula','url(/face.ttf)');
      document.fonts.add(face);
      await face.load();
      await document.fonts.ready;
      return Array.from(document.querySelectorAll('mo'),n=>{
        const {width,height}=n.getBoundingClientRect();
        return {width,height};
      });
    })()`);
    const face=kit.Typeface.MakeTypefaceFromData(await file.arrayBuffer());
    const font=new kit.Font(face,2048);
    try {
      const bounds=font.getGlyphBounds(font.getGlyphIDs('◇'));
      expect(plain.height).toBeCloseTo((bounds[3]-bounds[1])*32/2048);
    } finally {font.delete();face.delete();}
    expect(stretched.width).toBeCloseTo(plain.width);
    expect(symmetric.width).toBeCloseTo(plain.width);
    expect(stretched.height).toBeGreaterThanOrEqual(80);
    expect(symmetric.height).toBeGreaterThan(stretched.height);
    const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot'),'base64'));
    try {
      const pixels=image.readPixels(0,0,{width:image.width(),height:image.height(),
        colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB});
      const ink=channel=>{
        let top=image.height(),bottom=-1;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+channel]<=Math.max(pixels[i+(channel+1)%3],pixels[i+(channel+2)%3])+30)continue;
          const row=Math.floor(i/4/image.width());
          top=Math.min(row,top);
          bottom=Math.max(row,bottom);
        }
        return bottom-top+1;
      };
      // Antialiasing may discard part of the diamond's two thin tips.
      for(const [channel,box] of [[0,plain],[2,stretched],[1,symmetric]])
        expect(Math.abs(ink(channel)-box.height)).toBeLessThan(0.1*box.height+1);
    } finally {image.delete();}
  } finally {await host.close();}
},30000);

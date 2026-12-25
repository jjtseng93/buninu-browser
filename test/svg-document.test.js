import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

test('standalone SVG navigation owns its XML root, scripts, animation timeline and paint',async()=>{
  const browser=await createBrowser({spareRenderer:false});
  try {
    const source=`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">
      <rect width="10" height="40" fill="red"><animate attributeName="width" from="10" to="110" dur="2s"/></rect>
      <script>const s=document.documentElement;s.pauseAnimations();s.setCurrentTime(1);window.initial=s.localName;</script>
    </svg>`;
    await browser.context.navigate('data:image/svg+xml,'+encodeURIComponent(source));
    expect(await browser.context.evaluate(`[document.contentType,document.documentElement.localName,window.initial,
      document.querySelector("rect").width.animVal.value,document instanceof XMLDocument]`)).toEqual(['image/svg+xml','svg','svg',60,true]);
    const {CanvasKit:kit}=await loadGraphics();
    const image=kit.MakeImageFromEncoded(Buffer.from(await browser.context.screenshot({format:'png'}),'base64'));
    try{
      expect(Array.from(image.readPixels(25,15,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,
        alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB}))).toEqual([255,0,0,255]);
    }finally{image.delete();}
  }finally{await browser.close();}
},30000);

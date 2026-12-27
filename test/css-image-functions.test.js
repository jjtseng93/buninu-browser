import {expect,test} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {imageChoices} from '../lib/style/image-functions.js';

test('a light-dark image requires two valid alternatives and cannot nest image sets',()=>{
  const {document,window}=parseHTMLDocument('<div></div>');
  try{
    const style=document.querySelector('div').style;
    style.backgroundImage='light-dark(none, url(dark.png))';
    const good=style.backgroundImage;
    expect(good).toBe('light-dark(none, url("dark.png"))');
    for(const bad of ['light-dark(red,blue)','light-dark(url(a),red)','light-dark(url(a))',
      'image-set(light-dark(url(a),image-set(url(b) 1x)) 1x)','image-set(url(a) 2x 3x)',
      '-webkit-cross-fade(url(a),url(b),20px)']){
      style.backgroundImage=bad;
      expect(style.backgroundImage).toBe(good);
    }
    expect(imageChoices('image-set(url("a") 3x, url("b") 1x, url("c") 2x)',1.5)).toEqual([
      {source:'url("c")',weight:1,density:2}]);
  }finally{window.happyDOM.close();}
});

test('color scheme and density select only active background requests, including after a style change',async()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
  const seen=[];
  const renderer=await createPageRenderer({fetchResource:async url=>{
    seen.push(new URL(url).pathname);
    return {ok:true,url,status:200,contentType:'image/png',body:png};
  }});
  try{
    renderer.setScripting("host");
    renderer.resize(180,160,2);
    await renderer.loadDocument({url:'https://scheme.test/',contentType:'text/html',source:`<!doctype html>
      <div style="width:20px;height:20px; color-scheme:light;
        background-image:light-dark(image-set(url(light.png) 1x,url(light2.png) 2x),url(dark.png))"></div>`});
    await renderer.whenLoaded();
    await renderer.screenshot({format:'rgba'});
    expect(seen).toEqual(['/light2.png']);
    renderer.resize(180,160,1);
    await renderer.screenshot({format:'rgba'});
    expect(seen).toEqual(['/light2.png','/light.png']);
    expect(await renderer.evaluate("document.querySelector('div').style.colorScheme='dark'")).toBe("dark");
    await renderer.screenshot({format:'rgba'});
    expect(seen).toEqual(['/light2.png','/light.png','/dark.png']);
  }finally{renderer.dispose();}
});

test('selected gradients, transparent images and weighted cross-fades affect CPU pixels',async()=>{
  const renderer=await createPageRenderer({});
  try{
    renderer.resize(120,40,1);
    await renderer.loadDocument({url:'https://scheme.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0;display:flex;background:white} div{width:40px;height:40px}
      #a{color-scheme:dark;background-image:light-dark(linear-gradient(red,red),linear-gradient(lime,lime))}
      #b{background-image:-webkit-cross-fade(linear-gradient(red,red),linear-gradient(blue,blue),25%)}
      #c{background:blue light-dark(none,linear-gradient(red,red))}</style>
      <div id=a></div><div id=b></div><div id=c></div>`});
    await renderer.whenLoaded();
    const {pixels,width}=await renderer.screenshot({format:'rgba'});
    const sample=x=>Array.from(pixels.subarray(4*(width*20+x),4*(width*20+x)+3));
    expect(sample(20)).toEqual([0,255,0]);
    const [red,green,blue]=sample(60);
    expect(Math.abs(red-191)).toBeLessThan(2);
    expect(green).toBe(0);
    expect(Math.abs(blue-64)).toBeLessThan(2);
    expect(sample(100)).toEqual([0,0,255]);
  }finally{renderer.dispose();}
});

test('one selected mask image can mix contributions before mask composition',async()=>{
  const renderer=await createPageRenderer({});
  try{
    renderer.resize(80,40,2);
    await renderer.loadDocument({url:'https://scheme.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0;display:flex;background:white} div{width:40px;height:40px;background:blue}
      #a{mask-image:image-set(linear-gradient(transparent,transparent) 1x,linear-gradient(black,black) 2x)}
      #b{mask-image:-webkit-cross-fade(linear-gradient(black,black),light-dark(none,url(dark.png)),25%)}</style>
      <div id=a></div><div id=b></div>`});
    await renderer.whenLoaded();
    const {pixels,width}=await renderer.screenshot({format:'rgba'});
    const sample=x=>Array.from(pixels.subarray(4*(width*40+x),4*(width*40+x)+3));
    expect(sample(40)).toEqual([0,0,255]);
    const [red,green,blue]=sample(120);
    expect(Math.abs(red-64)).toBeLessThan(2);
    expect(red).toBe(green);
    expect(blue).toBe(255);
  }finally{renderer.dispose();}
});

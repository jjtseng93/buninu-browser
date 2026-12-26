import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

test('decoration styles stay observable through CSSOM, inheritance and shorthand resets', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://style.test/',contentType:'text/html',source:
      '<div style="text-decoration:underline wavy"><span id="box" style="text-decoration-style:inherit">text</span></div>'});
    await host.call('whenLoaded');
    const read = () => host.call('evaluate', `(()=>{
      const s=getComputedStyle(document.getElementById('box'));
      return [s.textDecorationStyle,s.getPropertyValue('text-decoration-style'),s['text-decoration-style']];
    })()`);
    expect(await read()).toEqual(['wavy','wavy','wavy']);
    for (const value of ['solid','double','dotted','dashed','wavy']) {
      await host.call('evaluate', `document.getElementById('box').style.textDecorationStyle=${JSON.stringify(value)}`);
      expect(await read()).toEqual([value,value,value]);
    }
    await host.call('evaluate', "document.getElementById('box').style.textDecorationStyle='sparkly'");
    expect(await read()).toEqual(['wavy','wavy','wavy']);
    expect(await host.call('evaluate',"[CSS.supports('text-decoration-style','wavy'),CSS.supports('text-decoration-style','sparkly')]")).toEqual([true,false]);
    await host.call('evaluate',"document.getElementById('box').style.cssText='--bad:sparkly;text-decoration-style:var(--bad)'");
    expect(await read()).toEqual(['solid','solid','solid']);
    await host.call('evaluate',"document.getElementById('box').style.textDecorationStyle='DOUBLE'");
    expect(await read()).toEqual(['double','double','double']);
    await host.call('evaluate', "document.getElementById('box').style.textDecoration='underline'");
    expect(await read()).toEqual(['solid','solid','solid']);
  } finally {await host.close();}
},30000);

test('decoration components round-trip and validate after variable substitution', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://style.test/',contentType:'text/html',source:
      '<style>#box{font-size:20px;text-decoration:var(--line, red overline underline wavy 2em);' +
      'text-decoration-inset:calc(10% - 1em) 0}</style><span id="box">text</span>'});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate',`(()=>{
      const s=getComputedStyle(document.getElementById("box"));
      return [s.textDecoration,s.textDecorationThickness,s.textDecorationInset];
    })()`);
    expect(await read()).toEqual(['underline overline 40px wavy rgb(255, 0, 0)','40px','calc(10% - 20px) 0px']);
    expect(await host.call('evaluate',`(()=>{
      const style=document.getElementById("box").style;
      style.setProperty('--line','underline dashed overline');
      return ['red wavy underline overline 2em','underline dashed overline','underline underline','var(--line)']
        .map(value=>CSS.supports("text-decoration",value));
    })()`)).toEqual([true,false,false,true]);
    expect(await read()).toEqual(['none','auto','calc(10% - 20px) 0px']);
    expect(await host.call('evaluate',`(()=>{
      const style=document.getElementById("box").style;
      style.setProperty('--line','dashed underline');
      style.setProperty('text-decoration','red overline underline wavy 10%','important');
      style.textDecoration='underline underline';
      const result=[style.textDecoration,style.getPropertyPriority('text-decoration-thickness')];
      style.removeProperty('text-decoration');
      return result.concat(style.textDecorationLine,style.textDecorationThickness);
    })()`)).toEqual(['underline overline 10% wavy red','important','','']);
    expect(await read()).toEqual(['underline dashed','auto','calc(10% - 20px) 0px']);
  } finally {await host.close();}
},30000);

test('CPU text drawing distinguishes all decoration patterns and invalidates cached paragraphs', async () => {
  const host = new RendererHost({timeout:20000});
  const {CanvasKit:kit} = await loadGraphics();
  const capture = async () => {
    const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot'),'base64'));
    try {
      const pixels=image.readPixels(0,0,{width:image.width(),height:image.height(),
        colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB});
      const red=[];
      for(let i=0;i<pixels.length;i+=4)
        if(pixels[i]>pixels[i+1]+30 && pixels[i]>pixels[i+2]+30) red.push(i);
      return red;
    } finally {image.delete();}
  };
  try {
    await host.call('resize',240,100,1);
    await host.call('loadDocument',{url:'https://style.test/',contentType:'text/html',source:
      '<style>body{margin:8px;background:white}#box{font:32px sans-serif;color:black;text-decoration:underline red}</style><span id="box">MMMMMM</span>'});
    await host.call('whenLoaded');
    const patterns=[];
    for(const value of ['solid','double','dotted','dashed','wavy','solid']) {
      await host.call('evaluate',`document.getElementById('box').style.textDecorationStyle=${JSON.stringify(value)}`);
      const red=await capture();
      expect(red.length).toBeGreaterThan(0);
      patterns.push(JSON.stringify(red));
    }
    expect(new Set(patterns.slice(0,5)).size).toBe(5);
    expect(patterns[5]).toBe(patterns[0]);
    const bounds=()=>host.call('evaluate',`(()=>{
      const {x,y,width,height}=document.getElementById('box').getBoundingClientRect();
      return [x,y,width,height];
    })()`);
    const initial=await bounds();
    expect(initial[2]).toBeGreaterThan(0);
    await host.call('evaluate',"document.getElementById('box').style.textDecorationThickness='6px'");
    const thick=await capture();
    expect(thick.length).toBeGreaterThan(JSON.parse(patterns[0]).length);
    expect(await bounds()).toEqual(initial);
    await host.call('evaluate',"document.getElementById('box').style.textDecorationThickness='18.75%'");
    expect(await capture()).toEqual(thick);
    await host.call('evaluate',"document.getElementById('box').style.textDecorationThickness='auto'");
    expect(JSON.stringify(await capture())).toBe(patterns[0]);
    await host.call('evaluate',"document.getElementById('box').style.textDecoration='none'");
    expect(await capture()).toEqual([]);
  } finally {await host.close();}
},30000);

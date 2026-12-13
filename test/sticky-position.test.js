import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

for (const width of [400,1280]) for (const nested of [false, true]) test(`sticky follows ${nested ? 'element' : 'viewport'} scrolling at width ${width} and stops at its containing block`, async () => {
  const host = new RendererHost();
  try {
    await host.start();
    await host.call('resize', width, 300, 1);
    await host.call('loadDocument', {url:'https://sticky.test/',contentType:'text/html', source:`
      <style>body{margin:0}#scroller{${nested ? 'height:300px;overflow:auto;' : ''}}
      #before{height:100px}#parent{height:500px}#sticky{position:sticky;top:10px;height:40px;background:red;z-index:1}
      #tail{height:1000px}</style><div id="scroller"><div id="before"></div>
      <div id="parent"><div id="sticky"><button id="button">Click</button></div></div><div id="tail"></div></div>`});
    await host.call('whenLoaded');
    await host.call('evaluate', `window.clicked=0;document.getElementById('button').onclick=()=>clicked++`);
    const scroll = async y => host.call('evaluate', `${nested ? "document.getElementById('scroller')" : 'window'}.scrollTo(0,${y});document.getElementById('sticky').getBoundingClientRect().top`);
    expect(await scroll(0)).toBe(100);
    expect(await scroll(150)).toBe(10);
    const {CanvasKit:kit}=await loadGraphics();
    const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot',{format:'png'}),'base64'));
    try {
      expect(Array.from(image.readPixels(width-20,20,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB}))).toEqual([255,0,0,255]);
    } finally {image?.delete();}
    const button = await host.call('evaluate', `(()=>{const r=document.getElementById('button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await host.call('click',button.x,button.y,{phase:'down'});
    await host.call('click',button.x,button.y,{phase:'up'});
    expect(await host.call('evaluate','clicked')).toBe(1);
    expect(await scroll(580)).toBe(-20);
    expect(await scroll(0)).toBe(100);
  } finally {host.close();}
});

test('sticky geometry is current before first paint and after a style mutation', async()=>{
  const host=new RendererHost();
  try {
    await host.start();await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://sticky.test/',contentType:'text/html',source:`<style>body{margin:0}#parent{height:1000px}#s{height:40px;position:sticky;top:10px;bottom:10px}</style><div id="parent"><div style="height:500px"></div><div id="s">sticky</div></div><script>window.initialTop=document.getElementById('s').getBoundingClientRect().top</script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','initialTop')).toBe(250);
    expect(await host.call('evaluate',`const s=document.getElementById('s');s.style.bottom='30px';s.getBoundingClientRect().top`)).toBe(230);
  } finally {host.close();}
});

test('horizontal sticky geometry follows viewport scrolling',async()=>{
  const host=new RendererHost();
  try {
    await host.start();await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://sticky.test/',contentType:'text/html',source:`<style>body{margin:0;width:1800px}#parent{margin-left:100px;width:500px;height:100px}#s{position:sticky;left:10px;width:40px;height:40px;background:red}</style><div id="parent"><div id="s"></div></div>`});
    await host.call('whenLoaded');
    const positions=[];
    for(const x of [0,150,580,0])positions.push(await host.call('evaluate',`scrollTo(${x},0);document.getElementById('s').getBoundingClientRect().left`));
    expect(positions).toEqual([100,10,-20,100]);
  } finally {host.close();}
});

// Coordinates recorded with desktop Chromium at 400 × 300, using the same HTML.
const cases = [
  {name:'viewport-fixed descendants do not inherit sticky displacement', html:'<div style="height:100px"></div><div style="height:800px"><div style="position:sticky;top:10px;height:400px"><div id="s" style="position:fixed;top:20px;height:40px">fixed</div></div></div>', expected:[20,20,20,20,20]},
  {name:'nested sticky ancestors', html:'<div style="height:100px"></div><div style="height:800px"><div style="position:sticky;top:10px;height:400px"><div style="height:100px"></div><div id="s" style="position:sticky;top:20px;height:40px">sticky</div></div></div>', expected:[200,110,110,20,20]},
  {name:'bottom inset', html:'<div style="height:1000px"><div style="height:500px"></div><div id="s" style="position:sticky;bottom:10px;height:40px">sticky</div></div>', expected:[250,250,150,-80,-300]},
  {name:'containing block padding, border and sticky margin', html:'<div style="height:100px"></div><div style="height:500px;padding:20px;border:5px solid"><div id="s" style="position:sticky;top:10px;height:40px;margin:10px">sticky</div></div>', expected:[135,10,10,-5,-225]},
];
for (const {name,html,expected} of cases) test(`sticky matches desktop Chromium: ${name}`,async()=>{
  const host=new RendererHost();
  try {
    await host.start();await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://sticky.test/',contentType:'text/html',source:`<style>body{margin:0}</style>${html}<div style="height:1000px"></div>`});
    await host.call('whenLoaded');
    const actual=[];
    for(const y of [0,150,350,580,800])actual.push(await host.call('evaluate',`scrollTo(0,${y});document.getElementById('s').getBoundingClientRect().top`));
    expect(actual).toEqual(expected);
  } finally {host.close();}
});

test('synchronous geometry follows sticky and transform changes across render trees', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize', 320, 200, 1);
    await host.call('loadDocument', {url:'https://sticky.test/', source:
      '<!doctype html><style>body{margin:0}main{height:500px}div{height:25px}</style><main><div></div></main>'});
    expect(await host.call('evaluate', `(() => {
      const el = document.querySelector('div');
      return ['', 'position:sticky;top:30px', '', 'transform:translateY(15px)', ''].map(css => {
        el.style.cssText = css;
        return el.getBoundingClientRect().top;
      });
    })()`)).toEqual([0,30,0,15,0]);
  } finally { host.close(); }
}, 15000);

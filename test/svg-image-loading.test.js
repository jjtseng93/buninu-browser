import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
async function page(markup,check) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    const {pathname}=new URL(url);
    requests.push(pathname);
    if(pathname==='/broken')return new Response('Error',{status:404});
    return new Response(png,{headers:{'content-type':'image/png'}});
  }});
  try {
    await host.call('resize',320,200,1);
    await host.call('loadDocument',{url:'https://images.test/',source:'<!doctype html>'+markup});
    await host.call('whenLoaded');
    await check(source=>host.call('evaluate',source),requests,host);
  } finally {await host.close();}
}

test('SVG image href takes priority over XLink and supplies decoded pixels before document load',async()=>{
  await page(`<svg><image id="tile" href="/new.png" xlink:href="/old.png" width="8" height="9"/></svg>
    <script>const events=[];tile.onload=()=>events.push('image');onload=()=>events.push('window')</script>`,async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      await tile.decode();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(tile,0,0);
      const entry=performance.getEntriesByName('https://images.test/new.png')[0];
      return [tile.width.baseVal.value,tile.height.baseVal.value,events,ctx.getImageData(0,0,1,1).data[3],entry.initiatorType];
    })()`)).toEqual([8,9,['image','window'],255,'image']);
    expect(requests).toEqual(['/new.png']);
  });
},30000);

test('SVG image decode tracks detached requests, rejects replacements and exposes broken state to canvas',async()=>{
  await page('<svg/>',async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      const image=document.createElementNS('http://www.w3.org/2000/svg','image');
      image.setAttributeNS('http://www.w3.org/1999/xlink','other:href','/first.png');
      const result=promise=>promise.then(()=>'resolved',error=>error instanceof DOMException&&error.name);
      const first=result(image.decode());
      image.href.baseVal='/next.png';
      const next=await Promise.all([first,result(image.decode()),result(image.decode())]);
      image.href.baseVal='/broken';
      const broken=await result(image.decode());
      const ctx=document.createElement('canvas').getContext('2d');
      let pattern;
      try {ctx.createPattern(image,'repeat');} catch(error) {pattern=error.name;}
      return [next,broken,pattern];
    })()`)).toEqual([['EncodingError','resolved','resolved'],'EncodingError','InvalidStateError']);
    expect(requests).toContain('/next.png');
    expect(requests).toContain('/broken');
  });
},30000);

test('inline SVG image layout, paint, timing and invalidation use transformed image geometry',async()=>{
  const source=color=>'data:image/svg+xml,'+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="'+color+'"/></svg>');
  await page(`<style>body{margin:0}svg{display:block}</style>
    <svg width="100" height="100" viewBox="0 0 50 50"><g transform="translate(4 1)">
      <image id="tile" elementtiming="card" href="${source('blue')}" x="5" y="4" width="30" height="30"/>
      <rect x="5" y="12" width="4" height="5" fill="red"/>
    </g></svg>`,async(evaluate,requests,host)=>{
    const {loadGraphics}=await import('../lib/renderer/page-renderer.js');
    const {CanvasKit:kit}=await loadGraphics();
    async function pixels() {
      const image=kit.MakeImageFromEncoded(Buffer.from(await host.call('screenshot',{format:'png'}),'base64'));
      try {
        const pixel=(x,y)=>Array.from(image.readPixels(x,y,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,
          alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB}));
        return [pixel(20,30),pixel(40,30),pixel(40,15)];
      } finally {image.delete();}
    }
    expect(await evaluate(`new Promise(resolve=>{
      const observer=new PerformanceObserver(entries=>{
        const e=entries.getEntries().find(entry=>entry.identifier==='card');
        if(!e)return;
        observer.disconnect();
        const r=e.intersectionRect,b=tile.getBBox();
        resolve([e.element===tile,e.naturalWidth,e.naturalHeight,r.x,r.y,r.width,r.height,b.x,b.y,b.width,b.height]);
      });
      observer.observe({type:'element',buffered:true});
    })`)).toEqual([true,20,10,18,25,60,30,5,4,30,30]);
    expect(await pixels()).toEqual([[255,0,0,255],[0,0,255,255],[255,255,255,255]]);
    await evaluate(`(async()=>{
      tile.href.baseVal="${source('lime')}";
      await tile.decode();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    })()`);
    expect(await pixels()).toEqual([[255,0,0,255],[0,255,0,255],[255,255,255,255]]);
    expect(await evaluate(`tile.style.width='auto';tile.style.height='auto';[tile.getBBox().width,tile.getBBox().height]`))
      .toEqual([20,10]);
  });
},30000);

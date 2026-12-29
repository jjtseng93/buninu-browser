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

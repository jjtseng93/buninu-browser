import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');

async function page(markup,check) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    requests.push(new URL(url).pathname);
    return new Response(png,{headers:{'content-type':'image/png'}});
  }});
  try {
    await host.call('resize',320,200,1);
    await host.call('loadDocument',{url:'https://images.test/',source:'<!doctype html>'+markup});
    await host.call('whenLoaded');
    await check(source=>host.call('evaluate',source),requests);
  } finally {await host.close();}
}

test('deferred images resume at the viewport, retain the parsed URL and use the latest source',async()=>{
  await page(`<base href="/first/"><div style="height:5000px"></div>
    <img loading="lazy" id="distant" src="one.png" width="20" height="20">
    <img loading="lazy" id="hiddenImage" hidden src="two.png">`,async(evaluate,requests)=>{
    expect(await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(distant.complete))))')).toBe(false);
    expect(requests).toEqual([]);
    expect(await evaluate(`(async()=>{
      document.querySelector("base").href="/new/";
      distant.scrollIntoView();
      await distant.decode();
      return [distant.currentSrc,distant.naturalWidth,hiddenImage.complete];
    })()`)).toEqual(['https://images.test/first/one.png',2,false]);
    expect(requests).toEqual(['/first/one.png']);
    expect(await evaluate(`(async()=>{
      hiddenImage.src='three.png';
      hiddenImage.loading='eager';
      await hiddenImage.decode();
      return hiddenImage.currentSrc;
    })()`)).toBe('https://images.test/new/three.png');
    expect(requests).toEqual(['/first/one.png','/new/three.png']);
  });
},30000);

test('lazy images reuse completed pixels with matching credentials before intersection',async()=>{
  await page('<img id="known" src="tile.png">',async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      const copy=new Image(),other=new Image();
      copy.loading=other.loading='lazy';
      other.crossOrigin='anonymous';
      copy.src=other.src=known.src;
      await copy.decode();
      return [copy.complete,copy.naturalWidth,other.complete,other.naturalWidth];
    })()`)).toEqual([true,2,false,0]);
    expect(requests).toEqual(['/tile.png']);
  });
},30000);

test('replacing a slow parser request releases only that image load delay',async()=>{
  const delayed=Promise.withResolvers();
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    if (new URL(url).pathname==='/slow') await delayed.promise;
    return new Response(png,{headers:{'content-type':'image/png'}});
  }});
  try {
    await host.call('loadDocument',{url:'https://images.test/',source:`<!doctype html>
      <img id="slow" src="/slow"><script>slow.src="/replacement";</script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','[slow.currentSrc,slow.complete,slow.naturalHeight]'))
      .toEqual(['https://images.test/replacement',true,3]);
  } finally {delayed.resolve();await host.close();}
},30000);

test('auto sizes uses the last rendered content width and preserves intrinsic size under absolute positioning',async()=>{
  await page(`<img loading="lazy" sizes="auto, 500px" id="photo" style="width:20px;height:10px"
    srcset="a.png 50w,b.png 500w">
    <img loading="lazy" sizes="auto" id="positioned" style="position:absolute;left:35%;right:60%;top:0"
    srcset="c.png 50w,d.png 500w">`,async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      await Promise.all([photo.decode(),positioned.decode()]);
      return [photo.currentSrc,positioned.currentSrc,positioned.width];
    })()`)).toEqual(['https://images.test/a.png','https://images.test/d.png',300]);
    expect(await evaluate(`(async()=>{
      photo.style.display='none';
      photo.getBoundingClientRect();
      photo.srcset='e.png 50w,f.png 500w';
      await new Promise(resolve=>setTimeout(resolve,0));
      photo.loading='eager';
      await photo.decode();
      return photo.currentSrc;
    })()`)).toBe('https://images.test/e.png');
    expect(requests.sort()).toEqual(['/a.png','/d.png','/e.png']);
  });
},30000);

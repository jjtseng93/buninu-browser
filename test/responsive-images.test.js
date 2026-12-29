import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseSrcset,selectCandidate} from '../lib/renderer/responsive-images.js';

test('srcset preserves URL commas, rejects malformed descriptors and keeps the first equal density',()=>{
  const set=parseSrcset(' , data:,blue 1x, broken 2x 3w, x invalid(,) 1x, large 2x, later 2x, lone 4h');
  expect(set).toEqual([{url:'data:,blue',density:1},{url:'large',density:2},{url:'later',density:2}]);
  expect(selectCandidate(set,null,'fallback',{deviceScaleFactor:1.5})).toEqual({src:'large',density:2});
  expect(selectCandidate(parseSrcset('high 2x'),null,'fallback',{})).toEqual({src:'fallback',density:1});
});

test('sizes resolves CSS lengths and media conditions before normalizing candidate widths',()=>{
  const set=parseSrcset('small 160w, large 400w');
  const choose=sizes=>selectCandidate(set,sizes,'unused',{width:400,height:100});
  expect(choose('(min-width:500px) 25vw, 100vw')).toEqual({src:'large',density:1});
  expect(choose('(width > 300px) 20vw, 100vw')).toEqual({src:'small',density:2});
  expect(choose('not (unrecognized) 100vw, (min-width: 1px) or (unknown) min(20vw, 200px)')).toEqual({src:'small',density:2});
  expect(choose('all 100vw, 8e1p\\x')).toEqual({src:'small',density:2});
  expect(choose('calc(100vw - 320px')).toEqual({src:'small',density:2});
  expect(choose('invalid(3px,1px), 50%')).toEqual({src:'large',density:1});
});

const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
test('picture chooses preceding supported sources and reselects on viewport and source changes',async()=>{
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    requests.push(new URL(url).pathname);
    return new Response(bytes,{headers:{'content-type':'image/png'}});
  }});
  try {
    await host.call('resize',320,180,1);
    await host.call('loadDocument',{url:'https://images.test/',source:`<!doctype html>
      <picture>
        <source type="text/plain" srcset="wrong">
        <source media="(min-width: 400px)" srcset="wide.png">
        <source id="narrow" srcset="narrow.png 2x">
        <img id="photo" src="fallback.png">
      </picture>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','[photo.currentSrc,photo.naturalWidth,photo.naturalHeight,photo.width]'))
      .toEqual(['https://images.test/narrow.png',1,1,1]);
    expect(await host.call('evaluate',`(async()=>{
      narrow.srcset='new.png';
      await photo.decode();
      return [photo.currentSrc,photo.naturalWidth];
    })()`)).toEqual(['https://images.test/new.png',2]);
    await host.call('resize',500,180,1);
    expect(await host.call('evaluate','photo.decode().then(()=>photo.currentSrc)')).toBe('https://images.test/wide.png');
    expect(requests).toEqual(['/narrow.png','/new.png','/wide.png']);
  } finally {await host.close();}
},30000);

test('broken image alternatives contribute inline text dimensions independently of pixel density',async()=>{
  const host=new RendererHost({timeout:30000,fetch:async()=>new Response('missing',{status:404})});
  try {
    await host.call('loadDocument',{url:'https://images.test/',source:`<!doctype html>
      <img id="first" src="missing" alt="Alternative">
      <img id="second" srcset="missing 3x" alt="Alternative">`});
    await host.call('whenLoaded');
    const sizes=await host.call('evaluate','[first,second].map(i=>[i.width,i.height,i.naturalWidth,i.naturalHeight])');
    expect(sizes[0][0]).toBeGreaterThan(0);
    expect(sizes[0][1]).toBeGreaterThan(0);
    expect(sizes[0].slice(2)).toEqual([0,0]);
    expect(sizes[1]).toEqual(sizes[0]);
  } finally {await host.close();}
},30000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64');

async function check(contentPolicies,reportPolicies,markup) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    requests.push(String(url));
    return new Response(png,{headers:{'content-type':'image/png','access-control-allow-origin':'*'}});
  }});
  try {
    const source='<!doctype html><head><script nonce="ok">'+`
      window.events=[];window.images=[];
      document.addEventListener('securitypolicyviolation',e=>{
        events.push([e.effectiveDirective,e.blockedURI,e.disposition,e.isTrusted,e.target===document]);
      });
      for(const type of ['load','error'])document.addEventListener(type,e=>{
        if(e.target instanceof HTMLImageElement)images.push([e.target.id,e.type]);
      },true);
    </script>`+markup;
    await host.call('loadDocument',{url:'https://img.test/',source,contentPolicies,reportPolicies});
    await host.call('whenLoaded');
    const [events,images]=await host.call('evaluate',`(async()=>{
      await new Promise(r=>setTimeout(r,100));
      return [events.sort(),images.sort()];
    })()`);
    return {requests:requests.sort(),events,images};
  } finally {await host.close();}
}

test('img-src prevents parser, CORS and script-created image requests before transport',async()=>{
  const result=await check(["img-src 'self'"],[],`
    <body><img src="/ok.png" id="ok"><img src="https://other.test/no.png#frag" id="fail">
    <script nonce=ok>
      const img=new Image();
      img.crossOrigin='anonymous';
      img.id='cors';
      document.body.appendChild(img);
      img.src='https://other.test/cors.png';
    </script>`);
  expect(result.requests).toEqual(['https://img.test/ok.png']);
  expect(result.images).toEqual([['cors','error'],['fail','error'],['ok','load']]);
  expect(result.events).toEqual(['cors','no'].map(name=>['img-src','https://other.test/'+name+'.png','enforce',true,true]));
},30000);

test('a meta image restriction applies to backgrounds and data URLs while report-only images still load',async()=>{
  const result=await check([],["img-src 'none'"],`
    <meta http-equiv="content-security-policy" content="img-src 'self'">
    <style>body{background-image:url(https://other.test/background.png)}</style>
    <body><img src="/ok.png" id="ok"><img src="data:image/png;base64,${png.toString('base64')}" id="data">`);
  expect(result.requests).toEqual(['https://img.test/ok.png']);
  expect(result.images).toEqual([['data','error'],['ok','load']]);
  expect(result.events).toContainEqual(['img-src','data','enforce',true,true]);
  expect(result.events).toContainEqual(['img-src','https://img.test/ok.png','report',true,true]);
  expect(result.events).toContainEqual(['img-src','https://other.test/background.png','enforce',true,true]);
},30000);

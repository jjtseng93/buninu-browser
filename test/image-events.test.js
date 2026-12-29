import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64');
async function checkImages(source,contentPolicies=[]) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    const path=new URL(url).pathname;
    requests.push(path);
    if (path==='/setup.js') {
      await Bun.sleep(60);
      return new Response('window.log=[]; window.addEventListener("load",()=>log.push("window"));',{headers:{'content-type':'text/javascript'}});
    }
    if (path==='/image.png') return new Response(png,{headers:{'content-type':'image/png'}});
    return new Response('missing',{status:404});
  }});
  try {
    await host.call('loadDocument',{url:'https://image.test/',source:'<!doctype html>'+source,contentPolicies});
    await host.call('whenLoaded');
    const log=await host.call('evaluate','(async()=>{await new Promise(r=>setTimeout(r,80)); return window.log;})()');
    return {log,requests:requests.sort()};
  } finally {await host.close();}
}

test('parser image events survive speculative completion and run once before window load',async()=>{
  const {log,requests}=await checkImages(`
    <script src="/setup.js"></script>
    <img src="/nope" onerror="log.push('error:'+event.isTrusted+':'+this.complete)">
    <img src="/image.png" onload="log.push('load:'+event.isTrusted+':'+this.naturalWidth)">`);
  expect(requests).toEqual(['/image.png','/nope','/setup.js']);
  expect(log.at(-1)).toBe('window');
  expect(log.slice(0,-1).sort()).toEqual(['error:true:true','load:true:1']);
},30000);

test('CSP checks inline handlers on failed parser images and markup inserted after parsing',async()=>{
  const {log,requests}=await checkImages(`
    <script nonce="ok">
      window.log=[];
      addEventListener('securitypolicyviolation',e=>log.push([e.target.id,e.effectiveDirective]));
    </script>
    <img id="initial" src="/bad" onerror="log.push('initial ran')">
    <script nonce="ok">
      const div=document.createElement("div");
      div.innerHTML='<img id="late" src="/missing" style="display:none" onerror="log.push(1)">';
      document.body.appendChild(div);
    </script>`,["script-src 'nonce-ok'"]);
  expect(requests).toEqual(['/bad','/missing']);
  expect(log.sort()).toEqual([['initial','script-src-attr'],['late','script-src-attr']]);
},30000);

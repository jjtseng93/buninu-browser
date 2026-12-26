import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {CdpServer} from '../lib/cdp-server.js';
import {CDP} from '../tools/browser-lab.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64');
test('image decode waits for real pixels, handles detached images and rejects broken or replaced requests',async()=>{
 const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){const path=new URL(req.url).pathname;if(path==='/'){return new Response('<img id="initial" src="/ok.png">',{headers:{'Content-Type':'text/html'}});}if(path==='/slow.png')await Bun.sleep(80);return path==='/bad'?new Response('broken',{status:404}):new Response(png,{headers:{'Content-Type':'image/png'}});}});
 const browser=await createBrowser({spareRenderer:false}),cdpServer=CdpServer.create(browser.context).listen(0),c=new CDP(`ws://127.0.0.1:${cdpServer.port}/devtools/browser/cdp-server`);
 try{
  await c.send('Page.navigate',{url:server.url.href});
  expect(await c.evaluate('(async()=>{await initial.decode();const c=document.createElement("canvas").getContext("2d");c.drawImage(initial,0,0);return [initial.complete,initial.naturalWidth,initial.naturalHeight,c.getImageData(0,0,1,1).data[3]]})()')).toEqual([true,1,1,255]);
  expect(await c.evaluate('(async()=>{const im=new Image();const p=im.decode();im.src="/slow.png";await p;return [im.complete,im.naturalWidth]})()')).toEqual([true,1]);
  expect(await c.evaluate('(async()=>{const im=new Image();im.src="/slow.png";await Promise.all([im.decode(),im.decode()]);let sync=true;const p=im.decode().then(()=>sync);sync=false;return await p})()')).toBe(false);
  expect(await c.evaluate(`(async()=>{const im=new Image();im.src='/ok.png';await im.decode();const before=[im.width,im.height];im.width=7;im.height=9;const explicit=[im.width,im.height];im.removeAttribute('width');im.removeAttribute('height');im.style.cssText='width:30px;height:20px;padding:2px;border:3px solid black;transform:scale(2)';document.body.appendChild(im);const displayed=[im.width,im.height];im.style.display='none';return [before,explicit,displayed,[im.width,im.height]]})()`)).toEqual([[1,1],[7,9],[30,20],[1,1]]);
  expect(await c.evaluate(`(async()=>{
    const x=document.createElement('canvas').getContext('2d'),im=new Image();
    im.src='/ok.png';await im.decode();
    im.removeAttribute('src');x.drawImage(im,0,0);
    const result=[x.getImageData(0,0,1,1).data[3]];
    im.src='/bad';try{await im.decode()}catch{}
    try{x.drawImage(im,0,0)}catch(e){result.push(e instanceof DOMException,e.name)}
    im.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="0" height="10"/>');
    await im.decode();x.drawImage(im,0,0);
    result.push(im.naturalWidth,im.naturalHeight,x.getImageData(0,0,1,1).data[3]);
    try{await createImageBitmap(im)}catch(e){result.push(e.name)}
    return result;
  })()`)).toEqual([0,true,'InvalidStateError',0,10,0,'InvalidStateError']);
  for(const src of['','/bad','http://['])expect(await c.evaluate(`(async()=>{const im=new Image();im.src=${JSON.stringify(src)};try{await im.decode();return 'resolved'}catch(e){return e.name}})()`)).toBe('EncodingError');
  expect(await c.evaluate('(async()=>{const im=new Image();im.src="/slow.png";const p=im.decode().then(()=>"resolved",e=>e.name);await Promise.resolve();im.removeAttribute("src");return await p})()')).toBe('EncodingError');
 }finally{c.close();cdpServer.stop(true);browser.close();server.stop(true);}
},30000);

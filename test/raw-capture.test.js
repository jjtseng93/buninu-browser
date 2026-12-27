import {test,expect,spyOn} from 'bun:test';
import {readFileSync,existsSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';
import {Server} from 'node:net';
import {RendererHost} from '../lib/renderer/host.js';
import {PacketReader,encodePacket,listenCompositor,connectCompositor} from '../lib/renderer/compositor-channel.js';
import {RawFrames} from '../lib/paint/raw-frames.js';
import CanvasKitInit from '../usr/lib/canvaskit/canvaskit.js';
const kit=CanvasKitInit({wasmBinary:readFileSync(new URL('../usr/lib/canvaskit/canvaskit.wasm',import.meta.url))});

test('binary channel handles fragmented packets, rejects oversized input and authenticates peers',async()=>{
 const results=[];const reader=new PacketReader((message,pixels)=>results.push([message,[...pixels]]));
 const bytes=Buffer.concat([encodePacket({id:1},Uint8Array.of(1,2,3)),encodePacket({id:2})]);
 for(let i=0;i<bytes.length;i++)reader.push(bytes.subarray(i,i+1));
 expect(results).toEqual([[{id:1},[1,2,3]],[{id:2},[]]]);
 const header=Buffer.alloc(8);header.writeUInt32LE(0xffffffff,0);
 expect(()=>new PacketReader(()=>{}).push(header)).toThrow('size');
 let reply;const got=new Promise(resolve=>reply=resolve);
 const server=await listenCompositor((message,pixels)=>{server.send({id:message.id,length:pixels.length},pixels.subarray(1,3));},()=>{});
 let peer;
 try{
  await expect(connectCompositor({...server.endpoint,token:'wrong'},()=>{},()=>{})).rejects.toThrow();
  peer=await connectCompositor(server.endpoint,(message,pixels)=>reply([message,[...pixels]]),()=>{});
  const payload=new Uint8Array(1024);payload.set([12,34,56]);
  peer.send({id:8},payload);
  expect(await got).toEqual([{id:8,length:1024},[34,56]]);
 }finally{peer?.close();server.close();}
});

test('raw file owner rejects malformed input and bounds unconsumed frames',()=>{
 const store=new RawFrames();let path;
 try{
  expect(()=>store.write(new Uint8Array(3),1,1,'rgba')).toThrow('Invalid');
  for(let i=0;i<16;i++)path=JSON.parse(store.write(new Uint8Array(4),1,1,'rgba')).path;
  expect(()=>store.write(new Uint8Array(4),1,1,'rgba')).toThrow('stalled');
 }finally{store.close();}
 expect(existsSync(dirname(path))).toBe(false);
});

for(const compositor of [true,false])test(`raw screenshots match PNG and stay fresh after consumer deletion (compositor=${compositor})`,async()=>{
 const host=new RendererHost({compositor});let directory;
 try{
  await host.start();await host.call('resize',32,24,1);
  await host.call('loadDocument',{url:'https://page.test/',source:'<body style="margin:0;background:rgb(211,73,19)">',contentType:'text/html'});
  await host.call('whenLoaded');
  const png=await host.composite('screenshot',{format:'png'});
  const CK=await kit;const image=CK.MakeImageFromEncoded(Buffer.from(png,'base64'));
  const reference=image.readPixels(0,0,{width:32,height:24,colorType:CK.ColorType.RGBA_8888,alphaType:CK.AlphaType.Unpremul,colorSpace:CK.ColorSpace.SRGB});image.delete();
  for(const format of ['rgba','bgra']){
   const frame=JSON.parse(await host.composite('screenshot',{format}));directory=dirname(frame.path);
   const pixels=readFileSync(frame.path);expect(pixels.length).toBe(32*24*4);
   const raw=await host.composite('screenshot',{format,inMemory:true});
   expect([raw.width,raw.height]).toEqual([32,24]);
   expect([...raw.pixels]).toEqual([...pixels]);
   // An embedded view transfers these bytes out of its controller worker.
   // The compositor must retain its current bitmap for the next capture.
   structuredClone(raw.pixels,{transfer:[raw.pixels.buffer]});
   expect(raw.pixels.byteLength).toBe(0);
   if(format==='bgra')for(let i=0;i<pixels.length;i+=4){const r=pixels[i];pixels[i]=pixels[i+2];pixels[i+2]=r;}
   expect([...pixels]).toEqual([...reference]);unlinkSync(frame.path);
   const next=JSON.parse(await host.composite('screenshot',{format}));expect(next.path).not.toBe(frame.path);expect(existsSync(next.path)).toBe(true);unlinkSync(next.path);
  }
  if(compositor){
   const busy=host.call('evaluate',"(()=>{const end=Date.now()+1800;while(Date.now()<end);return 1})()");await Bun.sleep(150);
   const start=performance.now();const raw=JSON.parse(await host.composite('screenshot',{format:'bgra'}));
   expect(performance.now()-start).toBeLessThan(1400);unlinkSync(raw.path);await busy;
  }
 }finally{host.close();}
 expect(existsSync(directory)).toBe(false);
},20000);

test('normal CDP routes raw requests to the controller without changing standard screenshots',async()=>{
 const {createBrowser}=await import('../lib/headless-shell.js');
 const {CdpServer}=await import('../lib/cdp-server.js');
 const {CDP}=await import('../tools/browser-lab.js');
 const browser=await createBrowser({spareRenderer:false});
 const server=CdpServer.create(browser.context).listen(0,'127.0.0.1');
 const cdp=new CDP(`ws://127.0.0.1:${server.port}/devtools/browser/cdp-server`);
 let directory;
 try{
  await cdp.ready;const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});cdp.sessionId=sessionId;
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:16,height:9,deviceScaleFactor:1.75,mobile:false});
  const metrics=await cdp.send('Page.getLayoutMetrics');
  expect(metrics.cssVisualViewport).toMatchObject({pageX:0,pageY:0});
  const {data}=await cdp.send('Page.captureScreenshot',{format:'bgra',clip:{x:0,y:0,width:16,height:15/1.75,scale:1}});
  const frame=JSON.parse(data);directory=dirname(frame.path);
  expect(frame).toMatchObject({version:1,transport:'file',format:'bgra',width:28,height:15});expect(existsSync(frame.path)).toBe(true);
  cdp.events.length=0;
  await cdp.send('Page.startScreencast',{format:'png',maxWidth:4,maxHeight:2,clip:{x:0,y:0,width:4,height:2,scale:1},everyNthFrame:1});
  let event;for(let i=0;i<100;i++){event=cdp.events.find(e=>e.method==='Page.screencastFrame');if(event)break;await Bun.sleep(20);}
  expect(event).toBeDefined();
  const crop=Buffer.from(event.params.data,'base64');
  // Native 1.75 density is preserved, rather than rescaling to maxWidth/maxHeight.
  expect([crop.readUInt32BE(16),crop.readUInt32BE(20)]).toEqual([7,4]);
  await cdp.send('Page.screencastFrameAck',{sessionId:event.params.sessionId});
  await cdp.send('Page.stopScreencast');
  cdp.events.length=0;
  const zero={x:0,y:0,width:0,height:0,scale:1};
  await cdp.send('Page.startScreencast',{format:'png',clip:zero});
  let notice;for(let i=0;i<100;i++){notice=cdp.events.find(e=>e.method==='Page.screencastFrame');if(notice)break;await Bun.sleep(20);}
  expect(notice).toBeDefined();
  const placeholder=Buffer.from(notice.params.data,'base64');
  expect([placeholder.readUInt32BE(16),placeholder.readUInt32BE(20)]).toEqual([1,1]);
  await cdp.send('Page.stopScreencast');
  await expect(cdp.send('Page.captureScreenshot',{format:'png',clip:zero})).rejects.toThrow('Invalid screenshot clip');
  const png=await cdp.send('Page.captureScreenshot',{format:'png'});
  expect([...Buffer.from(png.data,'base64').subarray(0,4)]).toEqual([137,80,78,71]);
 }finally{cdp.close();server.stop(true);browser.close();}
 expect(existsSync(directory)).toBe(false);
},20000);

test('closing during listener startup releases the listener and only a new host remains usable',async()=>{
 const host=new RendererHost(),listeners=[],closed=[];
 const original=Server.prototype.listen;
 const listening=spyOn(Server.prototype,'listen').mockImplementation(function(...args){
  listeners.push(this);closed.push(new Promise(resolve=>this.once('close',resolve)));
  return original.apply(this,args);
 });
 let pending;
 try{pending=host.start();host.close();}finally{listening.mockRestore();}
 await expect(pending).rejects.toThrow('closed');
 expect(listeners).toHaveLength(1);
 // Cancellation rejects before listen() resolves. Its later continuation
 // must close that newly-created listener instead of leaving a server alive.
 await Promise.all(closed);
 expect(listeners[0].listening).toBe(false);
 await expect(host.start()).rejects.toThrow('Renderer is closed');
 expect(host.pid).toBeNull();
 const fresh=new RendererHost();
 try{
  await fresh.start();expect(fresh.pid).toBeGreaterThan(0);
  await fresh.call('loadDocument',{url:'about:blank',source:'<body>fresh host</body>',contentType:'text/html'});
  const png=await fresh.composite('screenshot',{format:'png'});
  expect([...Buffer.from(png,'base64').subarray(0,4)]).toEqual([137,80,78,71]);
 }finally{fresh.close();}
},15000);

for(const compositor of [true,false])test(`fractional CDP clips preserve exact physical dimensions and raw pixels (compositor=${compositor})`,async()=>{
 const host=new RendererHost({compositor});
 try {
  await host.start();await host.call('resize',16,9,1.75);
  await host.call('loadDocument',{url:'https://clip.test/',contentType:'text/html',source:'<body style="margin:0;background:red"><div style="height:3px;background:blue"></div><div style="height:100px"></div>'});
  await host.call('whenLoaded');
  const full=JSON.parse(await host.composite('screenshot',{format:'rgba'}));
  expect([full.width,full.height]).toEqual([28,16]);
  const clip={x:0,y:0,width:16,height:15/1.75,scale:1};
  const cropped=JSON.parse(await host.composite('screenshot',{format:'rgba',clip}));
  expect([cropped.width,cropped.height]).toEqual([28,15]);
  expect(readFileSync(cropped.path)).toEqual(readFileSync(full.path).subarray(0,28*15*4));
  const CK=await kit;const png=CK.MakeImageFromEncoded(Buffer.from(await host.composite('screenshot',{format:'png',clip}),'base64'));
  expect([png.width(),png.height()]).toEqual([28,15]);png.delete();
  await host.composite('scroll',0,4);
  const offset=await host.composite('scrollOffset');
  const scrolled=JSON.parse(await host.composite('screenshot',{format:'bgra',clip:{...clip,y:offset.y}}));
  expect([...readFileSync(scrolled.path).subarray(0,4)]).toEqual([0,0,255,255]);
  await expect(host.composite('screenshot',{format:'rgba',clip:{...clip,width:Infinity}})).rejects.toThrow();
 }finally{host.close();}
},20000);

test('scale-one full-width fractional clip borrows contiguous raster bytes',async()=>{
 const {captureViewport}=await import('../lib/paint/frame.js');
 const tile={x:0,y:0,scale:1.75,pixelWidth:28,pixelHeight:16,pixels:new Uint8Array(28*16*4)};
 const frame=captureViewport(tile,0,0,16,9,{x:0,y:0,width:16,height:15/1.75,scale:1});
 expect(frame.pixels.buffer).toBe(tile.pixels.buffer);
 expect(frame.pixels.byteLength).toBe(28*15*4);
});

test('in-flight raw capture follows an origin renderer swap without exposing compositor closed',async()=>{
 const {createBrowser}=await import('../lib/headless-shell.js');
 const server=Bun.serve({port:0,fetch:()=>new Response('<body style="margin:0;background:rgb(211,73,19)">',{headers:{'content-type':'text/html'}})});
 const browser=await createBrowser({spareRenderer:false});
 const original=RendererHost.prototype.composite;let rejectCapture,armed=true;
 const reached=Promise.withResolvers();
 RendererHost.prototype.composite=function(method,...params){
  if(armed&&method==='screenshot'){
   armed=false;reached.resolve();return new Promise((_,reject)=>rejectCapture=reject);
  }
  return original.call(this,method,...params);
 };
 try{
  // A pristine about:blank renderer can adopt the first web origin. Use it
  // before navigating so the screenshot actually outlives its renderer.
  await browser.context.evaluate('document.title = "old document"');
  const oldPid=browser.rendererPid;
  const pending=browser.context.screenshot({format:'bgra'});
  await reached.promise;
  await browser.context.navigate(`http://127.0.0.1:${server.port}/`);
  expect(browser.rendererPid).not.toBe(oldPid);
  rejectCapture(Error('compositor closed'));
  const frame=JSON.parse(await pending);const bytes=readFileSync(frame.path);
  expect(frame.format).toBe('bgra');expect([...bytes.subarray(0,4)]).toEqual([19,73,211,255]);
  unlinkSync(frame.path);
 }finally{RendererHost.prototype.composite=original;browser.close();server.stop(true);}
},20000);

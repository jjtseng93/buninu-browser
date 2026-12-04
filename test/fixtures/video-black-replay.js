import assert from 'node:assert/strict';
import '../../vendor/ses/dist/ses.mjs';
import {createPageRenderer,loadGraphics} from '../../lib/renderer/page-renderer.js';
import {compositeVideo} from '../../lib/renderer/video-presentation.js';
import {captureViewport} from '../../lib/paint/frame.js';

const {CanvasKit:kit} = await loadGraphics();
lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});
let readbacks = 0, clears = 0, checks = 0;
const clear=kit.Canvas.prototype.clear;
kit.Canvas.prototype.clear=function(...args){clears++;return clear.apply(this,args)};
const makeSurface = kit.MakeSurface, makeRasterDirectSurface=kit.MakeRasterDirectSurface;
const trackSurface = surface => {
  const snapshot = surface.makeImageSnapshot.bind(surface);
  surface.makeImageSnapshot = () => {
    const image = snapshot(), read = image.readPixels.bind(image);
    image.readPixels = (...args) => { readbacks++; return read(...args); };
    return image;
  };
  return surface;
};
kit.MakeSurface=(...args)=>trackSurface(makeSurface(...args));
kit.MakeRasterDirectSurface=(...args)=>trackSurface(makeRasterDirectSurface(...args));
const source = `<style>body{margin:0;background:#182331;color:white;height:500px}
#wrap{position:absolute;left:12px;top:14px;width:160px;height:90px;overflow:hidden;border-radius:13px}
video{display:block;width:160px;height:90px}#caption{position:absolute;left:5px;top:55px;background:#6548;font:12px sans-serif}
#marker{position:absolute;left:210px;top:10px;width:25px;height:15px;background:red}
#shadow{position:absolute;left:180px;top:15px;width:5px;height:50px;box-shadow:-5px 3px 12px #0009}
</style><div id=wrap><video id=v src=clip.mp4></video><span id=caption>Caption</span></div><div id=marker></div><div id=shadow></div>`;
function framePixels(alpha) {
  const pixels = new Uint8Array(32*18*4);
  for (let i=0;i<pixels.length;i+=4) pixels.set([(i*37+13)%256,(i*17+71)%256,(i*53+119)%256,i%20===0?alpha:255],i);
  return pixels;
}
async function makeClient(alpha) {
  const client = {messages:[],errors:[],traces:[],tile:null,frame:null};
  let allocation = 0;
  client.renderer = await createPageRenderer({trace:m=>client.traces.push(m),renderMinInterval:1000,
    allocateFramePixels(bytes) {
      const offset = [0, 4, 1][allocation++ % 3];
      const storage = new Uint8Array(new SharedArrayBuffer(offset + bytes + 3));
      storage.fill(0xca, 0, offset);
      storage.fill(0xca, offset + bytes);
      return storage.subarray(offset, offset + bytes);
    },
    onFrame:frame=>{client.tile=frame.tile;},onVideo:message=>client.messages.push(message),
    reportError:error=>client.errors.push(String(error)),
    fetchResource:async url=>({ok:true,url,body:new Uint8Array([1]),contentType:'video/mp4'}),
    videoDecoder:{probe:async()=>({duration:100,video:{width:32,height:18}}),
      decode:async()=>({width:32,height:18,fps:30,nextFrame:()=>framePixels(alpha),seek(){},close(){}})},
  });
  client.renderer.setScripting('ses');client.renderer.resize(320,220,1.25);
  return client;
}
async function load(client,suffix='') {
  await client.renderer.loadDocument({url:'https://video.test/'+suffix,contentType:'text/html',source});
  await client.renderer.whenLoaded();await client.renderer.evaluate("document.getElementById('v').play()");
  await layer(client);
}
async function layer(client) {
  for (let i=0;i<100&&!client.tile?.videoLayer;i++) { await Bun.sleep(5); await client.renderer.screenshot({format:'rgba'}); }
  assert.ok(client.tile?.videoLayer,'independent presentation exists');
}
function seed(client,alpha,serial=2) {
  const message = client.messages.findLast(message=>message.type==='video-open'&&message.id===client.tile.videoLayer.id);
  const meta = new Int32Array(message.shared,0,4), pixels = framePixels(alpha);
  Atomics.store(meta,0,serial-1);new Uint8Array(message.shared,16,pixels.length).set(pixels);
  Atomics.store(meta,1,32);Atomics.store(meta,2,18);Atomics.store(meta,0,serial);
  client.frame = {pixels,width:32,height:18};
  return {meta,shared:message.shared};
}

for (const alpha of [255,127]) {
  // The reference never receives a shared frame, so it takes the original
  // Skia ordinary pass and both mask passes, using identical decoder pixels.
  const reference = await makeClient(alpha), candidate = await makeClient(alpha), clients = [reference,candidate];
  async function mutate(expression) { for (const client of clients) await client.renderer.evaluate(expression); }
  function compare(label,fast=alpha===255) {
    const before = reference.tile, after = candidate.tile;
    assert.ok(after.pixels.buffer instanceof SharedArrayBuffer,label+' allocator ownership');
    const storage = new Uint8Array(after.pixels.buffer);
    assert.ok(storage.subarray(0,after.pixels.byteOffset).every(byte=>byte===0xca),label+' untouched prefix');
    assert.ok(storage.subarray(after.pixels.byteOffset+after.pixels.byteLength).every(byte=>byte===0xca),label+' untouched suffix');
    assert.equal(Boolean(after.videoLayer),Boolean(before.videoLayer),label+' eligibility');
    if (before.videoLayer) {
      assert.deepEqual(after.videoLayer.rect,before.videoLayer.rect,label+' rect');
      assert.deepEqual(after.videoLayer.base,before.videoLayer.base,label+' base');
      assert.deepEqual(after.videoLayer.mask,before.videoLayer.mask,label+' mask');
    }
    const expected = fast&&before.videoLayer ? compositeVideo(before,candidate.frame).pixels : before.pixels;
    // AssertionError construction can itself fail after SES freezes Bun's
    // Error.stackTraceLimit. Keep exact equality, but preserve the real pixel
    // failure with an ordinary Error; only a failure scans for diagnostics.
    if (!Bun.deepEquals(after.pixels,expected,true)) {
      let offset=0;
      while (offset<Math.min(after.pixels.length,expected.length)&&after.pixels[offset]===expected[offset]) offset++;
      throw new Error('video black replay pixel mismatch: '+JSON.stringify({
        label,alpha,fast,offset,
        x:Math.floor(offset/4)%after.pixelWidth,y:Math.floor(offset/(4*after.pixelWidth)),channel:offset%4,
        actual:after.pixels[offset]??null,expected:expected[offset]??null,
        actualSize:[after.pixelWidth,after.pixelHeight],referenceSize:[before.pixelWidth,before.pixelHeight],
        actualBytes:after.pixels.byteLength,expectedBytes:expected.byteLength,
        actualByteOffset:after.pixels.byteOffset,expectedByteOffset:expected.byteOffset,
      }));
    }
    checks++;
  }
  async function repaint(label,expression,fast=alpha===255) {
    await mutate(expression);compare(label,fast);
  }
  try {
    for (const client of clients) await load(client);
    seed(candidate,alpha);
    const before = clears, beforeReads = readbacks;
    await reference.renderer.evaluate("document.getElementById('marker').style.background='orange'");
    const referenceClears = clears-before;
    const middle = clears;
    await candidate.renderer.evaluate("document.getElementById('marker').style.background='orange'");
    assert.equal(referenceClears,3);assert.equal(clears-middle,alpha===255?2:3);
    // The page background makes both rasters opaque, even for an alpha video;
    // owned surface storage now avoids readPixels for all of these passes.
    assert.equal(readbacks-beforeReads,0);compare('warm');
    await repaint('contain a wide video inside a taller box', "document.querySelector('video').style.height='122px'");
    const contained = candidate.tile.videoLayer.rect;
    assert.deepEqual(contained, {x:15,y:38,width:200,height:113});
    const pixel = (tile,x,y) => Array.from(tile.pixels.subarray((y*tile.pixelWidth+x)*4,(y*tile.pixelWidth+x)*4+4));
    assert.deepEqual(pixel(reference.tile,90,30),[0,0,0,255],'letterbox in ordinary paint');
    assert.deepEqual(pixel(candidate.tile,90,30),[0,0,0,255],'letterbox during playback');
    await repaint('explicit fill', "document.querySelector('video').style.objectFit='fill'");
    assert.equal(candidate.tile.videoLayer.rect.height,153);
    await repaint('restore video', "document.querySelector('video').style.cssText=''");
    if (alpha === 255) {
      const plain = candidate.tile.pixels.slice();
      for (const expression of [
        "window.track = document.querySelector('video').addTextTrack('captions'); window.cue = new VTTCue(0,99,'First caption'); cue.snapToLines=false; cue.line=60; track.mode='showing'; track.addCue(cue)",
        "cue.text='Second caption'",
        "track.mode='hidden'",
      ]) {
        await reference.renderer.evaluate(expression);
        await reference.renderer.screenshot({format:'rgba'});
        const beforeCue = candidate.traces.length;
        await candidate.renderer.evaluate(expression);
        await candidate.renderer.screenshot({format:'rgba'});
        const hidden = expression.includes("'hidden'");
        const operations = candidate.traces.slice(beforeCue);
        assert.ok(operations.some(s=>s.includes('composed video captions from retained page layers')));
        assert.ok(!operations.some(s=>s.includes('restyle and relayout') || s.includes('paint damage')));
        const expected = compositeVideo(reference.tile,candidate.frame).pixels;
        assert.ok(candidate.tile.pixels.every((v,i)=>Math.abs(v-expected[i])<=2),'caption under foreground agrees with ordinary raster');
        assert.equal(candidate.tile.pixels.every((v,i)=>v===plain[i]),hidden);
      }
    }
    const oldTile = candidate.tile, oldPixels = oldTile.pixels.slice(), oldBase = oldTile.videoLayer.base.slice(), oldMask = oldTile.videoLayer.mask.slice();
    const raw = await candidate.renderer.screenshot({format:'rgba'});
    assert.deepEqual(raw.pixels,captureViewport(candidate.tile,0,0,320,220).pixels);
    assert.notEqual(raw.pixels.buffer,candidate.tile.pixels.buffer);
    const bgra = await candidate.renderer.screenshot({format:'bgra'}), swapped = raw.pixels.slice();
    for (let i=0;i<swapped.length;i+=4) { const red=swapped[i];swapped[i]=swapped[i+2];swapped[i+2]=red; }
    assert.deepEqual(bgra.pixels,swapped);
    const canvasPixels = [];
    for (const client of clients) canvasPixels.push(await client.renderer.evaluate(`var copy=document.createElement('canvas');copy.width=32;copy.height=18;var cx=copy.getContext('2d');cx.drawImage(document.getElementById('v'),0,0,32,18);Array.from(cx.getImageData(0,0,32,18).data)`));
    assert.deepEqual(canvasPixels[0],canvasPixels[1],'native video image remains available');
    for (const [label,expression] of [
      ['outside',"document.getElementById('marker').style.background='blue'"],
      ['caption',"document.getElementById('caption').textContent='Changed text'"],
      ['selection',"var t=document.getElementById('caption').firstChild;getSelection().setBaseAndExtent(t,0,t,5)"],
      ['selection-clear',"getSelection().removeAllRanges()"],
      ['opacity',"document.getElementById('wrap').style.opacity='.6'"],
      ['rounded',"document.getElementById('wrap').style.borderRadius='21px'"],
      ['transform',"document.getElementById('wrap').style.transform='scale(.9) translateX(7.3px)'"],
      ['shadow',"document.getElementById('shadow').style.boxShadow='-8px 3px 20px #000b'"],
    ]) await repaint(label,expression);
    assert.deepEqual(oldTile.pixels,oldPixels);assert.deepEqual(oldTile.videoLayer.base,oldBase);assert.deepEqual(oldTile.videoLayer.mask,oldMask);
    await mutate("document.getElementById('wrap').style.opacity='1';document.getElementById('wrap').style.transform='none'");
    for (const client of clients) await layer(client);
    seed(candidate,alpha);
    await repaint('warm restored presentation', "document.getElementById('marker').style.background='purple'");
    // A writer's odd serial must leave the previous coherent native/frame pair.
    const message = candidate.messages.findLast(message=>message.type==='video-open');
    Atomics.store(new Int32Array(message.shared,0,4),0,3);
    new Uint8Array(message.shared,16,32*18*4).fill(0);
    await repaint('incomplete-shared-frame',"document.getElementById('marker').style.background='lime'");
    seed(candidate,alpha,4);
    // Controls alone currently need a separate layout invalidation to refresh
    // their display-list bit, so force geometry here to exercise the layer.
    await repaint('controls',"document.getElementById('v').controls=true;document.getElementById('marker').style.width='26px'");
    assert.ok(candidate.tile.videoLayer,'controls retain independent video presentation');
    await mutate("document.getElementById('v').controls=false;document.getElementById('marker').style.width='27px'");
    for (const client of clients) await layer(client);seed(candidate,alpha);
    await repaint('controls-restored',"document.getElementById('marker').style.background='cyan'");
    await repaint('two-videos',"var extra=document.createElement('video');extra.id='extra';document.body.append(extra)",false);
    assert.equal(candidate.tile.videoLayer,null);
    await mutate("document.getElementById('extra').remove()");
    for (const client of clients) await layer(client);seed(candidate,alpha);
    await repaint('one-video-restored',"document.getElementById('marker').style.background='pink'");
    await repaint('paused',"document.getElementById('v').pause()",false);
    assert.equal(candidate.tile.videoLayer,null);
    await mutate("document.getElementById('v').play()");
    for (const client of clients) await layer(client);seed(candidate,alpha);
    await repaint('resumed',"document.getElementById('marker').style.background='brown'");
    for (const client of clients) await load(client,'next');seed(candidate,alpha);
    await repaint('navigation',"document.getElementById('marker').style.background='orange'");
    for (const client of clients) assert.deepEqual(client.errors,[]);
  } finally { for (const client of clients) client.renderer.dispose(); }
}
console.log(`video black replay integration passed: ${checks} paired states`);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('manual canvas capture delivers the next drawing to a video', async () => {
  const host = new RendererHost();
  await host.start();
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',source:'<video></video>'});
    const evaluate = expression => host.call('evaluate',expression);
    await evaluate(`globalThis.canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d');
      globalThis.stream=canvas.captureStream(0);
      globalThis.track=stream.getVideoTracks()[0];
      globalThis.video=document.querySelector('video');
      video.srcObject=stream;globalThis.started=false;video.play().then(()=>started=true);
      globalThis.draw=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,10,10)};
      globalThis.pixel=()=>{const x=document.createElement('canvas').getContext('2d');
        x.drawImage(video,0,0);return x.getImageData(1,1,1,1).data.slice(0,3).join(',')};
      ctx.getImageData(0,0,1,1);void 0`);
    expect(await evaluate('track instanceof CanvasCaptureMediaStreamTrack && track.canvas===canvas')).toBe(true);
    expect(await evaluate(`(() => {
      const constraints = track.getConstraints();
      constraints.width = 1;
      const fresh = track.getConstraints();
      return Object.getPrototypeOf(fresh) === Object.prototype && !("width" in fresh)
        && Object.keys(track.clone().getConstraints()).length === 0;
    })()`)).toBe(true);
    expect(await evaluate(`(() => {
      const other = canvas.captureStream(12).getVideoTracks()[0], clone = other.clone();
      const id = other.getSettings().deviceId;
      other.stop();
      clone.stop();
      return [typeof id === 'string' && id.length > 0, id !== track.getSettings().deviceId,
        clone.getSettings().deviceId === id, Object.keys(other.getSettings()).join(',')];
    })()`)).toEqual([true,true,true,'deviceId']);
    expect(await evaluate(`(() => {
      const clone = track.clone(), caps = clone.getCapabilities();
      caps.width.min = 0;
      caps.resizeMode.push("crop-and-scale");
      clone.stop();
      const fresh = clone.getCapabilities();
      return [Object.getPrototypeOf(fresh.width) === Object.prototype,
        fresh.width.min, fresh.width.max, fresh.height.min, fresh.frameRate.max,
        fresh.resizeMode.join(","), fresh.deviceId === track.getSettings().deviceId];
    })()`)).toEqual([true,300,300,150,0,'none',true]);
    expect(await evaluate('video.readyState')).toBe(0);
    expect(await evaluate('started')).toBe(false);
    expect(await evaluate(`(async()=>{
      const waiting=document.createElement('video');waiting.srcObject=new MediaStream();
      const first=waiting.play().catch(e=>e.name),second=waiting.play().catch(e=>e.name);
      waiting.pause();return (await Promise.all([first,second])).join(',');
    })()`)).toBe('AbortError,AbortError');
    await evaluate(`globalThis.pausedVideo=document.createElement('video');
      pausedVideo.srcObject=stream;
      pausedVideo.addEventListener('play',()=>pausedVideo.pause(),{once:true});
      pausedVideo.play().catch(()=>{});void 0`);
    await evaluate("draw('red')");
    expect(await evaluate('pausedVideo.getVideoPlaybackQuality().totalVideoFrames')).toBe(0);
    expect(await evaluate('pixel()')).toBe('255,0,0');
    expect(await evaluate('started')).toBe(true);
    await evaluate("draw('lime')");
    expect(await evaluate('pixel()')).toBe('255,0,0');
    await evaluate('track.requestFrame()');
    expect(await evaluate('pixel()')).toBe('255,0,0');
    await evaluate("draw('blue')");
    expect(await evaluate('pixel()')).toBe('0,0,255');
    expect(await evaluate(`(()=>{const before=track.getSettings();canvas.width=166;canvas.height=72;
      const after=track.clone().getSettings();return Object.getPrototypeOf(after)===Object.prototype &&
        before.width===300 && after.width===300 && after.height===150 && after.frameRate===0})()`)).toBe(true);
    await evaluate(`globalThis.copy=track.clone();video.srcObject=new MediaStream([copy]);video.play();
      track.stop();track.requestFrame();draw('lime')`);
    expect(await evaluate('track.clone().canvas===canvas')).toBe(true);
    await evaluate("copy.requestFrame();draw('red')");
    expect(await evaluate('pixel()')).toBe('255,0,0');
    expect(await evaluate("[copy.getSettings().width,copy.getSettings().height,video.videoWidth,video.videoHeight]")).toEqual([166,72,166,72]);
    await evaluate("copy.stop();copy.requestFrame();draw('blue')");
    expect(await evaluate('pixel()')).toBe('255,0,0');
  } finally { await host.close(); }
});

test('capture constraints replace atomically and preserve independent clone requests', async () => {
  const host = new RendererHost();
  await host.start();
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',source:'<canvas></canvas>'});
    expect(await host.call('evaluate', `(async()=>{
      const track=document.querySelector('canvas').captureStream(12).getVideoTracks()[0];
      await track.applyConstraints({width:{exact:300},frameRate:{ideal:24}});
      const clone=track.clone();
      let error;
      try { await track.applyConstraints({width:{max:100}}); }
      catch(e) { error=[e instanceof OverconstrainedError,e.constraint]; }
      const retained=track.getConstraints().width.exact;
      await track.applyConstraints();
      return [error,retained,Object.keys(track.getConstraints()),clone.getConstraints().width.exact,track.getSettings().frameRate];
    })()`)).toEqual([[true,'width'],300,[],300,12]);
  } finally { await host.close(); }
});

test('canvas capture reports nominal frame rates for automatic, manual and timed sources', async () => {
  const host = new RendererHost();
  await host.start();
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',source:'<canvas></canvas>'});
    expect(await host.call('evaluate', `[[],[0],[12],[120]].map(args=>{
      const track=document.querySelector('canvas').captureStream(...args).getVideoTracks()[0];
      const {frameRate,resizeMode}=track.getSettings();
      track.stop();
      return [frameRate,resizeMode];
    })`)).toEqual([[60,'none'],[0,'none'],[12,'none'],[120,'none']]);
  } finally { await host.close(); }
});

test.each([
  ['webgl',false], ['webgl',true], ['webgl2',false], ['webgl2',true],
])('%s captures rate-limited frames (explicit preservation: %s)', async (context,preserve) => {
  const host = new RendererHost();
  await host.start();
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',source:'<canvas width="4" height="4"></canvas><video></video>'});
    const evaluate = expression => host.call('evaluate',expression);
    await evaluate(`const canvas=document.querySelector('canvas'),video=document.querySelector('video');
      const gl=canvas.getContext('${context}'${preserve?',{preserveDrawingBuffer:true}':''});
      globalThis.preserved=gl.getContextAttributes().preserveDrawingBuffer;
      globalThis.readBuffer=()=>{const p=new Uint8Array(4);
        gl.readPixels(1,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return p.join(',')};
      const stream=canvas.captureStream(2);
      video.srcObject=stream;video.play();
      globalThis.paint=(r,g,b)=>{gl.clearColor(r,g,b,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.flush()};
      const sample=document.createElement('canvas').getContext('2d');
      globalThis.color=()=>{if(video.readyState<2)return '';sample.drawImage(video,0,0);
        return sample.getImageData(1,1,1,1).data.slice(0,3).join(',')};
      paint(1,0,0)`);
    const waitColor = async expected => {
      for(let i=0;i<100;i++){if(await evaluate('color()')===expected)return;await Bun.sleep(10);}
      expect(await evaluate('color()')).toBe(expected);
    };
    await waitColor('255,0,0');
    await evaluate('paint(0,1,0)');
    await Bun.sleep(30);
    expect(await evaluate('color()')).toBe('255,0,0');
    await Bun.sleep(500);
    await evaluate('paint(0,0,1)');
    await waitColor('0,0,255');
    expect(await evaluate('preserved')).toBe(preserve);
    await host.call('screenshot');
    expect(await evaluate('readBuffer()')).toBe(preserve?'0,0,255,255':'0,0,0,0');
    expect(await evaluate('color()')).toBe('0,0,255');
  } finally { await host.close(); }
});

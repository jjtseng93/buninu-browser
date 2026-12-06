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
      video.srcObject=stream;video.play();
      globalThis.draw=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,10,10)};
      globalThis.pixel=()=>{const x=document.createElement('canvas').getContext('2d');
        x.drawImage(video,0,0);return x.getImageData(1,1,1,1).data.slice(0,3).join(',')};
      ctx.getImageData(0,0,1,1);void 0`);
    expect(await evaluate('track instanceof CanvasCaptureMediaStreamTrack && track.canvas===canvas')).toBe(true);
    expect(await evaluate('video.readyState')).toBe(0);
    await evaluate("draw('red')");
    expect(await evaluate('pixel()')).toBe('255,0,0');
    await evaluate("draw('lime')");
    expect(await evaluate('pixel()')).toBe('255,0,0');
    await evaluate('track.requestFrame()');
    expect(await evaluate('pixel()')).toBe('255,0,0');
    await evaluate("draw('blue')");
    expect(await evaluate('pixel()')).toBe('0,0,255');
    expect(await evaluate(`(()=>{const before=track.getSettings();canvas.width=166;canvas.height=72;
      const after=track.clone().getSettings();return Object.getPrototypeOf(after)===Object.prototype &&
        before.width===300 && after.width===166 && after.height===72 && after.frameRate===0})()`)).toBe(true);
  } finally { await host.close(); }
});

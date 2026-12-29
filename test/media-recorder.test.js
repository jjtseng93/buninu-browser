import {test,expect} from 'bun:test';
import wasmpeg,{gpu} from '../vendor/wasmpeg/src/js/index.js';
import {RendererHost} from '../lib/renderer/host.js';
import {encodeVP8,encodeOpus} from '../lib/media/recording-codecs.js';
import {createWebMRecording} from '../lib/media/webm-recording.js';

test('WebM chunks preserve independent VP8 keyframes and trim encoder padding from stereo PCM',async()=>{
  await wasmpeg.load();
  const highRate=encodeOpus(Float32Array.from({length:9600},(_,i)=>Math.sin(i*.05)),2,500000);
  expect(highRate.packets.some(packet=>packet.data.length>0)).toBeTrue();
  const chunks = [], muxer = createWebMRecording({width:32,height:24});
  expect(muxer.take().length).toBe(0);
  for(let i=0;i<2;i++){
    const samples = Float32Array.from({length:9600},(_,j) => Math.sin(j*.05));
    muxer.audioFrames(encodeOpus(samples,2,96000),i*100,4800);
    const pixels = Uint8Array.from({length:32*24*4},(_,j)=>j%4===3 || j%4===i ? 255 : 0);
    muxer.videoFrame(await encodeVP8(pixels,32,24),i*100);
    chunks.push(muxer.take());
  }
  const bytes = new Uint8Array(Bun.concatArrayBuffers(chunks));
  expect(gpu.probe(bytes).streams.map(t=>t.type)).toEqual(['video','audio']);
  const video = gpu.createDecoder(bytes);
  try {
    const red = video.nextFrame(), green = video.nextFrame();
    expect(red[0]).toBeGreaterThan(220);
    expect(red[1]).toBeLessThan(30);
    expect(green[0]).toBeLessThan(30);
    expect(green[1]).toBeGreaterThan(220);
    expect(video.nextFrame()).toBeNull();
  } finally { video.close(); }
  const audio = gpu.createAudioDecoder(bytes);
  try {
    expect(audio.sampleRate).toBe(48000);
    expect(audio.channels).toBe(2);
    let count=0,energy=0,chunk;
    while ((chunk=audio.nextSamples())) {
      count+=chunk.length;
      for(const x of chunk)energy+=x*x;
    }
    expect(count).toBe(19200);
    expect(energy/count).toBeGreaterThan(.1);
  } finally { audio.close(); }
});

test('a page records its own canvas, preserves stop order, and rejects incompatible streams',async()=>{
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://media.test/',source:'<canvas width=32 height=24></canvas>'});
    const result = await host.call('evaluate',`(async()=>{
      const canvas = document.querySelector('canvas'), ctx=canvas.getContext('2d');
      const stream = canvas.captureStream(), track=stream.getVideoTracks()[0];
      const r=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
      const errors=[],events=[],chunks=[];
      const check=fn=>{try{fn();}catch(e){errors.push([e.name,e instanceof DOMException]);}};
      check(()=>new MediaRecorder(stream,{mimeType:'video/mp4'}));
      check(()=>new MediaRecorder(stream,{mimeType:'audio/webm'}).start());
      check(()=>new MediaRecorder(stream,{videoKeyFrameIntervalCount:1,videoKeyFrameIntervalDuration:3}).start());
      check(()=>r.requestData());
      for(const name of ['start','pause','resume','dataavailable','stop','error'])
        r.addEventListener(name,e=>events.push(e.isTrusted?e.type:'untrusted'));
      const started=new Promise(resolve=>r.onstart=resolve);
      const stopped=new Promise(resolve=>r.onstop=resolve);
      r.ondataavailable=e=>chunks.push(e.data);
      r.start();
      ctx.fillStyle='red';ctx.fillRect(0,0,32,24);
      await started;
      r.pause();r.pause();r.resume();r.stop();r.stop();
      await stopped;
      const data=await new Blob(chunks).arrayBuffer();
      return {events,errors,state:r.state,format:chunks[0].type,bytes:Array.from(new Uint8Array(data))};
    })()`);
    expect(result.state).toBe('inactive');
    expect(result.events).toEqual(['start','pause','resume','dataavailable','stop']);
    expect(result.errors).toEqual([['NotSupportedError',true],['NotSupportedError',true],['NotSupportedError',true],['InvalidStateError',true]]);
    expect(result.format).toBe('video/webm;codecs=vp8');
    await wasmpeg.load();
    const video=gpu.createDecoder(Uint8Array.from(result.bytes));
    try {
      expect([video.width,video.height]).toEqual([32,24]);
      expect(video.nextFrame()[0]).toBeGreaterThan(220);
    } finally { video.close(); }
  } finally { host.close(); }
},30000);

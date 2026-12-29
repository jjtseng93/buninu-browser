import {canvasKit} from './canvas-2d.js';
import {encodeVP8, encodeOpus} from '../media/recording-codecs.js';
import {createWebMRecording} from '../media/webm-recording.js';

const now = performance.now.bind(performance);
const schedule = globalThis.setTimeout, cancel = globalThis.clearTimeout;
const maxPixels = 16 * 1024 * 1024, maxBytes = 256 * 1024 * 1024;

// Black for disabled/muted tracks. Premultiplied pixels composite transparent
// areas over black before dropping alpha. Keep no borrowed image across await.
function videoPixels(image, width, height) {
  const kit = canvasKit();
  if (width > 16383 || height > 16383 || width*height > maxPixels) throw Error('Frame too large');
  const pixels = image ? image.readPixels(0,0,{
    width,height,alphaType:kit.AlphaType.Premul,colorType:kit.ColorType.RGBA_8888,colorSpace:kit.ColorSpace.SRGB,
  }) : new Uint8Array(width*height*4);
  if (!pixels) throw Error('Unable to read frame');
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  return pixels;
}

// The capture clock excludes pauses. Only one expensive video encode can be
// in flight at once. Audio and the control queue continue independently.
export function recordingSession({input,slice,container,audioRate,videoRate,finish,deliver}) {
  const video = input.video ? input.settings() : null;
  const muxer = createWebMRecording(video,container);
  let timer, closed = false, paused = false, ready = false;
  let startTime = now(), elapsed = 0, lastVideo = -Infinity, pending;
  let audioStart = 0, sampleCount = 0, pcm = [], firstTime = 0;
  const started = Promise.withResolvers();
  let size = 0, serial = Promise.resolve();
  // Inactivation for a changed track set is queued. An explicit stop() in
  // the same task wins and must not leave an extra error for a later session.
  let changed = false;
  const unlisten = input.listen(() => {
    if (changed) return;
    changed = true;
    schedule(() => { if (!closed) finish('InvalidModificationError'); },0);
  });
  const time = () => paused ? elapsed : elapsed+now()-startTime;
  const fail = () => { if (!closed) finish('UnknownError'); };
  function write(bytes) {
    size += bytes.length;
    if (size > maxBytes) throw Error('Recording size exceeded');
  }
  function gatherAudio(position, flush) {
    if (!input.read) return;
    // Hardware PCM arrives in packets on the device clock. Empty space at
    // the end of the current packet isn't silence. Wait for those samples
    // on the next tick, keeping the output timeline sample-contiguous.
    const available=input.read.available?.();
    const count=Math.min(48000,available==null ? Math.round(position*48)-sampleCount :
      paused ? 0 : available);
    if (count > 0) {
      // Convert planar Web Audio to interleaved stereo at Opus's time base.
      const data = input.read(48000,count), samples = new Float32Array(count*2);
      if (data) {
        const right = data.length > count ? count : 0;
        for (let i=0; i<count; i++) {
          samples[i*2] = data[i];
          samples[i*2+1] = data[right+i];
        }
      }
      pcm.push(samples);
      sampleCount = available==null ? Math.round(position*48) : sampleCount+count;
    }
    if (!pcm.length || !flush && sampleCount-audioStart < 48000) return;
    const samples = new Float32Array(Bun.concatArrayBuffers(pcm));
    const encoded = encodeOpus(samples,2,audioRate);
    pcm = [];
    const at = audioStart/48;
    audioStart = sampleCount;
    for (const packet of encoded.packets) write(packet.data);
    serial = serial.then(() => muxer.audioFrames(encoded,at,samples.length/2));
  }
  function gatherVideo(position) {
    if (!video || pending || position-lastVideo < 32) return;
    const image = input.image();
    const width = image?.width() ?? video.width, height = image?.height() ?? video.height;
    if (!width || !height) return;
    video.width ??= width;
    video.height ??= height;
    lastVideo = position;
    const quality = Math.min(95,Math.max(20,50+15*Math.log2((videoRate||2500000)/(width*height*3))));
    const frame = encodeVP8(videoPixels(image,width,height),width,height,quality);
    // Hand rejected encodes to the serialized step, even if an earlier
    // operation is still finishing. No further frames accumulate behind it.
    pending = frame.then(() => { pending = null; }, () => { pending = null; });
    serial = serial.then(async () => {
      const bytes = await frame;
      write(bytes);
      muxer.videoFrame(bytes,position);
    }).catch(fail);
  }
  function data(position) {
    const timecode = firstTime;
    firstTime = position;
    serial = serial.then(() => muxer.take());
    const result = serial;
    serial = result.then(() => { size = 0; },fail);
    deliver(result,timecode);
  }
  function tick() {
    if (closed) return;
    if (changed) return finish('InvalidModificationError');
    if (!input.live()) return finish();
    try {
      if (!paused) {
        const position = time();
        const due = position-firstTime >= slice;
        gatherAudio(position,due);
        gatherVideo(position);
        ready = true;
        if (due) data(position);
      }
      started.resolve();
      timer = schedule(tick,32);
    } catch { fail(); }
  }
  timer = schedule(tick,20);
  return {
    started:started.promise,
    pause() {
      elapsed = time();
      if (input.read?.available) {
        try {gatherAudio(elapsed,false);} catch {fail();}
      }
      paused = true;
    },
    resume() {
      input.read?.discard?.();
      startTime = now();
      paused = false;
    },
    request() {
      try {
        const position = ready ? time() : 0;
        if (ready) gatherAudio(position,true);
        data(position);
      } catch { fail(); }
    },
    close(discard = false) {
      started.resolve();
      closed = true;
      cancel(timer);
      unlisten();
      if (discard) return;
      const position = time();
      if (ready) {
        try { gatherAudio(position,true); }
        catch { return deliver(Promise.reject(Error('Audio encoding failed')),firstTime); }
      }
      data(position);
    },
  };
}

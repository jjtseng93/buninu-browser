// Opt-in software sources for automation. No host media device is opened.
// The same source can be consumed by video, ImageCapture, Web Audio and
// MediaRecorder through the regular MediaStreamTrack slots.
import {canvasKit} from './canvas-2d.js';

const schedule = globalThis.setTimeout, cancel = globalThis.clearTimeout;
const clock = performance.now.bind(performance);
const colors = [0xffffffff,0xff00ffff,0xffffff00,0xff00ff00,0xffff00ff,0xff0000ff,0xffff0000];

export function virtualCamera(settings,enabled,publish) {
  let timer, pixels, stopped=false, blocked=false;
  const source={holder:{image:null},stop,update};
  function stop() {
    stopped=true;
    cancel(timer);
    pixels=null;
    source.holder.image?.delete();
    source.holder.image=null;
  }
  function update() {
    if (stopped) return;
    cancel(timer);
    const {width,height,frameRate}=settings;
    if (!pixels || source.width!==width || source.height!==height || blocked===enabled()) {
      pixels=new Uint32Array(width*height);
      Object.assign(source,{width,height,rate:frameRate});
      blocked=!enabled();
      if (blocked) pixels.fill(0xff000000);
      else {
        for (let x=0;x<width;x++) pixels[x]=colors[Math.floor(colors.length*x/width)];
        for (let y=1;y<height;y++) pixels.copyWithin(y*width,0,width);
      }
    }
    if (!blocked) {
      const row=Math.max(0,height-Math.ceil(height/12));
      pixels.fill(0xff202020,row*width);
      const at=Math.floor((clock()%2000)/2000*width),end=Math.min(width,at+Math.ceil(width/10));
      for (let y=row;y<height;y++) pixels.fill(0xffffffff,y*width+at,y*width+end);
    }
    const kit=canvasKit();
    const frame=kit.MakeImage({width,height,alphaType:kit.AlphaType.Opaque,
      colorType:kit.ColorType.RGBA_8888,colorSpace:kit.ColorSpace.SRGB},new Uint8Array(pixels.buffer),width*4);
    if (!frame) throw Error('Unable to create video frame');
    source.holder.image?.delete();
    source.holder.image=frame;
    publish?.(source);
    if (!stopped) timer=schedule(update,1000/frameRate);
  }
  update();
  return source;
}

// A calibration tone plus separately controllable local and remote monitor
// signals lets tests exercise the processing controls without recording a mic.
export function virtualMicrophone(settings) {
  let position=0;
  return (rate,frames)=>{
    const {channelCount,echoCancellation,noiseSuppression,autoGainControl,voiceIsolation}=settings;
    const samples=new Float32Array(frames*channelCount);
    for (let i=0;i<frames;i++) {
      const phase=(position++/rate)*2*Math.PI;
      let value=Math.sin(phase*440)*(autoGainControl ? .5 : .25);
      if (!voiceIsolation) {
        if (!noiseSuppression) value+=.005*Math.sin(phase*4937);
        if (echoCancellation===false) value+=.04*Math.sin(phase*330);
        if (echoCancellation===false || echoCancellation==='remote-only') value+=.02*Math.sin(phase*550);
      }
      const sample=Math.round(value*32767)/32768;
      for (let c=0;c<channelCount;c++) samples[c*frames+i]=sample;
    }
    return samples;
  };
}

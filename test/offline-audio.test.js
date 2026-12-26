import {expect,test} from 'bun:test';
import {createWebAudioScope} from '../lib/audio/web-audio.js';

test('offline rendering reserves chunks and pauses before the next quantum without opening audio',async()=>{
  let opened=0;
  const scope=createWebAudioScope({audio:{open(){opened++;}}});
  const context=new scope.api.OfflineAudioContext({sampleRate:8000,length:39,renderSizeHint:16});
  const source=context.createConstantSource();
  source.connect(context.destination);
  source.start(2/8000);
  const pause=context.suspend(10/8000);
  const first=context.startRendering(2);
  const second=context.startRendering();
  expect(context.state).toBe('running');
  await expect(context.startRendering()).rejects.toMatchObject({name:'InvalidStateError'});
  const block=await first;
  await pause;
  expect(context.state).toBe('suspended');
  expect(context.currentTime).toBe(16/8000);
  expect([...block.getChannelData(0)]).toEqual([0,0,...Array(14).fill(1)]);
  source.offset.value=-2;
  source.stop(21/8000);
  const complete=new Promise(resolve=>context.oncomplete=e=>{if(e.renderedBuffer.length===23)resolve(e)});
  await context.resume();
  const end=await second;
  expect(context.state).toBe('closed');
  expect(context.currentTime).toBe(48/8000);
  expect([...end.getChannelData(0)]).toEqual([...Array(5).fill(-2),...Array(18).fill(0)]);
  const e=await complete;
  expect(e).toBeInstanceOf(scope.api.OfflineAudioCompletionEvent);
  expect(e.renderedBuffer).toBe(end);
  expect(opened).toBe(0);
  scope.dispose();
});

test('offline close rejects pending chunks and suspension requests with distinct reasons',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext({sampleRate:48000});
  const pause=c.suspend(0),next=c.suspend(1);
  const pending=Promise.allSettled([c.startRendering(),c.startRendering(200),next]);
  await pause;
  await c.close();
  expect((await pending).map(result=>result.reason.name)).toEqual(['AbortError','AbortError','InvalidStateError']);
  await expect(c.resume()).rejects.toMatchObject({name:'InvalidStateError'});
});

test('non-power-of-two quanta preserve convolution history across offline chunks',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext({sampleRate:8000,length:26,renderSizeHint:13});
  const impulse=c.createBuffer(1,3,c.sampleRate);
  impulse.copyToChannel(new Float32Array([1,0,0.5]),0);
  const conv=new api.ConvolverNode(c,{disableNormalization:true,buffer:impulse});
  const source=c.createConstantSource();
  source.connect(conv).connect(c.destination);
  source.start(12/8000);
  source.stop(13/8000);
  const a=await c.startRendering(13),b=await c.startRendering();
  expect(a.getChannelData(0)[12]).toBeCloseTo(1);
  expect(b.getChannelData(0)[1]).toBeCloseTo(0.5);
});

test('offline chunk reservation tolerates reentrant then getters during promise resolution',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext(1,384,48000),jobs=[],states=[];
  Object.defineProperty(api.AudioBuffer.prototype,'then',{get(){
    states.push(c.state);
    if(states.length===1)jobs.push(c.startRendering(128),c.startRendering(128));
  }});
  await c.startRendering(128);
  await Promise.all(jobs);
  expect(states).toEqual(['running','running','running']);
  expect(c.state).toBe('closed');
});

test('splitter outputs and merger inputs remain independent through fan-out and port disconnection',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext(3,128,48000);
  const src=c.createBufferSource(),b=c.createBuffer(2,128,48000);
  src.buffer=b;
  b.getChannelData(0).fill(1);
  b.getChannelData(1).fill(4);
  const split=c.createChannelSplitter(2),join=c.createChannelMerger(3);
  src.connect(split);
  split.connect(join,0,0);
  split.connect(join,1,1);
  split.connect(join,0,1);
  split.connect(join,1,2);
  split.connect(join,1,2);
  split.disconnect(join,1,1);
  split.connect(c.createGain(),0).connect(join,0,1);
  join.connect(c.destination);
  src.start();
  const result=await c.startRendering();
  expect([0,1,2].map(i=>result.getChannelData(i)[127])).toEqual([1,2,4]);
  expect(()=>split.disconnect(join,1,1)).toThrow('connection does not exist');
});

test('a source ending in this quantum feeds the final samples to all downstream branches',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext(1,128,48000),source=c.createConstantSource();
  for(let i=0;i<3;i++)source.connect(c.createGain()).connect(c.destination);
  source.start();
  source.stop(128/48000);
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual(Array(128).fill(3));
});

test('automation curves snapshot their data, reject overlap and hold the interpolated value',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext(1,8,8192);
  const source=c.createConstantSource(),curve=[1,3,5];
  source.offset.setValueCurveAtTime(curve,0,8/8192);
  curve.fill(0);
  expect(()=>source.offset.setValueAtTime(1,1/8192)).toThrow('overlaps');
  source.offset.cancelAndHoldAtTime(3/8192);
  source.connect(c.destination);
  source.start();
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual([1,1.5,2,2.5,2.5,2.5,2.5,2.5]);
});

test('subsample ramp boundaries and k-rate inputs remain distinct on the sample clock',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext(1,4,8000);
  const signal=c.createConstantSource(),level=c.createConstantSource();
  signal.offset.setValueAtTime(10,0).linearRampToValueAtTime(20,Number.MIN_VALUE);
  level.offset.automationRate='k-rate';
  level.offset.value=0;
  signal.connect(level.offset);
  level.connect(c.destination);
  signal.start();
  level.start();
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual([10,10,10,10]);
});

test('fractional delays interpolate across render boundaries and preserve silent tails',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext({sampleRate:8192,length:8,renderSizeHint:4});
  const source=c.createConstantSource(),delay=c.createDelay();
  delay.delayTime.value=1.5/8192;
  source.connect(delay).connect(c.destination);
  source.start(3/8192);
  source.stop(4/8192);
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual([0,0,0,0,0.5,0.5,0,0]);
});

test('a feedback delay reads a complete prior quantum before writing the next block',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext({sampleRate:8192,length:12,renderSizeHint:4});
  const source=c.createConstantSource(),sum=c.createGain(),delay=c.createDelay(),level=c.createGain();
  level.gain.value=0.5;
  source.connect(sum).connect(c.destination);
  sum.connect(delay).connect(level).connect(sum);
  source.start();
  source.stop(1/8192);
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual([1,0,0,0,0.5,0,0,0,0.25,0,0,0]);
});

test('normalized IIR filters retain low-level tails across blocks and report their frequency response',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext(1,512,8192);
  const f=c.createIIRFilter([2],[2,-1.8]),impulse=c.createConstantSource();
  impulse.connect(f).connect(c.destination);
  impulse.start();
  impulse.stop(1/8192);
  const gain=new Float32Array(2),angle=new Float32Array(2);
  f.getFrequencyResponse(new Float32Array([0,5000]),gain,angle);
  expect(gain[0]).toBeCloseTo(10);
  expect(Number.isNaN(angle[1])).toBeTrue();
  expect((await c.startRendering()).getChannelData(0)[384]).toBe(Math.fround(0.9**384));
});

test('waveshapers copy their curve and interpolate with saturated endpoints',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext(1,5,8000);
  const curve=new Float32Array([0,1,0]),f=c.createWaveShaper();
  f.curve=curve;
  curve.fill(0);
  f.curve.fill(0);
  const src=c.createBufferSource();
  src.buffer=c.createBuffer(1,5,8000);
  src.buffer.copyToChannel(new Float32Array([-2,-0.5,0,0.75,2]),0);
  src.connect(f).connect(c.destination);
  src.start();
  expect([...(await c.startRendering()).getChannelData(0)]).toEqual([0,0.5,1,0.25,0]);
});

test('analyser keeps disconnected-output history and shares a single FFT across byte and float reads',async()=>{
  const {api}=createWebAudioScope(),c=new api.OfflineAudioContext({length:256,sampleRate:8192,renderSizeHint:16});
  const analyser=new api.AnalyserNode(c,{fftSize:64,smoothingTimeConstant:0});
  const src=c.createConstantSource();
  src.offset.value=0.5;
  src.connect(analyser);
  src.start();
  await c.startRendering();
  analyser.fftSize=128;
  const data=new Float32Array(128),bins=new Float32Array(64),bytes=new Uint8Array(10);
  analyser.getFloatTimeDomainData(data);
  analyser.getFloatFrequencyData(bins);
  analyser.getByteTimeDomainData(bytes);
  expect([...data]).toEqual(Array(128).fill(0.5));
  expect([...bytes]).toEqual(Array(10).fill(192));
  expect(bins[0]).toBeCloseTo(20*Math.log10(0.42*0.5),5);
  expect(()=>{analyser.fftSize=33}).toThrow();
});

test('script processors double buffer each event and isolate output retained by the callback',async()=>{
  const {api}=createWebAudioScope();
  const c=new api.OfflineAudioContext(1,768,8192),src=c.createConstantSource();
  const sp=c.createScriptProcessor(256,1,1);
  const times=[];
  let previous;
  sp.onaudioprocess=e=>{
    times.push(e.playbackTime);
    previous?.fill(-1);
    const values=e.inputBuffer.getChannelData(0);
    previous=e.outputBuffer.getChannelData(0);
    for(let i=0;i<values.length;i++)previous[i]=values[i]+1;
  };
  src.connect(sp).connect(c.destination);
  src.start();
  const result=(await c.startRendering()).getChannelData(0);
  expect(times).toEqual([512/8192,768/8192,1024/8192]);
  expect(result[511]).toBe(0);
  expect(result[512]).toBe(2);
  expect(result[767]).toBe(2);
});

import {types} from 'node:util';
import {fftPlan} from './fft.js';
import {mixChannels} from './channel-mix.js';

// Changing fftSize can expose older samples. Keep a circular history sized
// for the largest supported FFT, while allocating analysis scratch on demand.
const historySize=32768,mask=historySize-1;
export function recordSamples(n,input,quantum) {
  let mono=input;
  if(input.length!==quantum){
    mono=new Float32Array(quantum);
    mixChannels(mono,input,quantum);
  }
  const count=Math.min(historySize,quantum);
  const end=(n.end+quantum)&mask;
  const start=(end-count)&mask;
  const first=Math.min(count,historySize-start);
  n.history.set(mono.subarray(quantum-count,quantum-count+first),start);
  if(first<count)n.history.set(mono.subarray(quantum-count+first));
  n.end=end;
  n.dirty=true;
}

function spectrum(n) {
  if(!n.dirty)return n.smoothed;
  const size=n.fftSize;
  if(!n.real){
    n.real=new Float64Array(size);
    n.imag=new Float64Array(size);
    n.smoothed=new Float64Array(size/2);
    n.window=Float64Array.from({length:size},(_,i)=>{
      const phase=2*Math.PI*i/size;
      return 0.42-0.5*Math.cos(phase)+0.08*Math.cos(2*phase);
    });
  }
  const {real,imag,smoothed,smoothingTimeConstant:k}=n;
  for(let i=0;i<size;i++)real[i]=n.history[(n.end-size+i)&mask]*n.window[i];
  imag.fill(0);
  fftPlan(size)(real,imag,false);
  for(let i=0;i<size/2;i++){
    const amplitude=Math.hypot(real[i],imag[i])/size;
    const value=k*smoothed[i]+(1-k)*amplitude;
    smoothed[i]=Number.isFinite(value)?value:0;
  }
  n.dirty=false;
  return smoothed;
}

export function analyserInterface({AudioNode,internal,nodeOf,contextOf,channelOptions,finite,realm,DOMException}) {
  function invalid(){throw new DOMException('Invalid analyser range or FFT size','IndexSizeError')}
  function read(self,destination,frequency,bytes){
    const n=nodeOf(self);
    if(!(bytes?types.isUint8Array(destination):types.isFloat32Array(destination)))
      throw new realm.TypeError('Invalid analyser output array');
    const data=frequency?spectrum(n):n.history;
    const count=Math.min(destination.length,frequency?n.fftSize/2:n.fftSize);
    for(let i=0;i<count;i++){
      let x=frequency?20*Math.log10(data[i]):data[(n.end-n.fftSize+i)&mask];
      if(bytes){
        x=frequency?255*(x-n.minDecibels)/(n.maxDecibels-n.minDecibels):128*(x+1);
        x=Math.max(0,Math.min(255,Math.floor(x)));
      }
      destination[i]=x;
    }
  }
  return class AnalyserNode extends AudioNode {
    constructor(context,options={}) {
      super(context,'analyser',internal);
      const n=nodeOf(this);
      channelOptions(this,options);
      n.minDecibels=finite(options?.minDecibels??-100);
      n.maxDecibels=finite(options?.maxDecibels??-30);
      if(n.minDecibels>=n.maxDecibels)invalid();
      this.fftSize=options?.fftSize??2048;
      this.smoothingTimeConstant=options?.smoothingTimeConstant??0.8;
      n.end=0;
      n.history=new Float32Array(historySize);
      // A connected input must be observed even without an output path.
      (contextOf(context).analysers??=new Set()).add(new WeakRef(this));
    }
    get fftSize(){return nodeOf(this).fftSize}
    set fftSize(value){
      const n=nodeOf(this),size=Number(value)>>>0;
      if(size<32||size>historySize||(size&(size-1)))invalid();
      if(size!==n.fftSize)Object.assign(n,{fftSize:size,real:null,imag:null,smoothed:null,window:null,dirty:true});
    }
    get frequencyBinCount(){return nodeOf(this).fftSize/2}
    get minDecibels(){return nodeOf(this).minDecibels}
    set minDecibels(value){const n=nodeOf(this),v=finite(value);if(v>=n.maxDecibels)invalid();n.minDecibels=v;}
    get maxDecibels(){return nodeOf(this).maxDecibels}
    set maxDecibels(value){const n=nodeOf(this),v=finite(value);if(v<=n.minDecibels)invalid();n.maxDecibels=v;}
    get smoothingTimeConstant(){return nodeOf(this).smoothingTimeConstant}
    set smoothingTimeConstant(value){const v=finite(value);if(v<0||v>1)invalid();nodeOf(this).smoothingTimeConstant=v;}
    getFloatTimeDomainData(destination){read(this,destination,false,false)}
    getByteTimeDomainData(destination){read(this,destination,false,true)}
    getFloatFrequencyData(destination){read(this,destination,true,false)}
    getByteFrequencyData(destination){read(this,destination,true,true)}
  };
}

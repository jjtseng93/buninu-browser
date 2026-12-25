import {engineGlobal} from '../renderer/engine-globals.js';

// Offline rendering owns its timeline and never opens an audio device. A
// rendering request reserves frames immediately, even when another request is
// suspended. Keep each turn bounded so long buffers do not block page input.
export function offlineInterfaces({BaseAudioContext, AudioBuffer, Event, DOMException, CompletionEvent, internal,
  contextOf, initializeContext, closeContext, renderQuantum, bufferOf, schedule, notify, active, realm}) {
  const invalid=message=>new DOMException(message,'InvalidStateError');
  const result=new WeakMap();
  class OfflineAudioCompletionEvent extends Event {
    constructor(type,options) {
      super(type,options);
      const buffer=options?.renderedBuffer;
      if(!buffer)throw new realm.TypeError('A rendered AudioBuffer is required');
      bufferOf(buffer);
      result.set(this,buffer);
    }
    get renderedBuffer(){
      if(!result.has(this))throw new realm.TypeError('Illegal invocation');
      return result.get(this);
    }
  }

  function close(context,state,reason) {
    closeContext(context,state);
    for(const job of state.chunks)job.reject(reason);
    state.chunks.length=0;
    for(const pause of state.pauses.values())pause.reject(invalid('Rendering ended before the suspension'));
    state.pauses.clear();
  }
  function queue(context,state) {
    if(state.pendingTask||state.state!=='running'||!state.chunks.length)return;
    state.pendingTask=true;
    schedule(()=>{
      state.pendingTask=false;
      if(!active()||state.state!=='running'||!state.chunks.length)return;
      try {render(context,state)}
      catch(error){close(context,state,error)}
    });
  }
  function render(context,state) {
    const job=state.chunks[0],channels=bufferOf(job.buffer).data,step=state.quantum;
    const timer=engineGlobal('performance'),start=timer.now();
    do {
      const pause=state.pauses.get(state.frame);
      if(pause){
        state.pauses.delete(state.frame);
        state.state='suspended';
        pause.resolve();
        notify(context,'statechange');
        return;
      }
      const samples=renderQuantum(context);
      const length=Math.min(step,job.length-job.at);
      for(let c=0;c<channels.length;c++){
        const data=channels[c];
        if(channels.length===1&&samples.length===step*2) {
          for(let i=0;i<length;i++)data[job.at+i]=(samples[i]+samples[i+step])*0.5;
        }else{
          const begin=samples.length===step&&channels.length===2?0:c*step;
          if(begin<samples.length)data.set(samples.subarray(begin,begin+length),job.at);
        }
      }
      job.at+=length;
    } while(job.at<job.length && timer.now()-start<6);
    if(job.at===job.length){
      // Remove the job before resolving. A user-defined then getter can
      // synchronously queue another chunk or close the context.
      state.chunks.shift();
      job.resolve(job.buffer);
      if(state.length!==null && state.frame>=state.length && state.state!=='closed')
        close(context,state,invalid('Rendering completed'));
      schedule(()=>{
        if(active())context.dispatchEvent(new (CompletionEvent??OfflineAudioCompletionEvent)('complete',{renderedBuffer:job.buffer}));
      });
    }
    queue(context,state);
  }
  function checked(context){
    const state=contextOf(context);
    if(!state.chunks)throw new realm.TypeError('Expected an OfflineAudioContext');
    return state;
  }
  class OfflineAudioContext extends BaseAudioContext {
    constructor(options,length=undefined,sampleRate=undefined) {
      super(internal);
      if(!active())throw invalid('The document is no longer active');
      const positional=arguments.length>=3;
      if(!positional&&(arguments.length!==1||!options||typeof options!=='object'))
        throw new realm.TypeError('Expected context options or channels, length and sample rate');
      const channels=Number(positional?options:options.numberOfChannels??1)>>>0;
      if(!positional) {length=options.length;sampleRate=options.sampleRate;}
      length=!positional&&length==null?null:Number(length)>>>0;
      if(!channels||channels>32||length===0)throw new DOMException('Unsupported context size','NotSupportedError');
      const state=initializeContext(this,sampleRate,positional?undefined:options.renderSizeHint,channels);
      Object.assign(state,{length,channels,committed:0,chunks:[],pauses:new Map(),started:false});
    }
    get length(){return checked(this).length}
    startRendering(chunkSize=null){
      return new realm.Promise((resolve,reject)=>{
        const state=checked(this);
        if(!active()||state.state==='closed')throw invalid('Context is closed');
        const left=state.length===null?Infinity:state.length-state.committed;
        if(left<=0)throw invalid('All frames are already committed');
        const size=chunkSize==null?(state.length===null?state.quantum:left):Number(chunkSize)>>>0;
        const length=Math.min(left,Math.ceil(size/state.quantum)*state.quantum);
        const buffer=new AudioBuffer({numberOfChannels:state.channels,length,sampleRate:state.rate});
        state.committed+=length;
        state.chunks.push({buffer,length,at:0,resolve,reject});
        if(!state.started){
          state.started=true;
          state.state='running';
          notify(this,'statechange');
        }
        queue(this,state);
      });
    }
    suspend(time){
      return new realm.Promise((resolve,reject)=>{
        const state=checked(this);
        time=Number(time);
        if(!Number.isFinite(time))throw new realm.TypeError('Expected a finite time');
        const frame=Math.ceil(time*state.rate/state.quantum)*state.quantum;
        if(!active()||state.state==='closed'||time<0||frame<state.frame||
          state.length!==null&&frame>=state.length||state.pauses.has(frame))
          throw invalid('Invalid or duplicate suspension point');
        state.pauses.set(frame,{resolve,reject});
      });
    }
    resume(){
      return new realm.Promise(resolve=>{
        const state=checked(this);
        if(!active()||!state.started||state.state==='closed')throw invalid('Context is not rendering');
        if(state.state==='suspended'){
          state.state='running';
          notify(this,'statechange');
          queue(this,state);
        }
        resolve();
      });
    }
    close(){
      return new realm.Promise(resolve=>{
        const state=checked(this);
        if(!active()||state.state==='closed')throw invalid('Context is closed');
        close(this,state,new DOMException('Offline rendering was aborted','AbortError'));
        resolve();
      });
    }
  }
  return {OfflineAudioContext,OfflineAudioCompletionEvent};
}

import {createConvolution} from './convolver.js';
import {types} from 'node:util';
import {offlineInterfaces} from './offline-context.js';
import {compressQuantum, stereoPanQuantum} from './dynamics.js';
import {panQuantum} from './spatial-panner.js';
import {biquadCoefficients, filterBiquadQuantum} from './biquad.js';
import {mixChannels} from './channel-mix.js';
import {analyserInterface,recordSamples} from './analyser.js';
import {filterInterfaces,filterIIR,shapeWave} from './filters.js';
import {readDelay,writeDelay} from './delay.js';
import {floatToS16, applyGain} from './pcm.js';
import { engineGlobal } from "../renderer/engine-globals.js";

// A software Web Audio graph. Each running context shares one existing PCM
// output stream, regardless of how many oscillators or gain nodes it owns.
const QUANTUM = 128;
// Immutable by convention: nodes must allocate before modifying silence.
const SILENCE = new Float32Array(QUANTUM);
const TAU = 2 * Math.PI;

// Backward graph edges do not own inactive, unreferenced input nodes. Running
// sources own their forward paths, and the context owns filters with live
// tails until those tails decay. Author-held nodes retain their connections.
class InputConnections {
  refs = new Set();
  byNode = new WeakMap();
  add(node) {
    if(!this.byNode.has(node)){const ref=new WeakRef(node);this.byNode.set(node,ref);this.refs.add(ref);}
  }
  delete(node) {
    const ref=this.byNode.get(node);this.byNode.delete(node);
    return ref?this.refs.delete(ref):false;
  }
  *[Symbol.iterator]() {
    for(const ref of this.refs){const node=ref.deref();if(node)yield node;else this.refs.delete(ref);}
  }
}
const buffers = new WeakMap();
const outputClocks = new WeakMap();
export const isAudioBuffer = value => buffers.has(value);

export function createWebAudioScope({audio = null, worklets = null, EventTarget = globalThis.EventTarget,
  Event = globalThis.Event, DOMException = globalThis.DOMException, CompletionEvent, ProcessingEvent, now=()=>engineGlobal('performance').now(),
  streamReader = null, trackReader = null, streamDestination = null, decodeAudio = null, schedule = fn => engineGlobal("setImmediate")(fn), reportError = () => {}, realtime = true} = {}) {
  const contexts = new WeakMap(), nodes = new WeakMap(), params = new WeakMap();
  const realm={TypeError,RangeError,Promise,Float32Array,objectPrototype:Object.prototype};
  const finite=value=>{
    const number=Number(value);
    if(!Number.isFinite(number))throw new realm.TypeError('A finite number is required');
    return number;
  };
  const timeValue=value=>{
    const time=finite(value);
    if(time<0)throw new realm.RangeError('Time must not be negative');
    return time;
  };
  const live = new Set(), internal = {};
  let disposed = false;
  const get = (map, object) => {
    const state = map.get(object);
    if (!state) throw new TypeError('Illegal invocation');
    return state;
  };
  const contextOf = object => get(contexts, object);
  const nodeOf = object => get(nodes, object);
  const paramOf = object => get(params, object);
  const invalid = message => new DOMException(message, 'InvalidStateError');
  function silentFrame(state) {
    const elapsed = engineGlobal("performance").now() - state.silentSince;
    return state.silentBase + Math.floor(elapsed * state.rate / (1000 * state.quantum)) * state.quantum;
  }
  function clock(context) {
    const state = contextOf(context);
    if (state.silentSince !== undefined && !state.sources.size && !state.tails.size)
      state.frame = Math.max(state.frame, silentFrame(state));
    return state.frame / state.rate;
  }
  const notify = (target, type) => schedule(() => {
    if (!disposed) target.dispatchEvent(new Event(type));
  });

  // Sample a parameter in order. Edits and backward queries restart the
  // cursor. Curves own a half-open interval and ramps begin at its end.
  function parameterValue(state,time) {
    let cursor=state.cursor;
    if(!cursor||time<cursor.time)cursor={index:0,value:state.initial,anchor:0,active:null};
    let {index,value,anchor,active}=cursor;
    const at=t=>{
      if(!active)return value;
      if(active.kind==='target')return active.value+(value-active.value)*Math.exp(-(t-anchor)/active.constant);
      const {curve,duration}=active;
      const pos=Math.max(0,(t-anchor)/duration)*(curve.length-1);
      const i=Math.floor(pos);
      if(i>=curve.length-1)return curve[curve.length-1];
      return curve[i]+(curve[i+1]-curve[i])*(pos-i);
    };
    // Compare actual seconds. Even adjacent doubles can straddle a sample.
    const until=time;
    for(;index<state.events.length;index++){
      const event=state.events[index];
      if(event.time>until)break;
      value=at(event.time);anchor=event.time;
      active=event.kind==='curve'||event.kind==='target'&&event.constant>0?event:null;
      if(!active)value=event.value;
    }
    if(active?.kind==='curve'&&until>=active.end){
      anchor=active.end;
      value=active.final;
      active=null;
    }
    Object.assign(cursor,{index,value,anchor,active,time});
    state.cursor=cursor;
    const next=state.events[index];
    if(!active&&next&&next.time>anchor){
      const fraction=Math.max(0,(time-anchor)/(next.time-anchor));
      if(next.kind==='linear')return value+(next.value-value)*fraction;
      if(next.kind==='exponential'&&value*next.value>0)return value*(next.value/value)**fraction;
    }
    return at(time);
  }
  const bufferOf = object => get(buffers, object);
  class AudioBuffer {
    constructor({numberOfChannels=1,length,sampleRate}) {
      const channels=Number(numberOfChannels),rate=finite(sampleRate);length=Math.trunc(Number(length));
      if(!Number.isInteger(channels)||channels<1||channels>32||!Number.isInteger(length)||length<1||channels*length>16777216||rate<3000||rate>768000)
        throw new DOMException('Unsupported audio buffer size or sample rate','NotSupportedError');
      buffers.set(this,{rate,length,data:Array.from({length:channels},()=>new Float32Array(length))});
    }
    get sampleRate(){return bufferOf(this).rate;}
    get length(){return bufferOf(this).length;}
    get duration(){const b=bufferOf(this);return b.length/b.rate;}
    get numberOfChannels(){return bufferOf(this).data.length;}
    getChannelData(channel){const b=bufferOf(this);channel=Number(channel)>>>0;if(channel>=b.data.length)throw new DOMException('Invalid audio channel','IndexSizeError');return b.data[channel];}
    copyFromChannel(destination,channel,start=0){const data=this.getChannelData(channel);start=Number(start)>>>0;if(!types.isFloat32Array(destination))throw new realm.TypeError('Float32Array required');destination.set(data.subarray(start,start+destination.length));}
    copyToChannel(source,channel,start=0){const data=this.getChannelData(channel);start=Number(start)>>>0;if(!types.isFloat32Array(source))throw new realm.TypeError('Float32Array required');if(start<data.length)data.set(source.subarray(0,data.length-start),start);}
  }
  async function decodeBuffer(input, rate) {
    if(!decodeAudio)throw new DOMException('Audio decoding unavailable','EncodingError');
    let decoder;
    try{
      decoder=await decodeAudio(input);
      const channels=decoder.channels,sourceRate=decoder.sampleRate,chunks=[];let count=0;
      if(!Number.isInteger(channels)||channels<1||channels>32||!(sourceRate>0))throw Error('Invalid audio stream');
      for(let chunk;(chunk=decoder.nextSamples())!==null;){
        if(!chunk.length)break;
        count+=chunk.length;
        if(count>16777216||count/channels/sourceRate*rate*channels>16777216)throw Error('Decoded audio exceeds buffer limit');
        chunks.push(chunk.slice());
      }
      if(!count||count%channels)throw Error('No complete audio samples');
      const samples=new Float32Array(count);let at=0;for(const chunk of chunks){samples.set(chunk,at);at+=chunk.length;}
      const frames=count/channels,length=Math.max(1,Math.round(frames*rate/sourceRate));
      const buffer=new AudioBuffer({numberOfChannels:channels,length,sampleRate:rate}),data=bufferOf(buffer).data;
      for(let i=0;i<length;i++){
        const pos=Math.min(frames-1,i*sourceRate/rate),a=Math.floor(pos),b=Math.min(frames-1,a+1),f=pos-a;
        for(let c=0;c<channels;c++)data[c][i]=samples[a*channels+c]*(1-f)+samples[b*channels+c]*f;
      }
      return buffer;
    }catch(error){throw new DOMException('Cannot decode audio: '+error.message,'EncodingError');}
    finally{decoder?.close();}
  }

  class AudioParam {
    constructor(context = undefined, value, min, max, token) {
      if (token !== internal) throw new TypeError('Illegal constructor');
      params.set(this, {context, initial:value, defaultValue:value, min, max, events:[], inputs:new InputConnections(), automationRate:'a-rate'});
    }
    get value() {const state=paramOf(this);return Math.fround(Math.max(state.min,Math.min(state.max,parameterValue(state,clock(state.context)))));}
    set value(value) {this.setValueAtTime(value, clock(paramOf(this).context));}
    get defaultValue() {return paramOf(this).defaultValue;}
    get minValue() {return paramOf(this).min;}
    get maxValue() {return paramOf(this).max;}
    get automationRate() {return paramOf(this).automationRate;}
    set automationRate(value) {
      if (!['a-rate','k-rate'].includes(value)) throw new TypeError('Invalid automation rate');
      const p=paramOf(this);
      if(p.fixedRate&&value!==p.automationRate)throw invalid('The automation rate is fixed');
      p.automationRate=value;
    }
    setValueAtTime(value, time) {return addEvent(this, 'set', value, time);}
    linearRampToValueAtTime(value, time) {return addEvent(this, 'linear', value, time);}
    exponentialRampToValueAtTime(value, time) {
      if (finite(Math.fround(value)) === 0) throw new realm.RangeError('An exponential ramp cannot target zero');
      return addEvent(this, 'exponential', value, time);
    }
    setTargetAtTime(value, time, constant) {
      constant=finite(constant);
      if (constant < 0) throw new realm.RangeError('Time constant must not be negative');
      return addEvent(this, 'target', value, time, constant);
    }
    setValueCurveAtTime(values,time,duration) {
      const state=paramOf(this);
      if(typeof values?.[Symbol.iterator]!=='function')throw new realm.TypeError('Expected a sequence');
      const curve=Float32Array.from(values,v=>finite(Math.fround(v)));
      time=Math.max(clock(state.context),timeValue(time));
      duration=finite(duration);
      if(duration<=0)throw new realm.RangeError('Duration must be positive');
      if(curve.length<2)throw invalid('A curve requires at least two values');
      insertEvent(state,{kind:'curve',time,end:time+duration,duration,curve,final:curve.at(-1)});
      return this;
    }
    cancelScheduledValues(time) {
      const state=paramOf(this);
      time=Math.max(timeValue(time),clock(state.context));
      state.events=state.events.filter(event=>event.time<time&&!(event.kind==='curve'&&event.end>time));
      state.cursor=null;
      return this;
    }
    cancelAndHoldAtTime(time) {
      const state=paramOf(this);
      time=Math.max(timeValue(time),clock(state.context));
      const next=state.events.find(event=>event.time>=time);
      if(next?.time===time&&!['linear','exponential'].includes(next.kind)){
        // The event starting exactly at the cut has not contributed yet.
        this.cancelScheduledValues(time);
        return this.setValueAtTime(parameterValue(state,time),time);
      }
      const value=parameterValue(state,time);
      const curve=state.events.find(e=>e.kind==='curve'&&e.time<time&&e.end>time);
      if(curve){curve.end=time;curve.final=value;}
      this.cancelScheduledValues(time);
      if(!curve&&next&&['linear','exponential'].includes(next.kind))addEvent(this,next.kind,value,time);
      return this.setValueAtTime(value,time);
    }
  }

  function insertEvent(state,event) {
    for(const prior of state.events){
      if(prior.kind==='curve'&&prior.time<=event.time&&event.time<prior.end||
          event.kind==='curve'&&event.time<prior.time&&prior.time<event.end)
        throw new DOMException('An automation event overlaps a value curve','NotSupportedError');
    }
    const index=state.events.findIndex(e=>e.time>event.time);
    if(index<0)state.events.push(event);
    else state.events.splice(index,0,event);
    state.cursor=null;
  }
  function addEvent(param,kind,value,time,constant) {
    const state=paramOf(param);
    value=finite(Math.fround(value));
    const now=clock(state.context);
    time=Math.max(timeValue(time),now);
    if((kind==='linear'||kind==='exponential')&&(!state.events.length||state.events.at(-1).kind==='target'&&state.events.at(-1).time<=now))
      insertEvent(state,{kind:'set',value:parameterValue(state,now),time:now});
    insertEvent(state,{kind,value,time,constant});
    return param;
  }

  function disconnectOutputs(node) {
    const state=nodeOf(node);
    if(state.kind==='script'||state.kind==='mediaStream')contextOf(state.context).sources.delete(node);
    if(state.outputs.size)contextOf(state.context).connections++;
    for(const edge of state.outputs)(nodes.get(edge.to)??params.get(edge.to)).inputs.delete(edge);
    state.outputs.clear();
  }

  class AudioNode extends EventTarget {
    constructor(context = undefined, kind, token) {
      super();
      if (token !== internal) throw new TypeError('Illegal constructor');
      contextOf(context);
      nodes.set(this,{context,kind,inputs:new InputConnections(),outputs:new Set(),channelCount:2,channelCountMode:'max',channelInterpretation:'speakers',handlers:new Map()});
    }
    get context() {return nodeOf(this).context;}
    get numberOfInputs() {const n=nodeOf(this);return n.inputCount??(['oscillator','constant','buffer','mediaStream'].includes(n.kind)?0:1);}
    get numberOfOutputs() {const n=nodeOf(this);return n.outputCount??(n.kind==='destination'?0:1);}
    get channelCount() {return nodeOf(this).channelCount;}
    set channelCount(value) {
      value=Number(value)>>>0;
      const n=nodeOf(this),offline=contextOf(n.context).channels!==undefined;
      if((n.kind==='merger'||n.kind==='splitter'||n.kind==='destination'&&offline)&&value!==n.channelCount)
        throw invalid('This node has a fixed channel count');
      if(!value||value>32||n.kind==='destination'&&!offline&&value>2)
        throw new DOMException('Invalid channel count',n.kind==='destination'?'IndexSizeError':'NotSupportedError');
      if(stereoOnly(n)&&value>2)throw new DOMException('This node accepts at most two channels','NotSupportedError');
      n.channelCount=value;
    }
    get channelCountMode() {return nodeOf(this).channelCountMode;}
    set channelCountMode(value) {
      const n=nodeOf(this);
      if (!['max','clamped-max','explicit'].includes(value)) return;
      if((n.kind==='merger'||n.kind==='splitter'||n.kind==='destination'&&contextOf(n.context).channels!==undefined)&&value!=='explicit')
        throw invalid('This node has a fixed channel count mode');
      if(stereoOnly(n)&&value==='max')throw new DOMException('Unsupported channel count mode','NotSupportedError');
      n.channelCountMode=value;
    }
    get channelInterpretation() {return nodeOf(this).channelInterpretation;}
    set channelInterpretation(value) {
      const n=nodeOf(this);
      if (!['speakers','discrete'].includes(value)) return;
      if(n.kind==='splitter'&&value!=='discrete')throw invalid('Splitter channels must be discrete');
      n.channelInterpretation=value;
    }
    connect(destination, output=0, input=0) {
      const state=nodeOf(this),target=nodes.get(destination)??params.get(destination);
      if(!target)throw new realm.TypeError('An AudioNode or AudioParam is required');
      output=portIndex(output,this.numberOfOutputs);
      input=nodes.has(destination)?portIndex(input,destination.numberOfInputs):0;
      if(target.context!==state.context)throw new DOMException('Nodes belong to different contexts','InvalidAccessError');
      for(const edge of state.outputs)if(edge.to===destination&&edge.output===output&&edge.input===input)
        return nodes.has(destination)?destination:undefined;
      // Sources keep their forward edges alive. A destination must not keep
      // disconnected or unreferenced subgraphs alive through incoming edges.
      const edge={from:this,to:destination,output,input};
      state.outputs.add(edge);
      contextOf(state.context).connections++;
      target.inputs.add(edge);
      // Stream sources, like script processors, can be the only active input
      // on a context. Keep them pulling while connected, even on silent output.
      if(state.kind==='script'||state.kind==='mediaStream'&&state.read.live?.()){
        const ctx=contextOf(state.context);
        clock(state.context);
        ctx.sources.add(this);
        if(ctx.silentSince!==undefined)scheduleSilent(state.context);
      }
      return nodes.has(destination)?destination:undefined;
    }
    disconnect(destination=undefined, output=undefined, input=undefined) {
      const state=nodeOf(this);
      if(!arguments.length){disconnectOutputs(this);return;}
      if(typeof destination==='number'){
        output=destination;
        destination=undefined;
      }else if(!nodes.has(destination)&&!params.has(destination))throw new realm.TypeError('An AudioNode or AudioParam is required');
      if(output!==undefined)output=portIndex(output,this.numberOfOutputs);
      if(input!==undefined&&nodes.has(destination))input=portIndex(input,destination.numberOfInputs);
      let removed=false;
      for(const edge of state.outputs){
        if(destination!==undefined&&edge.to!==destination||output!==undefined&&edge.output!==output||
           input!==undefined&&edge.input!==input)continue;
        state.outputs.delete(edge);
        (nodes.get(edge.to)??params.get(edge.to)).inputs.delete(edge);
        removed=true;
      }
      if(destination!==undefined&&!removed)throw new DOMException('The connection does not exist','InvalidAccessError');
      if(removed)contextOf(state.context).connections++;
      if((state.kind==='script'||state.kind==='mediaStream')&&!state.outputs.size)contextOf(state.context).sources.delete(this);
    }
  }

  function portIndex(value,count){
    value=Number(value)>>>0;
    if(value>=count)throw new DOMException('Invalid port index','IndexSizeError');
    return value;
  }
  function stereoOnly(n){
    return n.kind==='panner'||n.kind==='stereoPanner'||n.kind==='convolver'||n.kind==='compressor';
  }
  function channelOptions(node,options){
    if(options==null)return;
    if(typeof options!=='object'&&typeof options!=='function')throw new realm.TypeError('Expected node options');
    for(const key of ['channelCount','channelCountMode','channelInterpretation']){
      const value=options[key];
      if(value!==undefined&&(key==='channelCountMode'&&!['max','clamped-max','explicit'].includes(value)
          ||key==='channelInterpretation'&&!['speakers','discrete'].includes(value)))
        throw new realm.TypeError('Invalid '+key);
      if(value!==undefined)node[key]=value;
    }
  }
  class ScriptProcessorNode extends AudioNode {
    constructor(context=undefined,size,inputs,outputs,token){
      if(token!==internal)throw new realm.TypeError('Illegal constructor');
      super(context,'script',internal);
      const state=contextOf(context),quantum=state.quantum;
      size=(Number(size)>>>0)||Math.max(2048,quantum);
      inputs=Number(inputs)>>>0;outputs=Number(outputs)>>>0;
      if(!inputs&&!outputs)throw new DOMException('Expected at least one channel','IndexSizeError');
      if(inputs>32||outputs>32)throw new DOMException('Too many channels','IndexSizeError');
      if(size<256||size>16384||size&(size-1)||size%quantum)
        throw new DOMException('Unsupported script processor buffer size','NotSupportedError');
      Object.assign(nodeOf(this),{size,channelCount:inputs,channelCountMode:'explicit',channels:outputs,
        cursor:0,play:null,queued:null,input:null});
    }
    get bufferSize(){return nodeOf(this).size}
  }
  function processScript(node,n,state,input){
    const {quantum,rate}=state;
    const create=channels=>new AudioBuffer({length:n.size,sampleRate:rate,numberOfChannels:Math.max(1,channels)});
    const signal=n.input??=create(n.channelCount);
    const output=new Float32Array(Math.max(1,n.channels)*quantum);
    for(let c=0;c<n.channelCount;c++)
      bufferOf(signal).data[c].set(input.subarray(c*quantum,(c+1)*quantum),n.cursor);
    if(n.play)for(let c=0;c<n.channels;c++)
      output.set(n.play[c].subarray(n.cursor,n.cursor+quantum),c*quantum);
    n.cursor+=quantum;
    if(n.cursor===n.size){
      n.cursor=0;
      n.input=null;
      n.play=n.queued;
      const out=create(n.channels);
      const init={inputBuffer:signal,outputBuffer:out,playbackTime:(state.frame+quantum+n.size)/rate};
      const event=ProcessingEvent?new ProcessingEvent('audioprocess',init):Object.assign(new Event('audioprocess'),init);
      // Copy the result now. The application may retain or detach the event
      // buffers and must not change a block which was submitted for playback.
      node.dispatchEvent(event);
      n.queued=bufferOf(out).data.map(data=>data.byteLength?data.slice():new Float32Array(n.size));
    }
    return output;
  }
  function portCount(value){
    const count=value===undefined?6:Number(value)>>>0;
    if(!count||count>32)throw new DOMException('Invalid number of ports','IndexSizeError');
    return count;
  }
  class ChannelMergerNode extends AudioNode {
    constructor(context,options={}){
      super(context,'merger',internal);
      Object.assign(nodeOf(this),{inputCount:portCount(options?.numberOfInputs),channelCount:1,channelCountMode:'explicit'});
      channelOptions(this,options);
    }
  }
  class ChannelSplitterNode extends AudioNode {
    constructor(context,options={}){
      super(context,'splitter',internal);
      const outputCount=portCount(options?.numberOfOutputs);
      Object.assign(nodeOf(this),{outputCount,channelCount:outputCount,channelCountMode:'explicit',channelInterpretation:'discrete'});
      channelOptions(this,options);
    }
  }

  class MediaStreamAudioDestinationNode extends AudioNode {
    constructor(context, options = {}) {
      if (!contexts.has(context) || contextOf(context).channels !== undefined)
        throw new realm.TypeError('Expected an AudioContext');
      super(context,'streamDestination',internal);
      if (!streamDestination) throw invalid('Media stream output is unavailable');
      const n = nodeOf(this), state = contextOf(context);
      n.outputCount = 0;
      n.channelCountMode = 'explicit';
      channelOptions(this, options);
      n.sink = streamDestination(state.rate, n.channelCount);
      (state.destinations ??= new Set()).add(new WeakRef(this));
    }
    get stream() {
      const sink = nodeOf(this).sink;
      if (!sink) throw new realm.TypeError('Expected a MediaStreamAudioDestinationNode');
      return sink.stream;
    }
  }
  class MediaStreamAudioSourceNode extends AudioNode {
    constructor(context, options) {
      super(context,'mediaStream',internal);
      const stream = options?.mediaStream;
      if (!streamReader) throw invalid('Media stream input is unavailable');
      const n = nodeOf(this);
      n.read = streamReader(stream);
      n.stream = stream;
    }
    get mediaStream() {return nodeOf(this).stream;}
  }
  class MediaStreamTrackAudioSourceNode extends AudioNode {
    constructor(context, options) {
      if (!contexts.has(context) || contextOf(context).channels !== undefined)
        throw new realm.TypeError('Expected an AudioContext');
      super(context,'mediaStream',internal);
      if (!trackReader) throw invalid('Media stream input is unavailable');
      nodeOf(this).read = trackReader(options?.mediaStreamTrack);
    }
  }
  class AudioDestinationNode extends AudioNode {
    constructor(context = undefined, token) {if(token!==internal)throw new TypeError('Illegal constructor');super(context,'destination',internal);}
    get maxChannelCount() {return contextOf(nodeOf(this).context).channels??2;}
  }
  const AnalyserNode=analyserInterface({AudioNode,internal,nodeOf,contextOf,channelOptions,finite,realm,DOMException});
  const {IIRFilterNode,WaveShaperNode}=filterInterfaces({AudioNode,internal,nodeOf,channelOptions,finite,realm,DOMException});
  class DelayNode extends AudioNode {
    constructor(context,options={}) {
      super(context,'delay',internal);
      const limit=options?.maxDelayTime===undefined?1:finite(options.maxDelayTime);
      if(limit<=0||limit>=180)throw new DOMException('Delay must be greater than zero and less than 180 seconds','NotSupportedError');
      const delayTime=new AudioParam(context,0,0,Math.fround(limit),internal);
      Object.assign(nodeOf(this),{maxFrames:limit*contextOf(context).rate,delayTime,history:new Map(),stored:0});
      channelOptions(this,options);
      if(options?.delayTime!==undefined)delayTime.value=options.delayTime;
    }
    get delayTime(){return nodeOf(this).delayTime}
  }
  function inFeedbackLoop(node){
    const seen=new Set(),stack=[node];
    while(stack.length){
      const current=stack.pop();
      if(seen.has(current))continue;
      seen.add(current);
      for(const edge of nodeOf(current).inputs){
        if(edge.from===node)return true;
        stack.push(edge.from);
      }
    }
    return false;
  }
  class GainNode extends AudioNode {
    constructor(context, options={}) {
      super(context,'gain',internal);
      options ??= {};
      nodeOf(this).gain=new AudioParam(context,1,-3.4028234663852886e38,3.4028234663852886e38,internal);
      channelOptions(this,options);
      if(options.gain!==undefined)this.gain.value=options.gain;
    }
    get gain() {return nodeOf(this).gain;}
  }
  class StereoPannerNode extends AudioNode {
    constructor(context, options={}) {
      super(context,'stereoPanner',internal);
      const n=nodeOf(this);
      n.channelCountMode='clamped-max';
      n.pan=new AudioParam(context,0,-1,1,internal);
      channelOptions(this,options);
      if(options?.pan!==undefined)n.pan.value=options.pan;
    }
    get pan(){return nodeOf(this).pan;}
  }

  const compressorRanges = {threshold:[-24,-100,0], knee:[30,0,40], ratio:[12,1,20], attack:[.003,0,1], release:[.25,0,1]};
  class DynamicsCompressorNode extends AudioNode {
    constructor(context, options={}) {
      super(context,'compressor',internal);
      const n=nodeOf(this), samples=Math.max(1,Math.round(.006*contextOf(context).rate));
      n.channelCountMode='clamped-max'; channelOptions(this,options); n.reduction=0; n.cursor=0; n.tail=0; n.channels=1;
      n.delay=[new Float32Array(samples),new Float32Array(samples)];
      for(const [key,range] of Object.entries(compressorRanges)){
        const param=new AudioParam(context,...range,internal);
        param.automationRate='k-rate';paramOf(param).fixedRate=true;n[key]=param;
        if(options[key]!==undefined)param.value=options[key];
      }
    }
    get threshold(){return nodeOf(this).threshold;}
    get knee(){return nodeOf(this).knee;}
    get ratio(){return nodeOf(this).ratio;}
    get attack(){return nodeOf(this).attack;}
    get release(){return nodeOf(this).release;}
    get reduction(){return nodeOf(this).reduction;}
  }

  class ConvolverNode extends AudioNode {
    constructor(context, options={}) {
      super(context,'convolver',internal);
      Object.assign(nodeOf(this),{normalize:!options.disableNormalization,buffer:null,convolve:null,tail:0,channelCountMode:'clamped-max'});
      channelOptions(this,options);
      if(options.buffer)this.buffer=options.buffer;
    }
    get normalize(){return nodeOf(this).normalize;}
    set normalize(value){nodeOf(this).normalize=!!value;}
    get buffer(){return nodeOf(this).buffer;}
    set buffer(value){
      const n=nodeOf(this),state=contextOf(n.context),b=value===null?null:bufferOf(value);
      if(b&&(b.rate!==state.rate||![1,2,4].includes(b.data.length)))throw new DOMException('Impulse response must match the context rate and contain 1, 2 or 4 channels','NotSupportedError');
      const convolve=b?createConvolution(b.data,b.rate,n.normalize,state.quantum):null;
      Object.assign(n,{buffer:value,convolve,tail:0});state.tails.delete(this);
    }
  }

  const listenerParams = new WeakMap();
  const sourceAxes = {positionX:0,positionY:0,positionZ:0,orientationX:1,orientationY:0,orientationZ:0};
  const listenerAxes = {positionX:0,positionY:0,positionZ:0,forwardX:0,forwardY:0,forwardZ:-1,upX:0,upY:1,upZ:0};
  function vectorParams(context, defaults) {
    return Object.fromEntries(Object.entries(defaults).map(([key,value]) =>
      [key,new AudioParam(context,value,-3.4028234663852886e38,3.4028234663852886e38,internal)]));
  }
  function setVector(object, prefix, x, y, z) {
    const values=[x,y,z].map(finite);
    for(const [i,axis] of ['X','Y','Z'].entries()) object[prefix+axis].value=values[i];
  }
  class AudioListener {
    constructor(context = undefined,token) {
      if(token!==internal)throw new TypeError('Illegal constructor');
      listenerParams.set(this,vectorParams(context,listenerAxes));
    }
    setPosition(x,y,z){setVector(this,'position',x,y,z);}
    setOrientation(x,y,z,ux,uy,uz){setVector(this,'forward',x,y,z);setVector(this,'up',ux,uy,uz);}
  }
  const spatialDefaults={distanceModel:'inverse',panningModel:'equalpower',refDistance:1,maxDistance:10000,
    rolloffFactor:1,coneInnerAngle:360,coneOuterAngle:360,coneOuterGain:0};
  class PannerNode extends AudioNode {
    constructor(context,options={}) {
      super(context,'panner',internal);
      const state=nodeOf(this);
      Object.assign(state,spatialDefaults,{axes:vectorParams(context,sourceAxes),channelCountMode:'clamped-max'});
      for(const key of Object.keys(sourceAxes))if(options?.[key]!==undefined)this[key].value=options[key];
      channelOptions(this,options);
      for(const key of Object.keys(spatialDefaults))
        if(options?.[key]!==undefined)this[key]=options[key];
    }
    setPosition(x,y,z){setVector(this,'position',x,y,z);}
    setOrientation(x,y,z){setVector(this,'orientation',x,y,z);}
  }
  for(const [prototype,axes,get] of [[AudioListener.prototype,listenerAxes,o=>listenerParams.get(o)],
    [PannerNode.prototype,sourceAxes,o=>nodeOf(o).axes]]) {
    for(const key of Object.keys(axes))Object.defineProperty(prototype,key,{
      configurable:true,enumerable:true,get(){return get(this)[key];}
    });
  }
  for(const key of Object.keys(spatialDefaults))Object.defineProperty(PannerNode.prototype,key,{
    configurable:true,enumerable:true,get(){return nodeOf(this)[key];},
    set(value){
      if(key==='panningModel'){
        if(!['equalpower','HRTF'].includes(value))throw new TypeError('Invalid panning model');
        if(value!==nodeOf(this).panningModel){
          nodeOf(this).hrtf=null;
          contextOf(this.context).tails.delete(this);
        }
      }else if(key==='distanceModel'){
        if(!['linear','inverse','exponential'].includes(value))throw new TypeError('Invalid distance model');
      }else{
        value=finite(value);
        if(key==='maxDistance'&&value<=0 || ['refDistance','rolloffFactor'].includes(key)&&value<0)throw new realm.RangeError(key);
        if(key==='coneOuterGain'&&(value<0||value>1))throw new DOMException(key,'InvalidStateError');
      }
      nodeOf(this)[key]=value;
    }
  });
  class BiquadFilterNode extends AudioNode {
    constructor(context,options={}) {
      super(context,'biquad',internal);
      const state=nodeOf(this);
      Object.assign(state,{type:'lowpass',filterState:{z1:[0,0],z2:[0,0],channels:1},
        frequency:new AudioParam(context,350,0,context.sampleRate/2,internal),
        detune:new AudioParam(context,0,-153600,153600,internal),
        Q:new AudioParam(context,1,-3.4028234663852886e38,3.4028234663852886e38,internal),
        gain:new AudioParam(context,0,-3.4028234663852886e38,Math.fround(40*Math.fround(Math.log10(3.4028234663852886e38))),internal)});
      options??={};
      channelOptions(this,options);
      if(options.type!==undefined)this.type=options.type;
      for(const name of ['frequency','detune','Q','gain'])if(options[name]!==undefined)this[name].value=options[name];
    }
    get type(){return nodeOf(this).type;}
    set type(value){if(!['lowpass','highpass','bandpass','notch','allpass','peaking','lowshelf','highshelf'].includes(value))throw new TypeError('Invalid filter type');nodeOf(this).type=value;}
    get frequency(){return nodeOf(this).frequency;}
    get detune(){return nodeOf(this).detune;}
    get Q(){return nodeOf(this).Q;}
    get gain(){return nodeOf(this).gain;}
    getFrequencyResponse(frequencyHz,magResponse,phaseResponse){
      if(![frequencyHz,magResponse,phaseResponse].every(types.isFloat32Array))throw new realm.TypeError('Float32Array required');
      if(frequencyHz.length!==magResponse.length||frequencyHz.length!==phaseResponse.length)throw new DOMException('Array lengths differ','InvalidAccessError');
      const state=nodeOf(this),rate=this.context.sampleRate,time=this.context.currentTime;
      const [frequency,detune,q,gain]=['frequency','detune','Q','gain'].map(name=>parameterValue(paramOf(state[name]),time));
      const [b0,b1,b2,a1,a2]=biquadCoefficients(state.type,frequency*2**(detune/1200),q,gain,rate);
      for(let i=0;i<frequencyHz.length;i++){
        const hz=frequencyHz[i];
        if(!(hz>=0&&hz<=rate/2)){magResponse[i]=phaseResponse[i]=NaN;continue;}
        const w=2*Math.PI*hz/rate,c=Math.cos(w),s=Math.sin(w),c2=Math.cos(2*w),s2=Math.sin(2*w);
        const nr=b0+b1*c+b2*c2,ni=-b1*s-b2*s2,dr=1+a1*c+a2*c2,di=-a1*s-a2*s2;
        magResponse[i]=Math.hypot(nr,ni)/Math.hypot(dr,di);phaseResponse[i]=Math.atan2(ni*dr-nr*di,nr*dr+ni*di);
      }
    }
  }
  class AudioScheduledSourceNode extends AudioNode {
    constructor(context = undefined, token,kind='oscillator') {if(token!==internal)throw new TypeError('Illegal constructor');super(context,kind,internal);}
    start(when=0) {
      const state=nodeOf(this);
      if (state.start!==null) throw invalid('The source has already been started');
      state.start=Math.max(timeValue(when),clock(this.context));
      const context = contextOf(this.context);
      context.sources.add(this);
      if (context.silentSince !== undefined) scheduleSilent(this.context);
    }
    stop(when=0) {
      const state=nodeOf(this);
      if(state.start===null)throw invalid('The source has not been started');
      state.stop=Math.max(timeValue(when),clock(this.context));
    }
  }
  class OscillatorNode extends AudioScheduledSourceNode {
    constructor(context, options={}) {
      super(context,internal);
      options ??= {};
      Object.assign(nodeOf(this),{start:null,stop:Infinity,ended:false,phase:0,type:'sine',
        frequency:new AudioParam(context,440,-context.sampleRate/2,context.sampleRate/2,internal),
        detune:new AudioParam(context,0,-153600,153600,internal)});
      channelOptions(this,options);
      if(options.type!==undefined)this.type=options.type;
      if(options.frequency!==undefined)this.frequency.value=options.frequency;
      if(options.detune!==undefined)this.detune.value=options.detune;
    }
    get type() {return nodeOf(this).type;}
    set type(value) {
      if(value==='custom')throw invalid('A periodic wave has not been supplied');
      if(!['sine','square','sawtooth','triangle'].includes(value))throw new TypeError('Invalid oscillator type');
      nodeOf(this).type=value;
    }
    get frequency() {return nodeOf(this).frequency;}
    get detune() {return nodeOf(this).detune;}
  }
  class ConstantSourceNode extends AudioScheduledSourceNode {
    constructor(context,options={}) {
      super(context,internal,'constant');
      if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw new realm.TypeError('Expected node options');
      const max=3.4028234663852886e38;
      Object.assign(nodeOf(this),{start:null,stop:Infinity,ended:false,
        offset:new AudioParam(context,1,-max,max,internal)});
      channelOptions(this,options);
      if(options?.offset!==undefined)this.offset.value=options.offset;
    }
    get offset(){return nodeOf(this).offset}
  }

  class AudioBufferSourceNode extends AudioScheduledSourceNode {
    constructor(context,options={}){
      super(context,internal,'buffer');
      Object.assign(nodeOf(this),{buffer:null,start:null,stop:Infinity,ended:false,position:0,offset:0,duration:Infinity,played:0,loop:false,loopStart:0,loopEnd:0,
        playbackRate:new AudioParam(context,1,-3.4028234663852886e38,3.4028234663852886e38,internal),detune:new AudioParam(context,0,-3.4028234663852886e38,3.4028234663852886e38,internal)});
      for(const key of ['buffer','loop','loopStart','loopEnd'])if(options[key]!==undefined)this[key]=options[key];
      this.playbackRate.automationRate='k-rate';this.detune.automationRate='k-rate';
      paramOf(this.playbackRate).fixedRate=paramOf(this.detune).fixedRate=true;
      channelOptions(this,options);
      if(options.playbackRate!==undefined)this.playbackRate.value=options.playbackRate;
      if(options.detune!==undefined)this.detune.value=options.detune;
    }
    get buffer(){return nodeOf(this).buffer;}
    set buffer(value){if(value!==null)bufferOf(value);const n=nodeOf(this);if(n.buffer&&value)throw invalid('Buffer is already set');n.buffer=value;}
    get playbackRate(){return nodeOf(this).playbackRate;}
    get detune(){return nodeOf(this).detune;}
    get loop(){return nodeOf(this).loop;}
    set loop(value){nodeOf(this).loop=!!value;}
    get loopStart(){return nodeOf(this).loopStart;}
    set loopStart(value){nodeOf(this).loopStart=finite(value);}
    get loopEnd(){return nodeOf(this).loopEnd;}
    set loopEnd(value){nodeOf(this).loopEnd=finite(value);}
    start(when=0,offset=0,duration=undefined){
      offset=timeValue(offset);if(duration!==undefined)duration=timeValue(duration);
      super.start(when);const n=nodeOf(this);n.offset=offset;n.duration=duration??Infinity;
      n.position=n.buffer?Math.min(n.buffer.length,offset*n.buffer.sampleRate):0;
    }
  }

  // A missing output device still has a render clock. Idle graphs need no
  // timer. For active graphs process quanta and ended events without encoding
  // PCM or sending it over IPC. Yield between batches after a long JS task.
  function scheduleSilent(context) {
    const state = contextOf(context);
    if (state.audioTimer !== undefined || !state.sources.size && !state.tails.size) return;
    state.audioTimer = engineGlobal("setTimeout")(() => {
      state.audioTimer = undefined;
      if (disposed || state.silentSince === undefined || state.state !== 'running') return;
      const target = Math.min(silentFrame(state), state.frame + 32 * state.quantum);
      while (state.frame < target && (state.sources.size || state.tails.size)) renderQuantum(context);
      scheduleSilent(context);
    }, state.frame + state.quantum < silentFrame(state) ? 0 : 16);
  }
  function stopOutput(state) {
    if (state.silentSince !== undefined && !state.sources.size && !state.tails.size)
      state.frame = Math.max(state.frame, silentFrame(state));
    state.silentSince = undefined;
    const id=state.stream;
    state.stream=null;
    state.pending=null;
    state.pendingAt=0;
    engineGlobal("clearTimeout")(state.audioTimer);state.audioTimer=undefined;state.requested=0;
    return id===null?Promise.resolve():Promise.resolve(audio?.close(id));
  }
  function startOutput(context) {
    const state=contextOf(context);
    if (!audio||state.stream!==null||state.state!=='running') return;
    const id=audio.open({rate:state.rate,channels:2,name:'Web Audio',renderDuringPaint:realtime},event=>{
      if(state.stream!==id||state.state!=='running')return;
      if(event.event==='request') {
        if (!realtime) { audio.write(id,render(context,event.bytes)); return; }
        // The controller already paces playback and bounds its PCM reserve.
        // Yield between synthesis batches so page timers can enqueue future
        // notes; an additional wall-clock throttle here starves that reserve.
        state.requested += Math.max(0, Math.floor(event.bytes / 4)) * 4;
        if (state.requested && event.checkpoint && state.audioTimer !== undefined) {
          engineGlobal("clearTimeout")(state.audioTimer);
          state.audioTimer = undefined;
        }
        if (state.requested) pump();
      }
      else if(event.event==='silent'){
        state.silentBase=state.frame;
        state.silentSince=engineGlobal("performance").now();
        scheduleSilent(context);
      }
      else if(event.event==='error'||event.event==='ended'){
        state.stream=null;state.state='suspended';
        engineGlobal("clearTimeout")(state.audioTimer);state.audioTimer=undefined;state.requested=0;
        if(event.event==='error')reportError(new Error(`Web Audio: ${event.message}`));
        notify(context,'statechange');
      }
    });
    state.stream=id;
    state.requested=0;state.lastPump=engineGlobal("performance").now();
    function pump() {
      if(state.stream!==id||state.state!=='running'||disposed)return;
      if(state.audioTimer!==undefined)return;
      const now=engineGlobal("performance").now(),gap=now-state.lastPump;
      state.lastPump=now;
      // Replenish what elapsed during a slow paint rather than limiting every
      // opportunity to 96 ms, which slows the audio clock on >100 ms frames.
      // Normal batches stay small for script lookahead; catch-up remains
      // bounded by 250 ms and the controller's outstanding demand.
      const seconds=gap>=64?Math.min(.25,Math.max(.096,gap/1000+.016)):.064;
      const frames=Math.min(Math.floor(state.requested/4),Math.floor(state.rate*seconds));
      if(frames>0){
        state.requested-=frames*4;
        audio.write(id,render(context,frames*4));
      }
      if(state.requested>0){
        // A late synthesis task has already yielded to page work. Do not add
        // another 25 ms delay while trying to replenish the device queue.
        state.audioTimer=engineGlobal("setTimeout")(()=>{state.audioTimer=undefined;pump();},gap>=64?0:25);
      }
    }
  }
  const paramMaps=new WeakMap();
  class AudioParamMap {
    constructor(token,values){if(token!==internal)throw new TypeError('Illegal constructor');paramMaps.set(this,values)}
    get size(){return get(paramMaps,this).size}
    has(name){return get(paramMaps,this).has(String(name))}
    get(name){return get(paramMaps,this).get(String(name))}
    entries(){return get(paramMaps,this).entries()}
    keys(){return get(paramMaps,this).keys()}
    values(){return get(paramMaps,this).values()}
    [Symbol.iterator](){return this.entries()}
    forEach(fn,receiver){get(paramMaps,this).forEach((value,key)=>fn.call(receiver,value,key,this))}
  }
  function workletOf(context){
    const state=contextOf(context);
    if(state.state==='closed'&&!state.worklet)throw invalid('The context is closed');
    if(!state.worklet){state.worklet=worklets.create(state.rate);live.add(context);}
    return state.worklet;
  }
  class AudioWorkletNode extends AudioNode {
    constructor(context,name,options={}){
      super(context,'worklet',internal);
      const n=nodeOf(this),state=contextOf(context);
      if(state.state==='closed')throw invalid('The context is closed');
      const numberOfInputs=Number(options.numberOfInputs??1),numberOfOutputs=Number(options.numberOfOutputs??1);
      if(numberOfInputs===0&&numberOfOutputs===0)throw new DOMException('A worklet needs an input or output','NotSupportedError');
      if(![0,1].includes(numberOfInputs)||![0,1].includes(numberOfOutputs))
        throw new DOMException('Multiple ports are not supported','NotSupportedError');
      const counts=options.outputChannelCount==null?undefined:Array.from(options.outputChannelCount,Number);
      if(counts&&counts.length!==numberOfOutputs)throw new DOMException('Invalid output count','IndexSizeError');
      if(counts?.some(count=>count!==1&&count!==2))throw new DOMException('Only mono and stereo are supported','NotSupportedError');
      const data=options.parameterData??{};
      const processor=workletOf(context).instantiate(String(name),{numberOfInputs,numberOfOutputs,
        outputChannelCount:counts,parameterData:data,processorOptions:options.processorOptions??{}});
      const params=new Map();
      for(const [key,{value,min,max,rate}] of processor.parameters){
        const param=new AudioParam(context,value,min,max,internal);
        param.automationRate=rate;
        if(Object.hasOwn(data,key))param.value=data[key];
        params.set(key,param);
      }
      Object.assign(n,{processor,inputCount:numberOfInputs,outputCount:numberOfOutputs,
        channels:counts?.[0],params,parameters:new AudioParamMap(internal,params)});
      clock(context);
      state.sources.add(this);
      if(state.silentSince!==undefined)scheduleSilent(context);
    }
    get port(){return nodeOf(this).processor.port}
    get parameters(){return nodeOf(this).parameters}
  }

  class BaseAudioContext extends EventTarget {
    constructor(token = undefined) {super();if(token!==internal)throw new TypeError('Illegal constructor');}
    get destination() {return contextOf(this).destination;}
    get sampleRate() {return contextOf(this).rate;}
    get renderQuantumSize(){return contextOf(this).quantum;}
    get currentTime() {return clock(this);}
    get state() {const state=contextOf(this);return state.starting?'suspended':state.state;}
    createOscillator() {contextOf(this);return new OscillatorNode(this);}
    createConstantSource(){return new ConstantSourceNode(this);}
    get listener() {return contextOf(this).listener;}
    createStereoPanner(){return new StereoPannerNode(this);}
    createConvolver(){return new ConvolverNode(this);}
    createDynamicsCompressor(){return new DynamicsCompressorNode(this);}
    createPanner() {contextOf(this);return new PannerNode(this);}
    createChannelMerger(numberOfInputs=6){return new ChannelMergerNode(this,{numberOfInputs})}
    createChannelSplitter(numberOfOutputs=6){return new ChannelSplitterNode(this,{numberOfOutputs})}
    createGain() {contextOf(this);return new GainNode(this);}
    createIIRFilter(feedforward,feedback){return new IIRFilterNode(this,{feedforward,feedback})}
    createAnalyser(){return new AnalyserNode(this)}
    createScriptProcessor(size=0,inputs=2,outputs=2){return new ScriptProcessorNode(this,size,inputs,outputs,internal)}
    createWaveShaper(){return new WaveShaperNode(this)}
    createDelay(maxDelayTime=1){return new DelayNode(this,{maxDelayTime});}
    createBiquadFilter() {contextOf(this);return new BiquadFilterNode(this);}
    createBuffer(channels,length,sampleRate){contextOf(this);return new AudioBuffer({numberOfChannels:channels,length,sampleRate});}
    createBufferSource(){contextOf(this);return new AudioBufferSourceNode(this);}
    decodeAudioData(input,success,error){
      const rate=contextOf(this).rate;
      let bytes;
      try{
        if(disposed)throw invalid('The document is no longer active');
        if(!types.isArrayBuffer(input))throw new realm.TypeError('ArrayBuffer required');
        if(input.byteLength>64*1024*1024)throw new DOMException('Audio input exceeds limit','EncodingError');
        bytes=new Uint8Array(engineGlobal("structuredClone")(input,{transfer:[input]}));
      }catch(error){return Promise.reject(error);}
      const promise=Promise.resolve().then(()=>{if(disposed)throw new DOMException('Document closed','AbortError');return decodeBuffer(bytes,rate);});
      return promise.then(value=>{if(disposed)throw new DOMException('Document closed','AbortError');if(typeof success==='function')try{success(value);}catch(e){reportError(e);}return value;},reason=>{if(!disposed&&typeof error==='function')try{error(reason);}catch(e){reportError(e);}throw reason;});
    }
  }
  function initializeContext(context,sampleRate,hint,channels) {
    const rate=Math.fround(sampleRate);
    if(!Number.isFinite(rate))throw new realm.TypeError('Expected a finite sample rate');
    if(rate<3000||rate>768000)throw new DOMException('Unsupported sample rate','NotSupportedError');
    const quantum=hint===undefined||hint==='hardware'||hint==='default'?QUANTUM:Number(hint)>>>0;
    if(!quantum||quantum>rate*6)throw new DOMException('Unsupported render quantum size','NotSupportedError');
    const state={rate,frame:0,quantum,channels,connections:0,state:channels?'suspended':'running',
      sources:new Set(),tails:new Set(),stream:null,pending:null,pendingAt:0,handlers:new Map()};
    contexts.set(context,state);
    state.listener=new AudioListener(context,internal);
    state.destination=new AudioDestinationNode(context,internal);
    Object.assign(nodeOf(state.destination),{channelCount:channels??2,channelCountMode:'explicit'});
    if(!channels)live.add(context);
    return state;
  }
  function closeContext(context,state){
    cancelStartup(state);
    state.state='closed';state.worklet?.dispose();state.sources.clear();state.tails.clear();live.delete(context);notify(context,'statechange');
  }
  function cancelStartup(state){
    if(!state.starting)return;
    const pending=state.starting;
    state.starting=null;
    for(const job of pending)job.reject(invalid('The context was stopped before startup'));
  }
  function suspendContext(context,state){
    if(state.state==='closed')return realm.Promise.reject(invalid('The context is closed'));
    if(state.state==='suspended')return realm.Promise.resolve();
    const starting=state.starting;
    cancelStartup(state);
    state.state='suspended';
    if(!starting)notify(context,'statechange');
    return realm.Promise.resolve(stopOutput(state)).then(()=>undefined);
  }
  const {OfflineAudioContext,OfflineAudioCompletionEvent}=offlineInterfaces({
    BaseAudioContext,AudioBuffer,Event,DOMException,CompletionEvent,internal,contextOf,initializeContext,closeContext,
    renderQuantum,bufferOf,schedule,notify,active:()=>!disposed,realm,
  });
  class AudioContext extends BaseAudioContext {
    constructor(options={}) {
      super(internal);
      if(disposed)throw invalid('The document is no longer active');
      const state=initializeContext(this,options?.sampleRate??48000,options?.renderSizeHint);
      // Device startup may run immediately, but the control-side state is
      // published by a task, in the same order as the statechange event.
      state.starting=[];
      let last=0,stamp=0;
      outputClocks.set(this,()=>{
        const current=state.starting?0:clock(this);
        if(current>last){last=current;stamp=now();}
        return {contextTime:last,performanceTime:stamp};
      });
      startOutput(this);
      schedule(()=>{
        if(!state.starting||disposed)return;
        const pending=state.starting;
        state.starting=null;
        for(const job of pending)job.resolve();
        if(state.state==='running')this.dispatchEvent(new Event('statechange'));
      });
    }
    getOutputTimestamp(){
      const read=outputClocks.get(this);
      if(!read)throw new realm.TypeError('Illegal invocation');
      return Object.setPrototypeOf(read(),realm.objectPrototype);
    }
    createMediaStreamDestination() {return new MediaStreamAudioDestinationNode(this);}
    createMediaStreamTrackSource(track) {return new MediaStreamTrackAudioSourceNode(this,{mediaStreamTrack:track});}
    createMediaStreamSource(stream) {return new MediaStreamAudioSourceNode(this,{mediaStream:stream});}
    get baseLatency() {contextOf(this);return .12;}
    get outputLatency() {contextOf(this);return 0;}
    suspend() {
      const state=contextOf(this);
      // An explicit resume already waiting on startup must observe the
      // running state before processing a subsequent suspend request.
      if(state.starting?.length)
        return new realm.Promise(resolve=>schedule(()=>resolve(suspendContext(this,state))));
      return suspendContext(this,state);
    }
    resume() {
      const state=contextOf(this);
      if(state.starting)return new realm.Promise((resolve,reject)=>state.starting.push({resolve,reject}));
      if(state.state==='closed')return Promise.reject(invalid('The context is closed'));
      if(state.state==='running')return Promise.resolve();
      state.state='running';startOutput(this);notify(this,'statechange');return Promise.resolve();
    }
    close() {
      const state=contextOf(this);
      if(state.state==='closed')return Promise.reject(invalid('The context is closed'));
      closeContext(this,state);
      return stopOutput(state).then(()=>undefined);
    }
  }

  // Keep completion outside pull(): an inner closure makes its node argument
  // a captured lexical binding even for filters/gains. JSC compilation can
  // then retain finished graphs through those per-pull environments.
  function finishSource(node, state, contextState) {
    state.ended=true;
    contextState.sources.delete(node);
    // A sibling branch may still need the last block cached for this
    // source. Retire its forward connections after the entire graph ran.
    (contextState.finished??=[]).push(node);
    notify(node,'ended');
  }

  function renderQuantum(context) {
    const state=contextOf(context), cache=new Map(), visiting=new Set(), time=state.frame/state.rate;
    const quantum=state.quantum,silence=quantum===QUANTUM?SILENCE:state.silence??=new Float32Array(quantum);
    let delayed;
    const sumInputs=n=>{
      const merger=n.kind==='merger';
      let first=null,additional=null,channels=1;
      for(const edge of n.inputs){
        let samples=pull(edge.from);
        if(samples===silence)continue;
        if(nodeOf(edge.from).kind==='splitter'){
          const start=edge.output*quantum;
          if(start>=samples.length)continue;
          samples=samples.subarray(start,start+quantum);
        }
        if(merger){
          first??=new Float32Array(n.inputCount*quantum);
          mixChannels(first,samples,quantum,n.channelInterpretation,edge.input*quantum,1);
          continue;
        }
        channels=Math.max(channels,samples.length/quantum);
        if(!first)first=samples;
        else (additional??=[]).push(samples);
      }
      if(!first||merger)return first??silence;
      if(!n.kind)channels=1; // AudioParam inputs are downmixed to mono.
      else if(n.channelCountMode==='explicit')channels=n.channelCount;
      else if(n.channelCountMode==='clamped-max')channels=Math.min(channels,n.channelCount);
      const output=new Float32Array(channels*quantum);
      if(first.length===output.length)output.set(first);
      else mixChannels(output,first,quantum,n.channelInterpretation);
      if(additional)for(const source of additional)mixChannels(output,source,quantum,n.channelInterpretation);
      return output;
    };
    const paramValues=param=>{
      const p=paramOf(param),input=sumInputs(p),values=input===silence?new Float32Array(quantum):input;
      const last=p.events.at(-1);
      const fixed=!last||last.time<=time&&last.kind!=='target'&&last.kind!=='curve';
      const clip=v=>Number.isNaN(v)?p.defaultValue:Math.min(p.max,Math.max(p.min,v));
      if(p.automationRate==='k-rate'||fixed&&input===silence){
        const v=fixed?(last?last.value:p.initial):parameterValue(p,time);
        values.fill(clip(v+values[0]));
      }else{
        for(let i=0;i<quantum;i++){
          const v=fixed?(last?last.value:p.initial):parameterValue(p,(state.frame+i)/state.rate);
          values[i]=clip(v+values[i]);
        }
      }
      return values;
    };
    function storeDelay(node,n){
      const signal=sumInputs(n);
      if(writeDelay(n,state.frame,quantum,signal,silence))state.tails.add(node);
      else state.tails.delete(node);
    }
    const pull=node=>{
      if(cache.has(node))return cache.get(node);
      // A cycle without a delay node contributes silence, never recursion.
      if(visiting.has(node))return new Float32Array(quantum);
      visiting.add(node);
      const n=nodeOf(node);
      let output;
      if(n.kind==='constant'){
        output=silence;
        if(n.start!==null&&!n.ended){
          const values=paramValues(n.offset);
          output=new Float32Array(quantum);
          const begin=Math.max(0,Math.round(n.start*state.rate)-state.frame);
          const end=Math.min(quantum,Math.round(n.stop*state.rate)-state.frame);
          if(end>begin)output.set(values.subarray(begin,end),begin);
          if(state.frame+quantum>=Math.round(n.stop*state.rate))finishSource(node,n,state);
        }
      }else if(n.kind==='oscillator'){
        output=new Float32Array(quantum);
        if(n.start!==null&&!n.ended){
          const frequency=paramValues(n.frequency),detune=paramValues(n.detune);
          for(let i=0;i<quantum;i++){
            const t=time+i/state.rate;
            if(t<n.start||t>=n.stop)continue;
            const phase=n.phase;
            output[i]=n.type==='sine'?Math.sin(phase):n.type==='triangle'?2/Math.PI*Math.asin(Math.sin(phase)):
              n.type==='square'?(phase<Math.PI?1:-1):2*((phase/TAU+.5)%1)-1;
            const hz=Math.max(-state.rate/2,Math.min(state.rate/2,frequency[i]*2**(detune[i]/1200)));
            n.phase=((phase+TAU*hz/state.rate)%TAU+TAU)%TAU;
          }
          if(time+quantum/state.rate>=n.stop)finishSource(node,n,state);
        }
      }else if(n.kind==='worklet'){
        output=silence;
        const samples=n.inputCount?sumInputs(n):silence;
        const channelCount=n.channels??(samples.length===quantum?1:2);
        const active=!n.failed&&(state.sources.has(node)||samples!==silence);
        if(active){
          const input=samples===silence?[]:[samples.subarray(0,quantum)];
          if(samples.length>quantum)input.push(samples.subarray(quantum));
          // The processor may retain or transfer its buffers. Never expose
          // the shared silence block or the graph's output cache to it.
          const channels=Array.from({length:channelCount},()=>new Float32Array(quantum));
          const values=Object.create(null);
          for(const [name,param] of n.params)values[name]=paramValues(param);
          try{
            const keep=n.processor.process(state.frame,n.inputCount?[input]:[],n.outputCount?[channels]:[],values);
            if(!keep)state.sources.delete(node);
            if(n.outputCount){
              output=new Float32Array(quantum*channelCount);
              for(let i=0;i<channelCount;i++)output.set(channels[i],quantum*i);
            }
          }catch(error){
            n.failed=true;state.sources.delete(node);
            reportError(error);notify(node,'processorerror');
          }
        }
      }else if(n.kind==='delay'){
        if(n.connections!==state.connections){
          n.feedback=inFeedbackLoop(node);
          n.connections=state.connections;
        }
        // In feedback loops, read the previous quantum before pulling a
        // downstream input. Feed-forward delays can use this quantum too.
        if(n.feedback)(delayed??=[]).push(node);
        else storeDelay(node,n);
        output=readDelay(n,state.frame,quantum,state.rate,paramValues(n.delayTime),silence);
      }else if(n.kind==='mediaStream'){
        if(n.read.live && !n.read.live())state.sources.delete(node);
        output=n.read(state.rate,quantum)??silence;
      }else if(n.kind==='buffer'){
        const channels=n.buffer?bufferOf(n.buffer).data.length:1;
        output=new Float32Array(channels*quantum);
        if(n.start!==null&&!n.ended){
          const rate=paramValues(n.playbackRate),detune=paramValues(n.detune),b=n.buffer?bufferOf(n.buffer):null;
          for(let i=0;i<quantum;i++){
            const t=time+i/state.rate;if(t<n.start)continue;
            if(t>=n.stop||!b||n.played>=n.duration||!n.loop&&n.position>=b.length){finishSource(node,n,state);break;}
            const loopStart=Math.max(0,Math.min(b.length,n.loopStart*b.rate)),loopEnd=n.loopEnd>n.loopStart?Math.min(b.length,n.loopEnd*b.rate):b.length;
            if(n.loop&&loopEnd>loopStart&&n.position>=loopEnd)n.position=loopStart+(n.position-loopStart)%(loopEnd-loopStart);
            const pos=Math.max(0,Math.min(b.length-1,n.position)),a=Math.floor(pos),next=n.loop&&a+1>=loopEnd?Math.floor(loopStart):Math.min(b.length-1,a+1),f=pos-a;
            for(let c=0;c<channels;c++)output[c*quantum+i]=b.data[c][a]*(1-f)+b.data[c][next]*f;
            const step=Math.max(0,rate[i]*2**(detune[i]/1200))*b.rate/state.rate;
            n.position+=step;n.played+=step/b.rate;
          }
          if(!n.ended&&(time+quantum/state.rate>=n.stop||n.played>=n.duration||b&&!n.loop&&n.position>=b.length))finishSource(node,n,state);
        }
      }else{
        output=sumInputs(n);
        if(n.kind==='script')output=processScript(node,n,state,output);
        if(n.kind==='panner' && (output!==silence || n.hrtf?.tail)){
          const sampleAxes=axes=>Object.fromEntries(Object.entries(axes).map(([key,param])=>[key,paramValues(param)]));
          output=panQuantum(output,sampleAxes(n.axes),sampleAxes(listenerParams.get(state.listener)),n,quantum,state.rate);
          if(n.hrtf?.tail)state.tails.add(node);else state.tails.delete(node);
        }
        if(n.kind==='stereoPanner' && output!==silence)output=stereoPanQuantum(output,paramValues(n.pan),quantum);
        if(n.kind==='convolver'){
          if(n.convolve&&(output!==silence||n.tail>0)){
            n.tail=output===silence?Math.max(0,n.tail-quantum):bufferOf(n.buffer).length-1;
            output=n.convolve(output);
          }else output=silence;
          if(n.tail>0)state.tails.add(node);else state.tails.delete(node);
        }
        if(n.kind==='compressor'&&(output!==silence||n.tail>0)){
          if(output===silence){
            n.tail=Math.max(0,n.tail-quantum);
            output=new Float32Array(quantum*n.channels);
          }else{n.channels=output.length/quantum;n.tail=n.delay[0].length;}
          const settings={};
          for(const key of Object.keys(compressorRanges))settings[key]=paramValues(n[key])[0];
          output=compressQuantum(output,n,settings,state.rate,quantum);
          if(n.tail>0)state.tails.add(node);else state.tails.delete(node);
        }
        if(n.kind==='iir'&&(output!==silence||state.tails.has(node))){
          if(output===silence)output=new Float32Array(quantum*n.memory.length);
          if(filterIIR(n,output,quantum))state.tails.add(node);
          else state.tails.delete(node);
        }
        if(n.kind==='analyser')recordSamples(n,output,quantum);
        if(n.kind==='shaper'&&n.curve){
          if(output===silence)output=new Float32Array(quantum);
          shapeWave(n,output,quantum);
        }
        if(n.kind==='gain'&&output!==silence)applyGain(output,paramValues(n.gain),quantum);
        if(n.kind==='biquad' && (output!==silence||state.tails.has(node))){
          const filter=n.filterState;
          if(output===silence)output=new Float32Array(filter.channels*quantum);
          if(output.length===quantum && filter.channels===2 && (filter.z1[0]!==filter.z1[1] || filter.z2[0]!==filter.z2[1])) {
            const stereo=new Float32Array(2*quantum);
            stereo.set(output);stereo.set(output,quantum);output=stereo;
          }
          const frequency=paramValues(n.frequency),detune=paramValues(n.detune),q=paramValues(n.Q),gain=paramValues(n.gain);
          if(filterBiquadQuantum(output,filter,n.type,frequency,detune,q,gain,state.rate,quantum))state.tails.add(node);
          else state.tails.delete(node);
        }
      }
      visiting.delete(node);cache.set(node,output);return output;
    };
    const output=pull(state.destination);
    // All outputs pull from the same per-quantum cache. A connection to a
    // capture destination does not make the signal audible on the speakers.
    if(state.destinations)for(const ref of state.destinations){
      const node=ref.deref();
      if(!node) { state.destinations.delete(ref); continue; }
      const n=nodeOf(node);
      if(n.sink.live())n.sink.write(pull(node),quantum,n.channelCount);
      else state.destinations.delete(ref);
    }
    // Disconnected started oscillators continue their phase for reconnect.
    for(const source of state.sources)pull(source);
    for(const filter of state.tails)pull(filter);
    if(state.analysers)for(const ref of state.analysers){
      const node=ref.deref();
      if(node)pull(node);else state.analysers.delete(ref);
    }
    if(delayed)for(const node of delayed)storeDelay(node,nodeOf(node));
    if(state.finished){
      for(const source of state.finished)disconnectOutputs(source);
      state.finished=null;
    }
    state.frame+=quantum;
    return output;
  }
  function render(context, bytes) {
    const state=contextOf(context),frames=Math.max(0,Math.floor(bytes/4)),samples=new Float32Array(frames*2);
    for(let i=0;i<frames;i++){
      if(!state.pending||state.pendingAt>=state.quantum){state.pending=renderQuantum(context);state.pendingAt=0;}
      const at=state.pendingAt++;
      samples[i*2]=state.pending[at];
      samples[i*2+1]=state.pending.length===state.quantum?state.pending[at]:state.pending[at+state.quantum];
    }
    return floatToS16(samples);
  }

  for(const [Constructor,name,stateOf]of [[BaseAudioContext,'statechange',contextOf],[OfflineAudioContext,'complete',contextOf],[AudioScheduledSourceNode,'ended',nodeOf],[AudioWorkletNode,'processorerror',nodeOf],[ScriptProcessorNode,'audioprocess',nodeOf]]){
    Object.defineProperty(Constructor.prototype,`on${name}`,{configurable:true,enumerable:true,
      get(){return stateOf(this).handlers.get(name)??null;},
      set(handler){const handlers=stateOf(this).handlers,previous=handlers.get(name);if(previous)this.removeEventListener(name,previous);handlers.delete(name);if(typeof handler==='function'){handlers.set(name,handler);this.addEventListener(name,handler);}},
    });
  }
  const api={AudioContext,webkitAudioContext:AudioContext,BaseAudioContext,AudioNode,MediaStreamAudioSourceNode,MediaStreamTrackAudioSourceNode,MediaStreamAudioDestinationNode,AudioDestinationNode,AudioScheduledSourceNode,OscillatorNode,GainNode,ConvolverNode,StereoPannerNode,DynamicsCompressorNode,BiquadFilterNode,PannerNode,AudioListener,AudioParam,AudioBuffer,AudioBufferSourceNode};
  Object.assign(api,{ScriptProcessorNode,AnalyserNode,IIRFilterNode,WaveShaperNode,DelayNode,ChannelMergerNode,ChannelSplitterNode,OfflineAudioContext,OfflineAudioCompletionEvent,ConstantSourceNode});
  if(worklets){
    Object.defineProperty(BaseAudioContext.prototype,'audioWorklet',{enumerable:true,configurable:true,get(){return workletOf(this).api}});
    Object.assign(api,{AudioWorkletNode,AudioParamMap,AudioWorklet:worklets.AudioWorklet,Worklet:worklets.Worklet});
  }
  for(const Constructor of new Set(Object.values(api))){
    if(Constructor===worklets?.Worklet||Constructor===worklets?.AudioWorklet)continue;
    const prototype=Constructor.prototype;
    Object.defineProperty(prototype,Symbol.toStringTag,{value:Constructor.name,configurable:true});
    for(const name of Object.getOwnPropertyNames(prototype))if(name!=='constructor')Object.defineProperty(prototype,name,{enumerable:true});
  }
  return {api,initialize(page){realm.objectPrototype=page.Object.prototype;realm.TypeError=page.TypeError;realm.RangeError=page.RangeError;realm.Float32Array=page.Float32Array;realm.Promise=page.Promise},
    dispose(){disposed=true;for(const context of live){const state=contextOf(context);cancelStartup(state);state.state='closed';state.worklet?.dispose();state.sources.clear();state.tails.clear();void stopOutput(state).catch(reportError);}live.clear();}};
}

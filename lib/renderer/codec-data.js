// WebCodecs data containers are immutable snapshots. Store bytes privately:
// neither an expando nor a typed array supplied by script is the backing store.
import {types} from 'node:util';
import {bufferSourceBytes} from './buffer-source.js';
import {encodingString} from './encoding-string.js';

const records=new WeakMap();
const nativeClone=globalThis.structuredClone;
export let hasCodecData=false;
export const isCodecData=value=>records.has(value);
export const isAudioData=value=>records.get(value)?.kind==='AudioData';
export const isAudioClosed=value=>!records.get(value)?.bytes;
export function closeAudio(value){
  const {timestamp}=records.get(value);
  records.set(value,{kind:'AudioData',timestamp});
}
export function codecSnapshot(value,error){
  const frame=records.get(value);
  if(!frame)return null;
  if(!frame.bytes)throw error();
  return {frame};
}

const formats=new Map();
for(const [type,ctor,bias,scale] of [
  ['u8',Uint8Array,128,128],['s16',Int16Array,0,32768],['s32',Int32Array,0,2147483648],['f32',Float32Array,0,1]
])for(const planar of [true,false])
  formats.set(type+(planar?'-planar':''),{ctor,bias,scale,planar,size:ctor.BYTES_PER_ELEMENT});

function copySamples(state,output,options){
  const {format,numberOfChannels:channels,numberOfFrames:frames,bytes}=state;
  const {target,count,offset,index,size}=options;
  const input=formats.get(format);
  if(input.ctor===target.ctor&&(input.planar===target.planar||channels===1)){
    const start=(input.planar?index*frames+offset:offset*channels)*input.size;
    output.set(bytes.subarray(start,start+size));
    return;
  }
  const samples=new input.ctor(bytes.buffer,bytes.byteOffset,bytes.byteLength/input.size);
  // An arbitrary BufferSource may start at an unaligned byte offset.
  const data=output.byteOffset%target.size?new target.ctor(size/target.size)
    :new target.ctor(output.buffer,output.byteOffset,size/target.size);
  const planes=target.planar?1:channels;
  for(let c=0;c<planes;c++){
    let from=input.planar?(index+c)*frames+offset:offset*channels+index+c;
    const step=input.planar?1:channels;
    for(let i=0,to=c;i<count;i++,from+=step,to+=planes){
      let sample=samples[from];
      if(input.ctor!==target.ctor){
        sample=(sample-input.bias)/input.scale;
        if(target.scale!==1)
          sample=target.bias+Math.max(-target.scale,Math.min(target.scale-1,Math.floor(sample*target.scale)));
      }
      data[to]=sample;
    }
  }
  if(data.buffer!==output.buffer)output.set(new Uint8Array(data.buffer));
}

export function codecDataInterfaces({typeError,rangeError,DOMException}){
  const fail=message=>{throw typeError(message);};
  const string=value=>encodingString(value,(_,msg)=>typeError(msg));
  function integer(value,min=0,max=4294967295){
    if(typeof value==='bigint'||typeof value==='symbol')fail('Invalid numeric value');
    const n=Math.trunc(+value);
    if(!Number.isFinite(n)||n<min||n>max)fail('Invalid integer');
    return n;
  }
  const timestamp=value=>integer(value,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
  function snapshot(source,length,transfer){
    const bytes=bufferSourceBytes(source,fail);
    if(length>bytes.byteLength)fail('Not enough data');
    const result=bytes.slice(0,length);
    if(transfer!==undefined){
      if(transfer==null||typeof transfer[Symbol.iterator]!=='function')fail('Expected a transfer list');
      const list=Array.from(transfer);
      for(const b of list)if(!types.isArrayBuffer(b))fail('Expected ArrayBuffer');
      try{nativeClone(null,{transfer:list});}
      catch{throw new DOMException('Cannot transfer buffer','DataCloneError');}
    }
    return result;
  }
  function adopt(value,record){
    hasCodecData=true;
    records.set(value,record);
    return value;
  }
  function record(self,kind,open=false){
    const entry=records.get(self);
    if(entry?.kind!==kind)fail('Illegal invocation');
    if(open&&!entry.bytes)throw new DOMException('AudioData is closed','InvalidStateError');
    return entry;
  }
  function chunkInterface(kind){
    return {[kind]:class {
      constructor(init){
        const type=string(init?.type);
        if(type!=='key'&&type!=='delta')fail('Invalid chunk type');
        const time=timestamp(init.timestamp),raw=init.duration;
        const duration=raw===undefined?null:integer(raw,0,Number.MAX_SAFE_INTEGER);
        const bytes=snapshot(init.data,undefined,init.transfer);
        adopt(this,{kind,type,timestamp:time,duration,bytes});
      }
      get type(){return record(this,kind).type;}
      get timestamp(){return record(this,kind).timestamp;}
      get duration(){return record(this,kind).duration;}
      get byteLength(){return record(this,kind).bytes.byteLength;}
      copyTo(destination){
        const {bytes}=record(this,kind);
        const target=bufferSourceBytes(destination,fail);
        if(target.byteLength<bytes.byteLength)fail('Destination is too small');
        target.set(bytes);
      }
    }}[kind];
  }
  const audio=(value,open)=>record(value,'AudioData',open);
  function copyOptions(state,options){
    const raw=options?.format;
    const target=formats.get(raw===undefined?state.format:string(raw));
    if(!target)fail('Invalid audio format');
    const index=integer(options?.planeIndex);
    const start=options.frameOffset,amount=options.frameCount;
    const offset=start===undefined?0:integer(start);
    const count=amount===undefined?state.numberOfFrames-offset:integer(amount);
    if(index>=(target.planar?state.numberOfChannels:1)||offset>=state.numberOfFrames||
       count>state.numberOfFrames-offset)throw rangeError('Audio plane or frame range is out of bounds');
    const size=count*target.size*(target.planar?1:state.numberOfChannels);
    if(size>4294967295)throw rangeError('Audio plane is too large');
    return {target,index,offset,count,size};
  }
  class AudioData {
    constructor(init){
      const format=string(init?.format),info=formats.get(format);
      if(!info)fail('Invalid audio format');
      const numberOfFrames=integer(init.numberOfFrames,1),numberOfChannels=integer(init.numberOfChannels,1);
      const sampleRate=Math.fround(init.sampleRate);
      if(!Number.isFinite(sampleRate)||sampleRate<=0)fail('Invalid sample rate');
      const time=timestamp(init.timestamp);
      const bytes=snapshot(init.data,numberOfFrames*numberOfChannels*info.size,init.transfer);
      const duration=Math.floor(numberOfFrames/sampleRate*1e6);
      adopt(this,{kind:'AudioData',format,timestamp:time,numberOfFrames,numberOfChannels,sampleRate,duration,bytes});
    }
    get format(){return audio(this).format??null;}
    get sampleRate(){return audio(this).sampleRate??0;}
    get numberOfChannels(){return audio(this).numberOfChannels??0;}
    get numberOfFrames(){return audio(this).numberOfFrames??0;}
    get duration(){return audio(this).duration??0;}
    get timestamp(){return audio(this).timestamp;}
    clone(){return adopt(Object.create(AudioData.prototype),audio(this,true));}
    close(){audio(this);closeAudio(this);}
    allocationSize(options){return copyOptions(audio(this,true),options).size;}
    copyTo(destination,options){
      const state=audio(this,true),layout=copyOptions(state,options);
      const out=bufferSourceBytes(destination,fail);
      if(out.byteLength<layout.size)throw rangeError('Destination is too small');
      copySamples(state,out,layout);
    }
  }
  const interfaces={AudioData,EncodedAudioChunk:chunkInterface('EncodedAudioChunk'),
    EncodedVideoChunk:chunkInterface('EncodedVideoChunk')};
  for(const [name,ctor] of Object.entries(interfaces)){
    const proto=ctor.prototype;
    for(const key of Object.getOwnPropertyNames(proto))
      if(key!=='constructor')Object.defineProperty(proto,key,{enumerable:true});
    Object.defineProperty(proto,Symbol.toStringTag,{value:name,configurable:true});
  }
  return {interfaces,hydrate(target,data){
    return adopt(Object.setPrototypeOf(target,interfaces[data.kind].prototype),data);
  }};
}

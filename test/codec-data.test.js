import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function check(probe){
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://media.test/',source:'<!doctype html><body>'});
    return await host.call('evaluate','('+probe.toString()+')()');
  }finally{host.close();}
}

test('AudioData converts only the selected samples and transfers after successful serialization',async()=>{
  expect(await check(()=>{
    const bytes=Float32Array.of(0,1,-1,0,.5,-.5);
    const data=new AudioData({format:'f32',numberOfChannels:2,numberOfFrames:3,
      timestamp:-1,sampleRate:48000,data:bytes,transfer:[bytes.buffer]});
    const copy=data.clone();
    let failure;
    try{structuredClone([data,()=>{}],{transfer:[data]});}catch(e){failure=e.name;}
    const packet=structuredClone([data,data],{transfer:[data]});
    const original=packet[0];
    const options={format:'s16-planar',frameOffset:1,planeIndex:0};
    const result=new Uint8Array(original.allocationSize(options)+2).fill(23);
    original.copyTo(result.subarray(1),options);
    const after=new Float32Array(3);
    copy.copyTo(after,{planeIndex:1,format:'f32-planar'});
    const errors=[];
    try{data.clone();}catch(e){errors.push(e.name);}
    try{copy.copyTo(after,{planeIndex:3});}catch(e){errors.push(e instanceof RangeError);}
    return [failure,bytes.length,data.format,data.timestamp,original instanceof AudioData,
      packet[1]===original,[...result],[...after],errors];
  })).toEqual(['DataCloneError',0,null,-1,true,true,[23,0,128,0,64,23],[1,0,-0.5],['InvalidStateError',true]]);
},30000);

test('encoded chunks cross a dedicated worker as branded, non-transferable byte snapshots',async()=>{
  expect(await check(async()=>{
    const data=Uint8Array.of(4,5,6,7);
    const audio=new EncodedAudioChunk({timestamp:12,data:data.subarray(1,3),type:'key'});
    const video=new EncodedVideoChunk({timestamp:-5,duration:25,data,type:'delta',transfer:[data.buffer]});
    let failure;
    try{structuredClone(video,{transfer:[video]});}catch(e){failure=e.name;}
    const worker=new Worker(URL.createObjectURL(new Blob([`
      onmessage=({data:[a,v]})=>{
        const out=new Uint8Array(4);a.copyTo(out.subarray(1));
        postMessage([a instanceof EncodedAudioChunk,v instanceof EncodedVideoChunk,[...out],v]);
      };
    `],{type:'text/javascript'})));
    const received=new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message));});
    worker.postMessage([audio,video]);
    const [a,v,bytes,copy]=await received;
    worker.terminate();
    const out=new Uint8Array(4);copy.copyTo(out);
    return [failure,data.length,a,v,bytes,copy.type,copy.duration,copy.timestamp,[...out]];
  })).toEqual(['DataCloneError',0,true,true,[0,5,6,0],'delta',25,-5,[4,5,6,7]]);
},30000);

test('WebCodecs objects sent across agent clusters dispatch messageerror',async()=>{
  const host=new RendererHost({timeout:25000,fetch:async()=>new Response(`<!doctype html><script>
    onmessage=e=>e.source.postMessage('unexpected','*');
    onmessageerror=e=>e.source.postMessage([e.type,e.data,e.origin],'*');
  </script>`,{headers:{'Content-Type':'text/html'}})});
  try{
    await host.call('loadDocument',{url:'https://a.clone.test/',source:'<!doctype html><body>'});
    let result=await host.call('evaluate',`globalThis.received=(async()=>{
      const frame=document.createElement('iframe');
      frame.src='https://different.test/';
      const ready=new Promise(r=>frame.onload=r);document.body.append(frame);await ready;
      const values=[];
      const data=Uint8Array.of(16,32,64,255);
      for(const media of [new EncodedVideoChunk({type:'key',timestamp:4,data}),
        new VideoFrame(data,{format:'RGBA',timestamp:0,codedWidth:1,codedHeight:1})]){
        const message=new Promise(resolve=>onmessage=e=>resolve(e.data));
        frame.contentWindow.postMessage(media,'*');
        values.push(await message);
      }
      return values;
    })()`);
    // A fresh cross-site renderer may outlast one evaluation. Await the same delivery.
    for(let i=0;i<2&&result===undefined;i++)result=await host.call('evaluate','received');
    expect(result).toEqual(Array(2).fill(['messageerror',null,'https://a.clone.test']));
  }finally{host.close();}
},30000);

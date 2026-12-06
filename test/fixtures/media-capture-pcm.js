import assert from 'node:assert/strict';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

const outputs=[], mode=process.argv[2]??'file';
const renderer=await createPageRenderer({
  fetchResource:async()=>{
    assert.equal(mode,'file','MediaSource playback must consume appended bytes');
    return {ok:true,body:new Uint8Array([1]),contentType:'audio/mp4'};
  },
  videoDecoder:{
    probe:async()=>({duration:20,audio:{sampleRate:8000,channels:1}}),
    decodeAudio:async()=>({sampleRate:8000,channels:1,nextSamples:()=>new Float32Array(256).fill(.5),close(){}}),
  },
  audio:{
    open(options,listener){outputs.push({options,listener,pcm:[]});return outputs.length;},
    write(id,pcm){outputs[id-1].pcm.push(...pcm);}, close(){return 0;}, finish(){},
  },
});
try {
  renderer.setScripting('host');
  await renderer.loadDocument({url:'https://capture.test/',contentType:'text/html',source:'<audio muted></audio>'});
  await renderer.whenLoaded();
  await renderer.evaluate('globalThis.el=document.querySelector("audio");el.muted=true');
  if (mode==='file') await renderer.evaluate('el.src="audio.mp4"');
  else if (mode==='blobObject') {
    await renderer.evaluate(`globalThis.mediaBlob=new Blob([new Uint8Array([1])],{type:'audio/mp4'});
      mediaBlob.arrayBuffer=()=>{throw Error('unexpected script callback')};
      el.srcObject=mediaBlob;
      try { el.srcObject=Object.create(MediaStream.prototype); } catch (e) { globalThis.badType=e.name; }`);
    assert.equal(await renderer.evaluate('el.srcObject===mediaBlob && badType==="TypeError"'),true);
  } else {
    await renderer.evaluate(`globalThis.ms=new MediaSource();
      ${mode==='srcObject'?'el.srcObject=ms':'el.src=URL.createObjectURL(ms)'};
      const buffer=ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
      const bytes=new Uint8Array(1024);new DataView(bytes.buffer).setUint32(0,1024);
      bytes.set([109,100,97,116],4);buffer.appendBuffer(bytes);`);
  }
  await renderer.evaluate('el.play()');
  const output=outputs[0];
  output.listener({event:'request',bytes:1024});
  assert.ok(output.pcm.length && output.pcm.every(x=>x===0));
  await renderer.evaluate(`globalThis.ctx=new AudioContext({sampleRate:8000});
    globalThis.source=ctx.createMediaStreamSource(el.captureStream());source.connect(ctx.destination)`);
  const graph=outputs.find(o=>o.options.name==='Web Audio');
  graph.listener({event:'request',bytes:512});
  assert.equal(graph.pcm.length,512);
  const pcm=new DataView(Uint8Array.from(graph.pcm).buffer);
  for(let offset=0;offset<pcm.byteLength;offset+=2)
    assert.equal(pcm.getInt16(offset,true),16384,'both channels retain the original 0.5 amplitude');
  await renderer.evaluate('source.mediaStream.getAudioTracks()[0].enabled=false');
  graph.pcm.length=0;
  graph.listener({event:'request',bytes:512});
  assert.ok(graph.pcm.length && graph.pcm.every(x=>x===0),'disabled track contributes silence');
} finally {renderer.dispose();}

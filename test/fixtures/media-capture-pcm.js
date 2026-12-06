import assert from 'node:assert/strict';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

const outputs=[];
const renderer=await createPageRenderer({
  fetchResource:async()=>({ok:true,body:new Uint8Array([1]),contentType:'audio/mp4'}),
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
  await renderer.loadDocument({url:'https://capture.test/',contentType:'text/html',source:'<audio muted src="audio.mp4"></audio>'});
  await renderer.whenLoaded();
  await renderer.evaluate('globalThis.el=document.querySelector("audio");el.muted=true;el.play()');
  const output=outputs[0];
  output.listener({event:'request',bytes:1024});
  assert.ok(output.pcm.length && output.pcm.every(x=>x===0));
  await renderer.evaluate(`globalThis.ctx=new AudioContext({sampleRate:8000});
    globalThis.source=ctx.createMediaStreamSource(el.captureStream());source.connect(ctx.destination)`);
  const graph=outputs.find(o=>o.options.name==='Web Audio');
  graph.listener({event:'request',bytes:512});
  assert.ok(graph.pcm.some(x=>x!==0),'captured PCM survives element mute');
  await renderer.evaluate('source.mediaStream.getAudioTracks()[0].enabled=false');
  graph.pcm.length=0;
  graph.listener({event:'request',bytes:512});
  assert.ok(graph.pcm.length && graph.pcm.every(x=>x===0),'disabled track contributes silence');
} finally {renderer.dispose();}

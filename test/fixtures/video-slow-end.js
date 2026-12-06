import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';
let decoded=0, decoders=0;const errors=[];
const renderer=await createPageRenderer({
 fetchResource:async url=>({url:url.endsWith('/redirect.mp4')?'https://other.test/movie.mp4':url,ok:true,contentType:'video/mp4',body:new Uint8Array([1])}),
 reportError:e=>errors.push(String(e)),
 videoDecoder:{
  probe:async()=>({duration:.12,video:{width:2,height:2,fpsNum:100,fpsDen:1}}),
  decode:async()=>{decoders++;let index=0;return {width:2,height:2,fps:100,
   seek(){index=0},close(){},nextFrame(width=2,height=2){
    if(index===12)return null;
    const end=performance.now()+25;while(performance.now()<end){}
    index++;decoded=index;const pixels=new Uint8Array(width*height*4);
    for(let i=0;i<pixels.length;i+=4){pixels[i]=index*20;pixels[i+3]=255}return pixels;
   }}},
 },
});
try{
 renderer.setScripting('host');
 await renderer.loadDocument({url:'https://slow-video.test/',contentType:'text/html',source:'<video id="v" src="slow.mp4" controls></video>'});
 await renderer.evaluate(`globalThis.v=document.querySelector("video");
 globalThis.positions=[];globalThis.capturedFrame=null;const stream=v.captureStream();
 globalThis.captureEndEvents=[];
 stream.onremovetrack=event=>captureEndEvents.push([event.track.kind,event.track.readyState,
   stream.active,stream.getTracks().length,v.ended,event.isTrusted]);
 globalThis.receiver=document.createElement('video');document.body.append(receiver);
 globalThis.cueEvents=[];globalThis.track=receiver.addTextTrack('metadata');
 const cue=new VTTCue(.01,10,'receiver');cue.onenter=()=>cueEvents.push('enter');
 track.addCue(cue);track.oncuechange=()=>cueEvents.push('change');
 globalThis.progress=[];receiver.addEventListener('timeupdate',()=>progress.push(receiver.currentTime));
 globalThis.starts=0;receiver.addEventListener('playing',()=>starts++);
 receiver.srcObject=stream;receiver.play();globalThis.received=[];
 v.addEventListener('timeupdate',()=>{
  if(v.ended)return;
  const c=document.createElement('canvas');c.width=c.height=2;
  const x=c.getContext('2d');x.drawImage(v,0,0,2,2);
  const red=x.getImageData(0,0,1,1).data[0];
  positions.push([v.currentTime,red]);
  if(receiver.readyState>=2){x.clearRect(0,0,2,2);x.drawImage(receiver,0,0,2,2);
   received.push([red,x.getImageData(0,0,1,1).data[0]]);
   if(received.length===1){globalThis.atPause=receiver.currentTime;
    globalThis.beforeResume=receiver.getVideoPlaybackQuality().totalVideoFrames;
    receiver.pause();receiver.play();
    globalThis.afterResume=receiver.getVideoPlaybackQuality().totalVideoFrames;}
  }
  const track=stream.getVideoTracks()[0];
  if(red && track && !track.muted && capturedFrame===null){
   capturedFrame='pending';
   const grab=new ImageCapture(track.clone());
   grab.grabFrame().then(bitmap=>{
    const cx=document.createElement('canvas').getContext('2d');
    cx.drawImage(bitmap,0,0);capturedFrame=[red,cx.getImageData(0,0,1,1).data[0],bitmap.width,bitmap.height];
    bitmap.close();
   });
  }
 });v.play()`);
 for(let i=0;i<100&&!await renderer.evaluate('v.ended');i++)await Bun.sleep(10);
 assert.equal(await renderer.evaluate('v.ended'),true);
 for(let i=0;i<100&&!await renderer.evaluate('captureEndEvents.length');i++)await Bun.sleep(10);
 assert.deepEqual(await renderer.evaluate('captureEndEvents'),[['video','ended',false,0,true,true]]);
 assert.equal(decoded,12,'ended must wait for all frames of a slow silent decoder');
 assert.ok(await renderer.evaluate('receiver.currentTime > atPause && atPause >= 0'),'receiver clock advances after resume');
 assert.equal(await renderer.evaluate('starts'),2,'playing fires again on resume');
 assert.deepEqual(await renderer.evaluate('cueEvents'),['enter','change']);
 assert.equal(await renderer.evaluate('track.activeCues[0].text'),'receiver');
 const progress=await renderer.evaluate('progress');
 assert.ok(progress.length>=2 && progress.at(-1)>0,'live receiver publishes progress during frame delivery');
 assert.equal(new Set(progress.map(t=>Math.floor(t*4))).size,progress.length,'progress is coalesced across frames');
 assert.ok(await renderer.evaluate('beforeResume > 0 && afterResume === beforeResume'),
  'resuming on the same captured image must preserve the receiver frame count');
 assert.ok(await renderer.evaluate('receiver.getVideoPlaybackQuality().totalVideoFrames > afterResume'),
  'later captured frames must advance receiver quality counters');
 const pairs=await renderer.evaluate('received');
 const finalReceiver=await renderer.evaluate(`(()=>{const x=document.createElement('canvas').getContext('2d');
  x.drawImage(receiver,0,0);return x.getImageData(0,0,1,1).data[0]})()`);
 assert.equal(finalReceiver,240);
 assert.ok(pairs.some(([_,red])=>red>0 && red<finalReceiver),'receiver must present an earlier frame too');
 for(const [source,sink] of pairs)assert.equal(sink,source);
 assert.equal(decoders,1,'receiving captured frames must not open a second decoder');
 const last=await renderer.evaluate(`(()=>{const c=document.createElement('canvas');c.width=c.height=2;const x=c.getContext('2d');x.drawImage(v,0,0,2,2);return x.getImageData(0,0,1,1).data[0]})()`);
 const sample=await renderer.evaluate('capturedFrame');
 assert.ok(Array.isArray(sample) && sample[0]>0);
 assert.deepEqual(sample,[sample[0],sample[0],2,2]);
 assert.equal(last,240,'the actual final frame must be retained at ended');
 const positions=await renderer.evaluate('positions');
 assert.ok(positions.length>0,'playback must report progress');
 for(const [time,red] of positions)assert.ok(time<=(red/20-1)/100+1e-6,
  `progress ${time} must not lead displayed frame ${red}`);
 await renderer.evaluate(`v=v.cloneNode();document.body.append(v);v.src='redirect.mp4';
  globalThis.blockedFrame=null;const redirected=v.captureStream();
  v.addEventListener('timeupdate',()=>{
    const t=redirected.getVideoTracks()[0];
    if(t && blockedFrame===null){blockedFrame='pending';new ImageCapture(t).grabFrame()
      .then(()=>{blockedFrame='readable'},e=>{blockedFrame=[t.muted,e.name]});}
  });v.play()`);
 for(let i=0;i<100&&!await renderer.evaluate('v.ended');i++)await Bun.sleep(10);
 assert.equal(await renderer.evaluate('v.ended'),true);
 assert.deepEqual(await renderer.evaluate('blockedFrame'),[true,'UnknownError']);
 const readback=await renderer.evaluate(`(()=>{
   const x=document.createElement('canvas').getContext('2d');x.drawImage(v,0,0);
   try{x.getImageData(0,0,1,1);return 'readable'}catch(e){return e.name}
 })()`);
 assert.equal(readback,'SecurityError','cross-origin response must taint a canvas even with a same-origin src');
 assert.deepEqual(errors,[]);
 process.stdout.write('slow video end integration passed\n');
}finally{renderer.dispose()}

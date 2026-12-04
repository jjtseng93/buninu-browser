// A controlled audio drain runs the final media tick and ended in one task.
// No wall-clock playback, audio server or decoder binary is involved.
import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

const outputs=[],errors=[];
const durationTail=process.argv[2]==='tail';
const cues=durationTail?[[1.6,1.9,'tail']]:[[.3,1.3,'short'],[1.5,2,'tail']];
const renderer=await createPageRenderer({
 fetchResource:async()=>({ok:true,contentType:'audio/mpeg',body:new Uint8Array([1])}),
 reportError:error=>errors.push(String(error)),
 videoDecoder:{
  probe:async()=>({duration:2,audio:{sampleRate:1000}}),
  decodeAudio:async()=>{let sent=false;return {sampleRate:1000,channels:1,close(){},nextSamples(){if(sent)return null;sent=true;return new Float32Array(durationTail?1500:2000);}};},
 },
 audio:{
  open(options,listener){outputs.push(listener);return outputs.length;},write(){},close(){return 0;},
  finish(id){outputs[id-1]({event:'ended'});},
 },
});
try{
 renderer.setScripting('host');
 await renderer.loadDocument({url:'https://text-track-ended.test/',contentType:'text/html',source:'<audio id="sound" src="tone.mp3"></audio>'});
 await renderer.whenLoaded();
 await renderer.evaluate(`globalThis.media=document.querySelector('audio');globalThis.events=[];
   globalThis.track=media.addTextTrack('metadata');
   for(const [start,end,id] of ${JSON.stringify(cues)}){
     const cue=new VTTCue(start,end,id);cue.pauseOnExit=true;
     cue.onenter=()=>events.push('enter '+id);cue.onexit=()=>events.push('exit '+id);track.addCue(cue);
   }
   track.oncuechange=()=>events.push('change');media.play()`);
 assert.equal(outputs.length,1);
 if(durationTail){
  // A real stream callback ends at 1.5s; endMedia then reaches the container's
  // 2s duration. Cues in that tail must still advance, even with checkpoints.
  outputs[0]({event:'request',bytes:5000});
 }else{
  // Keep the drain inside one page task so nested event dispatch does not run
  // a microtask checkpoint between its last tick and the ended notification.
  globalThis.drainAudio=()=>outputs[0]({event:'request',bytes:5000});
  await renderer.evaluate('drainAudio()');
 }
 assert.equal(await renderer.evaluate('media.ended'),true,JSON.stringify(await renderer.evaluate('({time:media.currentTime,paused:media.paused,events})')));
 assert.equal(await renderer.evaluate('media.currentTime'),2);
 assert.deepEqual(await renderer.evaluate('events'),[...cues.flatMap(([, ,id])=>['enter '+id,'exit '+id]),'change']);
 assert.equal(await renderer.evaluate('track.activeCues.length'),0);
 assert.deepEqual(errors,[]);
 process.stdout.write(JSON.stringify({pass:true})+'\n');
}finally{renderer.dispose();}

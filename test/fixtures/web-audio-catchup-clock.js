// Isolated subprocess: an explicit clock models page-task stalls without
// making correctness depend on when the OS schedules a busy-loop timer.
const {createWebAudioScope}=await import(process.argv[2]??new URL('../../lib/audio/web-audio.js',import.meta.url).href);
const originals={performance:globalThis.performance,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
let now=0,next=0,listener,context;
const timers=new Map(),packets=[],delays=[];
globalThis.performance={now:()=>now};
globalThis.setTimeout=(fn,delay=0)=>{delays.push(delay);const id=++next;timers.set(id,fn);return id;};
globalThis.clearTimeout=id=>timers.delete(id);
const scope=createWebAudioScope({realtime:true,audio:{
 open(_options,fn){listener=fn;return 1;},
 write(_id,bytes){packets.push({at:now,frames:bytes.byteLength/4,clock:context.currentTime,audible:new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2).some(x=>x!==0)});},
 close(){},
}});
try{
 context=new scope.api.AudioContext({sampleRate:8000});const oscillator=context.createOscillator();oscillator.connect(context.destination);oscillator.start();
 listener({event:'request',bytes:8000*2*4});
 const queued=[];
 for(const gap of [140,140,140,140,140,500]){
  now+=gap;queued.push(timers.size);
  const [id,fn]=timers.entries().next().value;timers.delete(id);fn();
 }
 const outstanding=16000-packets.reduce((n,p)=>n+p.frames,0);
 // A checkpoint may flush the queued timer, but still only one bounded batch.
 const beforeCheckpoint=packets.length;listener({event:'request',bytes:0,checkpoint:true});
 const checkpoint={writes:packets.length-beforeCheckpoint,timers:timers.size};
 const beforeClose=packets.length;scope.dispose();
 console.log(JSON.stringify({packets,queued,delays,outstanding,checkpoint,closedTimers:timers.size,closeWrites:packets.length-beforeClose}));
}finally{scope.dispose();Object.assign(globalThis,originals);}

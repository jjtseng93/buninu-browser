const {createWebAudioScope}=await import(process.argv[2]);

function fixture() {
  let listener;
  const scope=createWebAudioScope({realtime:false,audio:{
    open(options,receive){listener=receive;return 1;},write(){},close(){},
  }});
  const context=new scope.api.AudioContext({sampleRate:8000});
  return {
    make(){
      const source=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain();
      filter.type='lowpass';filter.frequency.value=100;filter.Q.value=10;
      const buffer=context.createBuffer(1,1,8000);buffer.getChannelData(0)[0]=1;source.buffer=buffer;
      source.connect(filter).connect(gain).connect(context.destination);source.start();
      return [new WeakRef(source),new WeakRef(filter),new WeakRef(gain)];
    },
    pull(frames){listener({event:'request',bytes:frames*4});},
    state(){return context.state;},dispose:scope.dispose,
  };
}
const f=fixture(),references=f.make();
try {
  f.pull(128);await Bun.sleep(5);f.pull(128);f.pull(8000);
  // Stop rendering completely, but leave the live context reachable. Empty
  // timer callbacks keep graph objects out of the collection/observation job.
  for(let i=0;i<4;i++){await new Promise(resolve=>setTimeout(resolve,0));Bun.gc(true);}
  console.log(JSON.stringify({state:f.state(),collected:references.map(ref=>ref.deref()===undefined)}));
} finally {f.dispose();}

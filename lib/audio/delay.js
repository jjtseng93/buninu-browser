import {mixChannels} from './channel-mix.js';

// Store only the blocks that contain an input. A large maximum delay with a
// short signal should neither allocate a full ring up front nor erase earlier
// channel layouts when the input becomes silent.
export function writeDelay(n,frame,quantum,input,silence) {
  const history=n.history;
  for(const [start,block] of history){
    // Keep recent blocks within a 128 MiB working set even at high sample rates.
    if(start+quantum>frame-Math.max(n.feedback?quantum:0,n.maxFrames)&&
        n.stored+(input===silence?0:input.length)<=32*1024*1024)break;
    history.delete(start);
    n.stored-=block.length;
  }
  if(input!==silence){
    history.set(frame,input);
    n.stored+=input.length;
  }
  return history.size>0;
}

export function readDelay(n,frame,quantum,rate,delay,silence) {
  const history=n.history;
  if(!history.size)return silence;
  const position=i=>frame+i-Math.max(n.feedback?quantum:0,Math.min(n.maxFrames,delay[i]*rate));
  const blockAt=f=>Math.floor(f/quantum)*quantum;
  // The output channel count follows the blocks being read, not the
  // channels currently being written into the delay line.
  let count=0;
  for(let i=0;i<quantum;i++){
    const t=position(i),a=blockAt(t);
    count=Math.max(count,history.get(a)?.length??0);
    if(t>a+quantum-1)count=Math.max(count,history.get(a+quantum)?.length??0);
  }
  if(!count)return silence;
  const output=new Float32Array(count);
  let converted;
  function read(start){
    const data=history.get(start);
    if(!data||data.length===count)return data;
    let mixed=converted?.get(data);
    if(!mixed){
      mixed=new Float32Array(count);
      mixChannels(mixed,data,quantum,n.channelInterpretation);
      (converted??=new Map()).set(data,mixed);
    }
    return mixed;
  }
  for(let i=0;i<quantum;i++){
    const t=position(i),start=blockAt(t),index=Math.floor(t),mix=t-index;
    const j=index-start,next=(j+1)%quantum;
    const a=read(start),b=next? a : read(start+quantum);
    for(let c=0;c<count;c+=quantum){
      const from=a?.[c+j]??0;
      output[i+c]=mix===0?from:from+((b?.[c+next]??0)-from)*mix;
    }
  }
  return output;
}

// Accumulate one planar Web Audio input into a port. Non-standard speaker
// layouts follow the same channel-index rule as discrete connections.
export function mixChannels(dest,source,size,interpretation='speakers',offset=0,count=dest.length/size) {
  const channels=source.length/size;
  if(channels===count||interpretation==='discrete'||
      ![1,2,4,6].includes(channels)||![1,2,4,6].includes(count)) {
    const length=Math.min(source.length,count*size);
    for(let i=0;i<length;i++) dest[offset+i]+=source[i];
    return;
  }
  if(channels===1&&count!==6){
    for(let i=0;i<size;i++){
      dest[offset+i]+=source[i];
      dest[offset+size+i]+=source[i];
    }
    return;
  }
  if(channels<count){
    for(let c=0;c<channels;c++){
      const at=offset+size*(channels===1?2:c<2?c:c+2),from=c*size;
      for(let i=0;i<size;i++)dest[at+i]+=source[from+i];
    }
    return;
  }
  for(let i=0;i<size;i++){
    const frame=offset+i,l=source[i],r=source[size+i];
    if(channels===2) dest[frame]+=(l+r)*0.5;
    else if(channels===4) {
      const sl=source[2*size+i],sr=source[3*size+i];
      if(count===1)dest[frame]+=(l+r+sl+sr)*0.25;
      else {
        dest[frame]+=(l+sl)*0.5;
        dest[frame+size]+=(r+sr)*0.5;
      }
    }else{
      const center=source[2*size+i],sl=source[4*size+i],sr=source[5*size+i];
      if(count===1)dest[frame]+=Math.SQRT1_2*(l+r)+center+0.5*(sl+sr);
      else if(count===2){
        dest[frame]+=l+Math.SQRT1_2*(center+sl);
        dest[frame+size]+=r+Math.SQRT1_2*(center+sr);
      }else{
        dest[frame]+=l+Math.SQRT1_2*center;
        dest[frame+size]+=r+Math.SQRT1_2*center;
        dest[frame+2*size]+=sl;
        dest[frame+3*size]+=sr;
      }
    }
  }
}

// The controller supplies mono s16le at 48 kHz. A bounded ring lets Web Audio
// and each recorder read at their own rate. Readers start at the live edge.
const rate=48000;
function microphoneBuffer() {
  const samples=new Float32Array(rate);
  let end=0;
  return {
    append(bytes) {
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      for (let i=0;i+1<bytes.length;i+=2)
        samples[end++%samples.length]=view.getInt16(i,true)/32768;
    },
    reader() {
      let at=end;
      const read=(outputRate,frames)=>{
        if (at>=end) return null;
        if (at<end-samples.length) at=end-samples.length;
        const out=new Float32Array(frames),step=rate/outputRate;
        for (let i=0;i<frames && at<end;i++,at+=step)
          out[i]=samples[Math.floor(at)%samples.length];
        return out;
      };
      read.discard=()=>{at=end;};
      read.available=()=>Math.max(0,Math.min(samples.length,Math.floor(end-at)));
      return read;
    },
    clear(){samples.fill(0);end=0;},
  };
}

export function createMicrophoneInput(send) {
  let session, next=0, disposed=false;
  function stop(current,notify=true) {
    if (session!==current) return;
    session=null;
    current.buffer.clear();
    current.ready.reject(new Error('Microphone unavailable'));
    if (notify) send({op:'microphone',action:'close',id:current.id});
    for (const end of [...current.listeners]) end();
    current.listeners.clear();
  }
  function release(current) {
    if (current.pending===0 && !current.listeners.size) stop(current);
  }
  return {
    async acquire() {
      if (disposed) throw new Error('Document discarded');
      let current=session;
      if (!current) {
        current=session={id:++next,pending:0,ready:Promise.withResolvers(),listeners:new Set(),buffer:microphoneBuffer()};
        if (!send({op:'microphone',action:'open',id:current.id})) stop(current,false);
      }
      current.pending++;
      try {
        await current.ready.promise;
        if (current!==session) throw new Error('Microphone closed');
        return {
          reader:current.buffer.reader,
          listen(end) {
            if (current!==session) throw new Error('Microphone closed');
            current.listeners.add(end);
            return ()=>{current.listeners.delete(end);release(current);};
          },
          release(){current.pending--;release(current);},
        };
      } catch (error) {
        current.pending--;
        release(current);
        throw error;
      }
    },
    receive({action,id,data}) {
      if (!session || session.id!==id) return;
      if (action==='end') return stop(session,false);
      if (action!=='data' || !(data instanceof Uint8Array) || data.byteLength<2) return;
      session.buffer.append(data);
      session.ready.resolve();
      send({op:'microphone',action:'ack',id});
    },
    dispose() {
      disposed=true;
      if (session) stop(session);
    },
  };
}

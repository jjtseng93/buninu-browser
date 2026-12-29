// Controller only. The renderer cannot select a PulseAudio server, source,
// requested format or permission origin. Use a dedicated connection so a
// failed handshake or an unresponsive source can be closed independently.
import {PulseClient} from './pulse-client.js';
import {trustworthyHttpUrl} from '../network/referrer-policy.js';

export function microphoneGrant(value) {
  if (value==null || value==='') return null;
  let url;
  try { url=new URL(value); } catch {}
  if (!url || !trustworthyHttpUrl(url) || url.username || url.password ||
      url.hostname.includes('*') || url.href!==url.origin+'/')
    throw new TypeError('Expected one HTTPS or loopback microphone origin without credentials, path, query or fragment');
  return url.origin;
}

// A single mono input at 48 kHz supplies all the active tracks in a document.
// Limit outstanding data independently of how quickly the renderer processes
// messages. A stalled consumer or device releases the capture connection.
export function microphoneController({port=4713,allowed,send,timeout=5000}) {
  let current;
  function close(notify=true) {
    const record=current;
    if (!record) return;
    current=null;
    clearTimeout(record.timer);
    record.abort.abort();
    if (record.stream) {
      // delete before disconnecting, including on a normal last-track stop
      record.stream.close().finally(()=>record.client.close());
    } else record.client?.close();
    if (notify) send({op:'microphone',action:'end',id:record.id});
  }
  function watchdog(record) {
    clearTimeout(record.timer);
    record.timer=setTimeout(()=>{if (current===record) close();},timeout);
  }
  async function start(record) {
    try {
      const client=await PulseClient.connect({port,signal:record.abort.signal});
      if (current!==record) return client.close();
      record.client=client;
      record.stream=await client.openRecord({
        onData(bytes) {
          if (current!==record || !bytes.length) return;
          if (!allowed() || bytes.length>192000) return close();
          // Drop whole samples under backpressure. A server can split a
          // 16-bit sample across arbitrary record packets.
          if (record.carry!==undefined) {
            const joined=new Uint8Array(bytes.length+1);
            joined[0]=record.carry;
            joined.set(bytes,1);
            bytes=joined;
          }
          record.carry=bytes.length%2 ? bytes.at(-1) : undefined;
          if (bytes.length<2 || record.pending>=4) return;
          record.pending++;
          watchdog(record);
          const data=bytes.length%2 ? bytes.slice(0,-1) : bytes;
          send({op:'microphone',action:'data',id:record.id,data});
        },
        onEnd() { if (current===record) close(); },
      });
    } catch {
      if (current===record) close();
    }
  }
  return {
    get active(){return !!current;},
    close,
    handle({id,action}) {
      if (!Number.isSafeInteger(id) || id<1) return;
      if (action==='open') {
        if (current || !allowed()) return send({op:'microphone',action:'end',id});
        const record=current={id,pending:0,abort:new AbortController()};
        watchdog(record);
        void start(record);
      } else if (current?.id===id) {
        if (action==='close') close(false);
        else if (action==='ack' && current.pending) current.pending--;
      }
    },
  };
}

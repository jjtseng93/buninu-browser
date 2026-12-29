// Streaming WebM uses an unknown-length Segment and finite Clusters. Only
// the first Blob needs the initialization segment; concatenated Blobs form
// one file even when the caller asks for data before the first video frame.
const join = parts => new Uint8Array(Bun.concatArrayBuffers(parts));
const text = value => new TextEncoder().encode(value);
const app = text('buninu-browser');

function number(value, width = Math.max(1, Math.ceil(Math.log2(value+1)/8))) {
  const bytes = new Uint8Array(width);
  for (let i=width-1; i>=0; --i) {
    bytes[i] = value & 255;
    value = Math.floor(value/256);
  }
  return bytes;
}
function element(id, ...payload) {
  const length = payload.reduce((size, entry) => size+entry.length, 0);
  let width = 1;
  while (length >= 2**(width*7)-1) width++;
  return join([number(id),number(2**(width*7)+length,width),...payload]);
}
const uint = (id,value) => element(id,number(value));
const ns = samples => Math.round(samples*1e9/48000);

function header(video,audio,docType) {
  const tracks = [];
  if (video) tracks.push(element(0xae,
    uint(0xd7,1),uint(0x73c5,1),uint(0x83,1),uint(0x9c,0),
    element(0x86,text('V_VP8')),uint(0x23e383,33333333),
    element(0xe0,uint(0xb0,video.width),uint(0xba,video.height))));
  if (audio) {
    const rate = new Uint8Array(8);
    new DataView(rate.buffer).setFloat64(0,48000);
    tracks.push(element(0xae,uint(0xd7,2),uint(0x73c5,2),uint(0x83,2),uint(0x9c,0),
      element(0x86,text('A_OPUS')),element(0x63a2,audio.head),
      uint(0x56aa,ns(audio.delay)),uint(0x56bb,80000000),
      element(0xe1,element(0xb5,rate),uint(0x9f,audio.head[9]))));
  }
  return join([
    element(0x1a45dfa3,uint(0x4286,1),uint(0x42f7,1),uint(0x42f2,4),uint(0x42f3,8),
      element(0x4282,text(docType)),uint(0x4287,4),uint(0x4285,2)),
    number(0x18538067),new Uint8Array([1,255,255,255,255,255,255,255]),
    element(0x1549a966,uint(0x2ad7b1,1000000),element(0x4d80,app),element(0x5741,app)),
    element(0x1654ae6b,...tracks),
  ]);
}

export function createWebMRecording(video,container='webm') {
  const docType = container === 'webm' ? 'webm' : 'matroska';
  let started = false, opus, blocks = [];
  return {
    videoFrame(data, time) {
      blocks.push({track:1,data,time:Math.round(time)});
    },
    audioFrames(encoded, time, length) {
      const {delay,packets} = encoded;
      let offset = 0;
      for (const {data,samples} of packets) {
        const start = time + offset/48;
        const trim = offset+samples-length-delay;
        // Each encoder flush pads the last packet to a whole frame. Preserve
        // the actual duration and drop repeated priming on later chunks.
        const discard = trim > 0 ? ns(trim) : opus && !offset ? -ns(delay) : 0;
        blocks.push({track:2,data,time:Math.round(start),discard});
        offset += samples;
      }
      opus ??= {head:encoded.head.slice(), delay};
    },
    take() {
      if (!blocks.length) return new Uint8Array();
      const parts = started ? [] : [header(video,opus,docType)];
      started = true;
      blocks.sort((a,b) => a.time-b.time);
      let base, cluster;
      for (const {track,data,time,discard} of blocks) {
        if (!cluster || time-base > 32767) {
          if (cluster) parts.push(element(0x1f43b675,...cluster));
          base = time;
          cluster = [uint(0xe7,base)];
        }
        const block = [new Uint8Array([128|track,(time-base)>>8,(time-base)&255,discard ? 0 : 128]),data];
        cluster.push(discard
          ? element(0xa0,element(0xa1,...block),element(0x75a2,number(discard,8)))
          : element(0xa3,...block));
      }
      parts.push(element(0x1f43b675,...cluster));
      blocks = [];
      return join(parts);
    },
  };
}

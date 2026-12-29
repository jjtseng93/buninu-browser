// Reuse the renderer's own image encoder and the CPU decoder's WASM module.
// VP8 in a lossy WebP is a standalone intra frame. Skip RIFF padding and
// optional VP8X/ALPH chunks, never pass the WebP container to a video decoder.
import {encodeImage} from '../paint/frame.js';
import {gpu as codecs} from '../../vendor/wasmpeg/src/js/index.js';

export async function encodeVP8(pixels, width, height, quality = 80) {
  const bytes = await encodeImage(pixels, width, height, {format:'webp',quality});
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250)
    throw Error('Invalid WebP header');
  for (let p = 12; p + 8 <= bytes.length;) {
    const id = view.getUint32(p), size = view.getUint32(p+4,true);
    p += 8;
    if (size > bytes.length-p) break;
    if (id === 0x56503820 && size >= 10 && !(bytes[p]&1) &&
        bytes[p+3] === 0x9d && bytes[p+4] === 1 && bytes[p+5] === 0x2a)
      return bytes.subarray(p,p+size);
    p += size + (size&1);
  }
  throw Error('No VP8 key frame');
}

// Ogg lacing can split a packet between pages, or pack many on one page.
// Only used on the in-memory output of the bundled encoder.
function oggPackets(bytes) {
  const packets = [];
  let parts = [];
  for (let at = 0; at < bytes.length;) {
    if (at+27 > bytes.length || bytes[at] !== 79 || bytes[at+1] !== 103 ||
        bytes[at+2] !== 103 || bytes[at+3] !== 83) throw Error('Invalid Ogg page');
    const size = bytes[at+26], laces = at+27;
    at = laces+size;
    for (let i = 0; i < size; i++) {
      const n = bytes[laces+i];
      if (at+n > bytes.length) throw Error('Incomplete Ogg packet');
      parts.push(bytes.subarray(at,at+n));
      at += n;
      if (n < 255) {
        packets.push(parts.length === 1 ? parts[0] : new Uint8Array(Bun.concatArrayBuffers(parts)));
        parts = [];
      }
    }
  }
  if (parts.length || packets.length < 3 || packets[0].length !== 19) throw Error('Invalid Opus stream');
  return packets;
}

// RFC 6716 §3.1. Count 48 kHz samples from each packet's TOC. Silence can
// result in many frames per packet even with the same requested bitrate.
function packetSamples(data) {
  const toc = data[0], code = toc&3;
  const frames = code === 0 ? 1 : code === 3 ? data[1]&63 : 2;
  const duration = toc&128 ? 120 << ((toc>>3)&3) :
    (toc&96) === 96 ? 480 << ((toc>>3)&1) : Math.min(2880,480 << ((toc>>3)&3));
  return duration * frames;
}

export function encodeOpus(pcm, channels, bitrate) {
  const encoder = codecs.createAudioEncoder({fmt:'ogg',codec:'opus',sampleRate:48000,channels,
    bitrate:Math.max(6000,Math.min(255000*channels,bitrate || 128000))});
  try {
    encoder.pushPcm(pcm);
    const [head, , ...packets] = oggPackets(encoder.finish());
    const delay = head[10] + 256*head[11];
    return {head,delay,packets:packets.map(data => ({data,samples:packetSamples(data)}))};
  } finally {
    encoder.close();
  }
}

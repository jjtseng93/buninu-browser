// The synchronous MediaRecorder queries examine legacy codec identifiers.
// A new identifier is checked asynchronously after start() so applications
// can also use MediaCapabilities to discover it without a hardware probe.
const legacy = new Set(['vp8','vp9','h264','avc1','av1','av01','hvc1','hev1','avc3','opus','pcm']);

export function recordingType(value, defer = false) {
  if (value === '') return {};
  if (/[\0\r\n]/.test(value)) return null;
  const match = /^\s*(audio|video)\/(webm|x-matroska|matroska)\s*(?:;\s*codecs\s*=\s*(?:"([^"]*)"|([^;"\s]+)))?\s*$/i.exec(value);
  if (!match) return null;
  const type = match[1].toLowerCase(), container = match[2].toLowerCase();
  const list = (match[3] ?? match[4])?.split(',').map(codec => codec.trim().toLowerCase().split('.')[0]);
  if (!list) return {type,container};
  if (list.length > (type === 'audio' ? 1 : 2) || new Set(list).size !== list.length) return null;
  let pending = false;
  for (const codec of list) {
    if (!codec || !/^[a-z0-9_-]+$/.test(codec)) return null;
    if (codec === 'opus' || type === 'video' && codec === 'vp8') continue;
    if (!defer || legacy.has(codec)) return null;
    pending = true;
  }
  return {type,container,pending,audio:list.includes('opus'),video:list.includes('vp8')};
}

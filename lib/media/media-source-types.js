// Family → the token is fully specified only with a profile/level suffix.
const CODEC_FAMILIES = {
  // The bundled CPU FFmpeg has the AV1 demuxer/parser but no software AV1
  // decoder (no libdav1d/libaom). Do not advertise hardware-only decoding.
  avc1: true, avc3: true, hvc1: true, hev1: true, mp4v: true, vp08: true, vp09: true, mp4a: true,
  vp8: false, vp9: false, opus: false, vorbis: false, flac: false, mp3: false,
  "ac-3": false, "ec-3": false, alac: false, dtsc: false, dtse: false, dtsh: false, dtsl: false,
  "1": false, "3": false, "6": false, "7": false,
};
const CONTAINERS = {
  "video/mp4": ["avc1", "avc3", "hvc1", "hev1", "mp4v", "vp09", "vp9", "mp4a", "ac-3", "ec-3", "alac", "flac", "opus", "dtsc", "dtse", "dtsh", "dtsl"],
  "audio/mp4": ["mp4a", "flac", "opus", "ac-3", "ec-3", "alac", "mp3", "dtsc", "dtse", "dtsh", "dtsl"],
  "video/webm": ["vp8", "vp08", "vp9", "vp09", "opus", "vorbis"],
  "audio/webm": ["opus", "vorbis"],
  "audio/mpeg": ["mp3", "mp4a"],
  "audio/aac": ["mp4a"],
  "audio/ogg": ["opus", "vorbis", "flac"],
  "video/ogg": ["opus", "vorbis"],
  "audio/wav": ["1", "3", "6", "7"],
  "audio/wave": ["1", "3", "6", "7"],
  "audio/x-wav": ["1", "3", "6", "7"],
  "audio/flac": ["flac"],
};

/** Demuxer name for a MIME type, when the URL itself has no extension. */
export function containerFormat(mime) {
  const base = String(mime ?? "").split(";")[0].trim().toLowerCase();
  if (base === "video/mp4" || base === "audio/mp4") return "mp4";
  if (base === "audio/aac") return "aac";
  if (base === "video/webm" || base === "audio/webm") return "webm";
  if (base === "video/ogg" || base === "audio/ogg") return "ogg";
  if (base === "audio/mpeg" || base === "audio/mp3") return "mp3";
  if (base === "audio/wav" || base === "audio/wave" || base === "audio/x-wav") return "wav";
  if (base === "audio/flac") return "flac";
  return undefined;
}

function parseMime(type) {
  const raw = String(type ?? "").trim().toLowerCase();
  if (!raw || /[\u0000\r\n]/.test(raw)) return null;
  const parts = raw.split(";").map((part) => part.trim()).filter(Boolean);
  const base = parts[0];
  if (!/^(video|audio)\/[a-z0-9.+-]+$/.test(base)) return null;
  let codecs = null;
  for (const part of parts.slice(1)) {
    const match = part.match(/^codecs\s*=\s*"?([^"]+)"?$/);
    if (match) codecs = match[1].split(",").map((token) => token.trim()).filter(Boolean);
  }
  return { base, codecs };
}

function codecKnown(token, families) {
  const name = token.split(".")[0];
  if (!Object.hasOwn(CODEC_FAMILIES, name)) return false;
  if (!families.includes(name)) return false;
  return true;
}

function codecFullySpecified(token) {
  const name = token.split(".")[0];
  if (!Object.hasOwn(CODEC_FAMILIES, name)) return false;
  if (CODEC_FAMILIES[name]) return token.includes(".");
  return true;
}

/**
 * @param {string} type
 * @param {{ requireCodecs?: boolean }} [options]
 */
export function mimeSupported(type, { requireCodecs = false } = {}) {
  const parsed = parseMime(type);
  if (!parsed || !Object.hasOwn(CONTAINERS, parsed.base)) return false;
  const families = CONTAINERS[parsed.base];
  if (!parsed.codecs || !parsed.codecs.length) return !requireCodecs;
  const check = requireCodecs ? codecFullySpecified : (token) => codecKnown(token, families);
  if (requireCodecs && parsed.codecs.some((token) => !codecKnown(token, families))) return false;
  return parsed.codecs.every((token) => check(token));
}

/**
 * Media Source Extensions, enough for a page to append one container at a
 * time and play it while later segments are still arriving.
 *
 * The event order follows the Media Source spec: appendBuffer returns with
 * updating set, and a later task runs updatestart, the append, then update
 * and updateend. sourceopen fires when an element attaches, not at
 * construction. remove() and abort() retain original fragment history for
 * decoder reopens and backward seeks. MP4 initialization changes have
 * separate snapshots selected by media time, so configurations do not mix.
 *
 * Codec claims stay inside what this build can demux and decode. Types the
 * engine cannot play are rejected so a page picks another one.
 */
import { createBytePipe } from "../media/byte-pipe.js";
import {types} from 'node:util';
import {isNativeBlob} from './blob.js';
import { createSourceSnapshots } from "../media/source-snapshots.js";
import { createWebMAudioSnapshots } from "../media/webm-snapshots.js";
import { createWebMStream, ebmlHeader } from "../media/webm-stream.js";
import { engineGlobal } from "./engine-globals.js";

const mediaSources = new WeakSet();
const BUFFER_BRAND = Symbol("SourceBuffer");
/** One page cannot grow the concatenated snapshot without bound. */
const APPEND_QUOTA = 256 * 1024 * 1024;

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

function copyBytes(data) {
  if (types.isArrayBuffer(data)) return new Uint8Array(data).slice();
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  throw new TypeError("The provided value is not of type ArrayBuffer or ArrayBufferView.");
}

function uint32(bytes, offset) {
  return offset + 4 <= bytes.byteLength
    ? new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
    : null;
}

/** Reads an EBML variable-size integer. IDs retain their marker; sizes do not. */
function ebmlVint(bytes, offset, id = false) {
  const first = bytes[offset];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || offset + length > bytes.byteLength) return null;
  let value = id ? first : first & ((1 << (8 - length)) - 1);
  for (let index = 1; index < length; index++) value = value * 256 + bytes[offset + index];
  return { value, length };
}

function ebmlUint(bytes, offset, length) {
  if (length < 1 || length > 6 || offset + length > bytes.byteLength) return null;
  let value = 0;
  for (let index = 0; index < length; index++) value = value * 256 + bytes[offset + index];
  return value;
}

/** Actual buffered end of WebM clusters (nanosecond TimecodeScale, millisecond default). */
function inspectWebMAppend(bytes, state, clusterOrigin = null) {
  let latest = null;
  let first = null;
  const tracks = new Map();
  const inspectCluster = (from, limit, origin = 0) => {
    let clusterTime = origin;
    const visit = (start, stop) => {
      for (let cursor = start; cursor < stop;) {
        const element = ebmlHeader(bytes, cursor);
        if (!element) break;
        const data = cursor + element.length, end = Math.min(stop, data + element.size);
        if (element.id === 0xe7) {
          clusterTime = ebmlUint(bytes, data, element.size) ?? clusterTime;
          latest = Math.max(latest ?? 0, clusterTime);
        } else if (element.id === 0xa0) visit(data, end); // BlockGroup
        else if (element.id === 0xa3 || element.id === 0xa1) {
          const track = ebmlVint(bytes, data);
          const timeAt = track ? data + track.length : end;
          if (timeAt + 2 <= end) {
            let relative = (bytes[timeAt] << 8) | bytes[timeAt + 1];
            if (relative & 0x8000) relative -= 0x10000;
            first = Math.min(first ?? clusterTime + relative, clusterTime + relative);
            // Opus packets are normally 20 ms; include the final packet.
            latest = Math.max(latest ?? 0, clusterTime + relative + 20);
            const range = tracks.get(track.value);
            tracks.set(track.value, [Math.min(range?.[0] ?? Infinity, clusterTime + relative),
              Math.max(range?.[1] ?? 0, clusterTime + relative + 20)]);
          }
        }
        cursor = end;
      }
    };
    visit(from, limit);
  };
  const visit = (from, limit) => {
    for (let offset = from; offset < limit;) {
      const element = ebmlHeader(bytes, offset);
      if (!element) break;
      const data = offset + element.length, end = Math.min(limit, data + element.size);
      if (element.id === 0x18538067 || element.id === 0x1549a966) visit(data, end);
      else if (element.id === 0x2ad7b1) state.scale = ebmlUint(bytes, data, element.size) || state.scale;
      else if (element.id === 0x1f43b675) inspectCluster(data, end);
      offset = end;
    }
  };
  if (clusterOrigin != null) inspectCluster(0, bytes.length, clusterOrigin);
  else visit(0, bytes.length);
  const scale = state.scale || 1_000_000;
  state.appendTracks = new Map([...tracks].map(([track, [start, end]]) => [track, [start * scale / 1e9, end * scale / 1e9]]));
  state.appendStart = first == null ? null : first * scale / 1e9;
  return latest == null ? null : latest * scale / 1e9;
}

// Segment times from different appends may differ by rounding.
const COVER_TOLERANCE = 0.002;

/** Whether the merged ranges in `covered` hold all of [start, end]. */
function covers(covered, start, end) {
  return covered.some(([from, to]) => from <= start + COVER_TOLERANCE && end <= to + COVER_TOLERANCE);
}

/** Adds [start, end] to the sorted, merged ranges in `covered`. */
function addCovered(covered, start, end) {
  covered.push([start, end]);
  covered.sort((left, right) => left[0] - right[0]);
  for (let index = covered.length - 1; index > 0; index--) {
    const [from, to] = covered[index];
    const previous = covered[index - 1];
    if (from <= previous[1] + COVER_TOLERANCE) {
      previous[1] = Math.max(previous[1], to);
      covered.splice(index, 1);
    }
  }
}

/** Visits ISO BMFF boxes, including the containers needed by fragmented MP4. */
function mp4Boxes(bytes, start, end, visit) {
  for (let offset = start; offset + 8 <= end;) {
    let size = uint32(bytes, offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) return;
      const high = uint32(bytes, offset + 8);
      const low = uint32(bytes, offset + 12);
      if (high == null || low == null || high > 0x1fffff) return;
      size = high * 0x100000000 + low;
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (!Number.isFinite(size) || size < header || offset + size > end) return;
    const data = offset + header;
    const boxEnd = offset + size;
    visit(type, data, boxEnd);
    if (["moov", "trak", "mdia", "mvex", "moof", "traf"].includes(type)) {
      mp4Boxes(bytes, data, boxEnd, visit);
    }
    offset = boxEnd;
  }
}

/** Updates one SourceBuffer's media time from an init or fMP4 media segment. */
function inspectMp4Append(bytes, state) {
  let decodeTime = null;
  let earliest = null, latest = null, track = null, scale = state.timescale;
  let movieScale = 0, movieTicks = 0, fragmentTicks = 0;
  state.initDuration = null;
  function finishFragment() {
    if (!(scale > 0) || decodeTime == null || fragmentDuration <= 0) return;
    earliest = Math.min(earliest ?? Infinity, decodeTime / scale);
    latest = Math.max(latest ?? 0, (decodeTime + fragmentDuration) / scale);
  }
  state.appendHasHeader = false;
  let fragmentDuration = 0;
  let fragmentDefault = 0;
  mp4Boxes(bytes, 0, bytes.byteLength, (type, data, end) => {
    if (type === "mdat" || type === "moof") state.hasMediaSegment = true;
    if (type === "moov") {
      state.hasMovie = true;
      state.appendHasHeader = true;
    }
    if (type === "mvhd" || type === "mehd") {
      const version = bytes[data];
      const wide = version === 1;
      const scaleOffset = data + (wide ? 20 : 12);
      const durationOffset = type === "mvhd" ? scaleOffset + 4 : data + 4;
      if ((version === 0 || wide) && durationOffset + (wide ? 8 : 4) <= end) {
        const high = wide ? uint32(bytes, durationOffset) : 0;
        const low = uint32(bytes, durationOffset + (wide ? 4 : 0));
        const ticks = high <= 0x1fffff && (wide || low !== 0xffffffff) ? high * 0x100000000 + low : 0;
        if (type === "mvhd") {
          movieScale = uint32(bytes, scaleOffset);
          movieTicks = ticks;
        } else fragmentTicks = ticks;
      }
    }
    if (type === "trak") track = null;
    if (type === "tkhd") {
      const offset = data + (bytes[data] === 1 ? 20 : 12);
      if (offset + 4 <= end) track = uint32(bytes, offset);
    }
    if (type === "mvex") state.fragmented = true;
    if (type === "mdhd" && data + 16 <= end) {
      const version = bytes[data];
      const timescale = uint32(bytes, data + (version === 1 ? 20 : 12));
      if (timescale > 0) {
        state.timescale = timescale;
        if (track != null) (state.trackScales ??= new Map()).set(track, timescale);
      }
    } else if (type === "trex" && data + 16 <= end) {
      const duration = uint32(bytes, data + 12);
      (state.trackDefaults ??= new Map()).set(uint32(bytes, data + 4), duration);
    } else if (type === "tfhd" && data + 8 <= end) {
      finishFragment();
      track = uint32(bytes, data + 4);
      scale = state.trackScales?.get(track) ?? state.timescale;
      fragmentDefault = state.trackDefaults?.get(track) ?? 0;
      fragmentDuration = 0;
      decodeTime = null;
      const flags = (bytes[data + 1] << 16) | (bytes[data + 2] << 8) | bytes[data + 3];
      let cursor = data + 8;
      if (flags & 0x000001) cursor += 8;
      if (flags & 0x000002) cursor += 4;
      if ((flags & 0x000008) && cursor + 4 <= end) fragmentDefault = uint32(bytes, cursor) ?? fragmentDefault;
    } else if (type === "tfdt" && data + 8 <= end) {
      if (bytes[data] === 1 && data + 12 <= end) {
        const high = uint32(bytes, data + 4);
        const low = uint32(bytes, data + 8);
        if (high != null && low != null && high <= 0x1fffff) decodeTime = high * 0x100000000 + low;
      } else {
        decodeTime = uint32(bytes, data + 4);
      }

    } else if (type === "trun" && data + 8 <= end) {
      const flags = (bytes[data + 1] << 16) | (bytes[data + 2] << 8) | bytes[data + 3];
      const count = uint32(bytes, data + 4) ?? 0;
      let cursor = data + 8;
      if (flags & 0x000001) cursor += 4;
      if (flags & 0x000004) cursor += 4;
      const stride = 4 * [0x100, 0x200, 0x400, 0x800].filter(flag => flags & flag).length;
      if (cursor + count * stride > end) return;
      if (!(flags & 0x100)) fragmentDuration += count * fragmentDefault;
      else for (let index = 0; index < count; index++, cursor += stride)
        fragmentDuration += uint32(bytes, cursor);
    }
  });
  finishFragment();
  if (movieScale && (fragmentTicks || movieTicks)) state.initDuration = (fragmentTicks || movieTicks) / movieScale;
  state.appendStart = earliest;
  return latest;
}

/**
 * Per-document MediaSource / SourceBuffer / blob URL registry.
 * `schedule` runs a function as a page task (so a listener added immediately
 * after appendBuffer still observes updateend). `onAppend` and `onDuration`
 * let the renderer probe and update the attached element.
 */
export function createMediaSourceScope({ origin, schedule, DOMException, onAppend, onDuration, typeError = message => new TypeError(message), appendQuota = APPEND_QUOTA }) {
  const snapshots = new WeakMap();
  function intervals(receiver) {
    const ranges = snapshots.get(receiver);
    if (!ranges) throw typeError("Illegal invocation");
    return ranges;
  }
  function endpoint(receiver, args, offset) {
    const ranges = intervals(receiver);
    if (!args.length) throw typeError("A range index is required");
    const index = +args[0] >>> 0;
    if (index >= ranges.length) throw new DOMException("The index provided is out of range.", "IndexSizeError");
    return ranges[index][offset];
  }
  class TimeRanges {
    constructor() { throw typeError("Illegal constructor"); }
    get length() { return intervals(this).length; }
    start(index) { return endpoint(this, arguments, 0); }
    end(index) { return endpoint(this, arguments, 1); }
  }
  for (const key of ["length", "start", "end"])
    Object.defineProperty(TimeRanges.prototype, key, { enumerable: true });
  Object.defineProperty(TimeRanges.prototype, Symbol.toStringTag, { value: "TimeRanges", configurable: true });
  function makeRanges(ranges) {
    const snapshot = Object.create(TimeRanges.prototype);
    snapshots.set(snapshot, ranges);
    return snapshot;
  }
  const urls = new Map();
  let appended = 0;

  /** Runs the listeners now. One throwing listener does not skip the rest. */
  function emitNow(target, type) {
    const event = { type, target };
    const handler = target._handlers?.get(type);
    if (typeof handler === "function") {
      try {
        handler.call(target, event);
      } catch {}
    }
    const list = target._listeners?.get(type);
    if (!list) return;
    for (const entry of [...list]) {
      try {
        entry.fn.call(target, event);
      } catch {}
      if (entry.once) {
        const index = list.indexOf(entry);
        if (index >= 0) list.splice(index, 1);
      }
    }
  }

  /** A later page task, so a listener registered just after the call still runs. */
  function queueEvent(target, type) {
    schedule(() => emitNow(target, type));
  }

  function listenerApi(target) {
    target._listeners = new Map();
    target._handlers = new Map();
    target.addEventListener = (type, fn, options) => {
      if (typeof fn !== "function") return;
      const name = String(type);
      const list = target._listeners.get(name) ?? [];
      list.push({ fn, once: options === true || Boolean(options?.once) });
      target._listeners.set(name, list);
    };
    target.removeEventListener = (type, fn) => {
      const list = target._listeners.get(String(type));
      if (!list) return;
      const index = list.findIndex((entry) => entry.fn === fn);
      if (index >= 0) list.splice(index, 1);
    };
    target.dispatchEvent = (event) => {
      queueEvent(target, event?.type);
      return true;
    };
  }

  function defineHandler(target, type) {
    Object.defineProperty(target, `on${type}`, {
      configurable: true,
      enumerable: true,
      get() {
        return target._handlers.get(type) ?? null;
      },
      set(value) {
        if (typeof value === "function") target._handlers.set(type, value);
        else target._handlers.delete(type);
      },
    });
  }

  class SourceBufferList {
    constructor() {
      this._items = [];
      listenerApi(this);
      defineHandler(this, "addsourcebuffer");
      defineHandler(this, "removesourcebuffer");
    }

    get length() {
      return this._items.length;
    }

    item(index) {
      return this._items[index] ?? null;
    }

    _add(buffer) {
      this._items.push(buffer);
      this[this._items.length - 1] = buffer;
      queueEvent(this, "addsourcebuffer");
    }

    _remove(buffer) {
      const index = this._items.indexOf(buffer);
      if (index < 0) return;
      this._items.splice(index, 1);
      for (const key of Object.keys(this)) {
        if (/^\d+$/.test(key)) delete this[key];
      }
      this._items.forEach((item, itemIndex) => {
        this[itemIndex] = item;
      });
      queueEvent(this, "removesourcebuffer");
    }
  }

  const sourceBufferKey = Symbol();
  class SourceBuffer {
    constructor(key = undefined, source, mime) {
      if (key !== sourceBufferKey) throw new TypeError("Illegal constructor");
      Object.defineProperty(this, BUFFER_BRAND, { value: true });
      this._source = source;
      this._mime = String(mime);
      this._snapshots = /^(video|audio)\/mp4\b/i.test(this._mime) ? createSourceSnapshots(inspectMp4Append) : null;
      this._pipe = createBytePipe({ retainBytes: !this._snapshots });
      if (this._snapshots) {
        this._pipe.snapshotAt = time => this._snapshots.at(time);
        this._pipe.bytes = () => this._snapshots.at(0).bytes;
      }
      this._updating = false;
      this._operation = 0;
      this._removed = false;
      this._end = 0;
      // Media time ranges appended so far, merged, to recognise a segment sent again.
      this._covered = [];
      this._quotaStart = 0;
      this._accountedBytes = 0;
      this._mp4 = {};
      this._webm = {};
      this._webmCovered = new Map();
      this._webmStream = /^(video|audio)\/webm\b/i.test(this._mime) ? createWebMStream() : null;
      this._webmSnapshots = /^audio\/webm\b/i.test(this._mime) ? createWebMAudioSnapshots() : null;
      if (this._webmSnapshots) this._pipe.snapshotAt = time => this._webmSnapshots.at(time, () => this._pipe.bytes());
      this._hasSegmentTimeline = false;
      this._hasMediaSegment = false;
      this._appendWindowStart = 0;
      this._appendWindowEnd = Infinity;
      this._timestampOffset = 0;
      this.mode = /^audio\/(mpeg|aac)\b/.test(this._mime) ? "sequence" : "segments";
      listenerApi(this);
      for (const type of ["updatestart", "update", "updateend", "error", "abort"]) defineHandler(this, type);
    }

    get updating() {
      return this._updating;
    }

    get buffered() {
      const start = this._bufferedStart();
      return makeRanges(this._end > start ? [[start, this._end]] : []);
    }

    _bufferedStart() {
      return Math.max(this._quotaStart, this._covered[0]?.[0] ?? 0);
    }

    get timestampOffset() {
      return this._timestampOffset;
    }

    set timestampOffset(value) {
      if (this._updating) throw new DOMException("SourceBuffer is updating.", "InvalidStateError");
      const next = Number(value);
      if (!Number.isFinite(next)) throw new TypeError("The provided double value is non-finite.");
      this._timestampOffset = next;
    }

    get appendWindowStart() {
      return this._appendWindowStart;
    }

    set appendWindowStart(value) {
      const next = Number(value);
      if (!Number.isFinite(next) || next < 0 || next >= this._appendWindowEnd) {
        throw new TypeError("The append window start is out of range.");
      }
      this._appendWindowStart = next;
    }

    get appendWindowEnd() {
      return this._appendWindowEnd;
    }

    set appendWindowEnd(value) {
      const next = Number(value);
      if (!Number.isNaN(next) && next <= this._appendWindowStart) throw new TypeError("The append window end is out of range.");
      this._appendWindowEnd = next;
    }

    get mode() {
      return this._mode;
    }

    set mode(value) {
      if (this._updating) throw new DOMException("SourceBuffer is updating.", "InvalidStateError");
      if (value !== "segments" && value !== "sequence") {
        throw new TypeError("The provided value is not a valid enum value.");
      }
      this._mode = value;
    }

    appendBuffer(data) {
      if (this._removed || this._source.readyState !== "open") {
        throw new DOMException("This SourceBuffer is not attached to an open MediaSource.", "InvalidStateError");
      }
      if (this._updating) throw new DOMException("SourceBuffer is updating.", "InvalidStateError");
      const bytes = copyBytes(data);
      const inspected = /^video\/mp4|^audio\/mp4/i.test(this._mime) ? this._mp4
        : /^video\/webm|^audio\/webm/i.test(this._mime) ? this._webm : null;
      let segmentEnd = inspected === this._mp4 ? inspectMp4Append(bytes, this._mp4) : null;
      // Media the buffer already holds, sent again (players retry a segment
      // on a slow network): the concatenation would play it twice, so it is
      // left out. Its events fire as for any append.
      const start = inspected && !inspected.appendHasHeader ? inspected.appendStart : null;
      const duplicate = !this._snapshots && start != null && segmentEnd != null && covers(this._covered, start, segmentEnd);
      if (appended + bytes.byteLength > appendQuota) {
        throw new DOMException("The SourceBuffer is full.", "QuotaExceededError");
      }
      this._updating = true;
      const operation = ++this._operation;
      // One later task: updatestart, the append, then update and updateend.
      // A listener added immediately after appendBuffer() returns is already
      // registered when this task runs.
      schedule(() => {
        if (this._removed || operation !== this._operation) return;
        emitNow(this, "updatestart");
        if (this._webmStream) {
          segmentEnd = this._appendWebM(this._webmStream.append(bytes), bytes.length);
        } else if (!duplicate && (!this._snapshots || this._snapshots.append(bytes))) {
          this._pipe.append(bytes);
          appended += bytes.byteLength;
          this._accountedBytes += bytes.byteLength;
          if (start != null && segmentEnd != null) addCovered(this._covered, start, segmentEnd);
        }
        if (this._mp4.hasMediaSegment) this._hasMediaSegment = true;
        if (segmentEnd != null) {
          if (!this._hasSegmentTimeline) this._end = segmentEnd;
          else this._end = Math.max(this._end, segmentEnd);
          this._hasSegmentTimeline = true;
        }
        else if (this._end <= 0 && bytes.byteLength && !this._mp4.appendHasHeader) this._end = 0.001;
        if (this._mp4.initDuration != null && Number.isNaN(this._source.duration))
          this._source.duration = this._mp4.initDuration;
        this._updating = false;
        if (!this._source._active._items.includes(this)) this._source._active._add(this);
        emitNow(this, "update");
        emitNow(this, "updateend");
        try {
          onAppend?.(this._source, this);
        } catch {}
      });
    }

    /** Complete finite Clusters, or complete Blocks from an unknown-size
     * live Cluster, enter the decoder and contribute buffered ranges.
     * Retries may be split differently or share an append with new media;
     * comparing complete elements handles both cases.
     */
    _appendWebM(elements, incoming = 0) {
      let retained = incoming, latest = null;
      for (const { id, bytes, cluster, closedCluster } of elements) {
        if (closedCluster) {
          if (!closedCluster.accepted) retained -= closedCluster.prefix.reduce((sum, part) => sum + part.length, 0);
          continue;
        }
        const end = inspectWebMAppend(bytes, this._webm, cluster?.time);
        const start = this._webm.appendStart;
        if (id === 0x1f43b675) {
          this._hasMediaSegment = true;
          if (end != null) latest = Math.max(latest ?? end, end);
          if (start != null && end != null) {
            // Different tracks can carry samples at the same timestamp.
            // In particular, incremental unknown-size Clusters expose one
            // Block at a time; an audio Block must not discard a video Block.
            const tracks = this._webm.appendTracks;
            if (tracks.size && [...tracks].every(([track, range]) => covers(this._webmCovered.get(track) ?? [], ...range))) {
              retained -= bytes.length; continue;
            }
            for (const [track, range] of tracks) {
              if (!this._webmCovered.has(track)) this._webmCovered.set(track, []);
              addCovered(this._webmCovered.get(track), ...range);
            }
            addCovered(this._covered, start, end);
          }
        }
        this._webmSnapshots?.append({ id, bytes, cluster });
        if (cluster && this._webmCluster !== cluster.token) {
          for (const prefix of cluster.prefix) this._pipe.append(prefix);
          this._webmCluster = cluster.token;
          cluster.token.accepted = true;
        }
        this._pipe.append(bytes);
      }
      // A retry can span remove(), which may already have released the
      // quota charged for its first pieces. Refund only this buffer's
      // remaining charge, never another SourceBuffer's bytes.
      retained = Math.max(-this._accountedBytes, retained);
      appended += retained;
      this._accountedBytes += retained;
      return latest;
    }

    abort() {
      if (this._source.readyState !== "open") {
        throw new DOMException("MediaSource is not open.", "InvalidStateError");
      }
      // Reset parser input even between append operations: the next append
      // may start a new initialization instead of completing this element.
      if (this._webmStream) {
        const released = Math.min(this._accountedBytes, this._webmStream.pendingSize);
        this._webmStream.reset();
        this._accountedBytes -= released;
        appended -= released;
      }
      if (!this._updating) return;
      this._operation += 1;
      this._updating = false;
      queueEvent(this, "abort");
      queueEvent(this, "updateend");
    }

    remove(start, end) {
      if (this._removed || this._source.readyState !== "open") {
        throw new DOMException("This SourceBuffer is not attached to an open MediaSource.", "InvalidStateError");
      }
      if (this._updating) throw new DOMException("SourceBuffer is updating.", "InvalidStateError");
      const from = Number(start);
      const to = Number(end);
      if (!Number.isFinite(from) || from < 0 || from >= to) throw new TypeError("The removal range is invalid.");
      this._updating = true;
      const operation = ++this._operation;
      schedule(() => {
        if (this._removed || operation !== this._operation) return;
        emitNow(this, "updatestart");
        // The decoder still needs the concatenated snapshot, but bytes before
        // the reported buffered range no longer count toward MSE's quota.
        // Prefix eviction is the form adaptive players use while advancing.
        if (from <= this._quotaStart && to > this._quotaStart && this._end > this._quotaStart) {
          const nextStart = Math.min(to, this._end);
          const fraction = (nextStart - this._quotaStart) / (this._end - this._quotaStart);
          const released = Math.min(this._accountedBytes, Math.floor(this._accountedBytes * fraction));
          this._accountedBytes -= released;
          appended = Math.max(0, appended - released);
          this._quotaStart = nextStart;
        }
        // Reported range only. The bytes stay so a later reopen can still seek.
        if (from <= 0 && to >= this._end) this._end = 0;
        this._updating = false;
        emitNow(this, "update");
        emitNow(this, "updateend");
      });
    }

    changeType(type) {
      if (this._updating) throw new DOMException("SourceBuffer is updating.", "InvalidStateError");
      if (!mimeSupported(type)) throw new DOMException("The type is not supported.", "NotSupportedError");
      this._mime = String(type);
    }

    noteEnd(seconds) {
      if (Number.isFinite(seconds) && seconds > this._end) this._end = seconds;
    }
  }

  class MediaSource {
    constructor() {
      if (!new.target) throw new TypeError("Failed to construct 'MediaSource': constructor requires 'new'");
      mediaSources.add(this);
      this.readyState = "closed";
      this._duration = NaN;
      this._objectURL = null;
      this._video = null;
      this._audio = null;
      this._buffers = [];
      this.sourceBuffers = new SourceBufferList();
      this.activeSourceBuffers = new SourceBufferList();
      this._active = this.activeSourceBuffers;
      this._live = null;
      listenerApi(this);
      for (const type of ["sourceopen", "sourceended", "sourceclose"]) defineHandler(this, type);
    }

    static isTypeSupported(type) {
      return mimeSupported(type, { requireCodecs: true });
    }

    get duration() {
      return this._duration;
    }

    set duration(value) {
      if (this.readyState !== "open") throw new DOMException("MediaSource is not open.", "InvalidStateError");
      const next = Number(value);
      if (Number.isNaN(next) || next < 0) throw new TypeError("Invalid media duration.");
      this._duration = next;
      try {
        onDuration?.(this, next);
      } catch {}
    }

    get handle() {
      return null;
    }

    addSourceBuffer(type) {
      if (this.readyState !== "open") throw new DOMException("MediaSource is not open.", "InvalidStateError");
      if (!mimeSupported(type)) throw new DOMException("The type is not supported.", "NotSupportedError");
      const buffer = new SourceBuffer(sourceBufferKey, this, type);
      // audio/* feeds the audio decoder. video/* feeds video, and a lone
      // muxed buffer is also the audio source (see streamPipes).
      if (String(type).trim().toLowerCase().startsWith("audio/")) this._audio = buffer;
      else this._video = buffer;
      this._buffers.push(buffer);
      this._pipesResolve?.();
      this._pipesResolve = null;
      this.sourceBuffers._add(buffer);
      return buffer;
    }

    removeSourceBuffer(buffer) {
      if (!buffer || buffer[BUFFER_BRAND] !== true || buffer._source !== this || buffer._removed) {
        throw new DOMException("The SourceBuffer is not in this MediaSource.", "NotFoundError");
      }
      buffer._removed = true;
      buffer._operation += 1;
      buffer._updating = false;
      appended = Math.max(0, appended - buffer._accountedBytes);
      buffer._accountedBytes = 0;
      if (this._video === buffer) this._video = null;
      if (this._audio === buffer) this._audio = null;
      this._buffers = this._buffers.filter((item) => item !== buffer);
      this.sourceBuffers._remove(buffer);
      this.activeSourceBuffers._remove(buffer);
    }

    endOfStream(error) {
      if (this.readyState !== "open") throw new DOMException("MediaSource is not open.", "InvalidStateError");
      if (this._buffers.some((buffer) => buffer._updating)) {
        throw new DOMException("A SourceBuffer is still updating.", "InvalidStateError");
      }
      if (error !== undefined && error !== "network" && error !== "decode") {
        throw new TypeError("The provided value is not a valid enum value.");
      }
      for (const buffer of this._buffers) {
        if (error) buffer._pipe.fail(new Error(error));
        else {
          if (buffer._webmStream) {
            const end = buffer._appendWebM(buffer._webmStream.finish());
            if (end != null) { buffer._end = Math.max(buffer._end, end); buffer._hasSegmentTimeline = true; }
          }
          buffer._pipe.finish();
        }
      }
      if (!Number.isFinite(this._duration)) {
        const end = Math.max(0, ...this._buffers.map((buffer) => buffer._end));
        if (end > 0) this._duration = end;
      }
      this.readyState = "ended";
      this._pipesResolve?.();
      this._pipesResolve = null;
      queueEvent(this, "sourceended");
      if (Number.isFinite(this._duration)) {
        try {
          onDuration?.(this, this._duration);
        } catch {}
      }
    }

    setLiveSeekableRange(start, end) {
      if (this.readyState !== "open") throw new DOMException("MediaSource is not open.", "InvalidStateError");
      const from = Number(start);
      const to = Number(end);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from > to) {
        throw typeError("The live seekable range is invalid.");
      }
      this._live = { start: from, end: to };
    }

    clearLiveSeekableRange() {
      if (this.readyState !== "open") throw new DOMException("MediaSource is not open.", "InvalidStateError");
      this._live = null;
    }

    /** Closed → open. sourceopen is a task, so it runs after the src setter returns. */
    attach(url) {
      if (this.readyState !== "closed") throw new DOMException("MediaSource is already attached.", "InvalidStateError");
      this._objectURL = url ?? this._objectURL;
      this.readyState = "open";
      queueEvent(this, "sourceopen");
    }

    detach() {
      if (this.readyState === "closed") return;
      for (const buffer of this._buffers) buffer._pipe.fail(new Error("closed"));
      this.readyState = "closed";
      this._pipesResolve?.();
      this._pipesResolve = null;
      queueEvent(this, "sourceclose");
    }

    /** Resolves once addSourceBuffer has created a pipe, or the source is no longer open. */
    waitForPipes() {
      if (this._video || this._audio || this.readyState !== "open") return Promise.resolve();
      if (!this._pipesReady) {
        this._pipesReady = new Promise((resolve) => {
          this._pipesResolve = resolve;
        });
      }
      return this._pipesReady;
    }

    /** Pipes the decoders read. A single muxed buffer serves both. */
    streamPipes() {
      const video = this._video?._pipe ?? this._audio?._pipe ?? null;
      const audio = this._audio?._pipe ?? this._video?._pipe ?? null;
      return {
        video,
        audio,
        videoMime: this._video?._mime ?? this._audio?._mime ?? "",
        audioMime: this._audio?._mime ?? this._video?._mime ?? "",
        audioReady: Boolean((this._audio ?? this._video)?._hasMediaSegment),
      };
    }

    noteBuffered(seconds) {
      for (const buffer of this._buffers) {
        // An ordinary MP4 may have its mdat header split across append calls;
        // inspect the accumulated snapshot once probing succeeds.
        if (!buffer._hasMediaSegment) {
          const bytes = buffer._pipe.bytes();
          if (/^video\/mp4|^audio\/mp4/i.test(buffer._mime)) inspectMp4Append(bytes, buffer._mp4);
          else if (/^video\/webm|^audio\/webm/i.test(buffer._mime)) {
            if (inspectWebMAppend(bytes, buffer._webm) != null) buffer._hasMediaSegment = true;
          }
          if (buffer._mp4.hasMediaSegment) buffer._hasMediaSegment = true;
        }
        // A probe can read the presentation duration from an init segment,
        // but init bytes buffer no media. Only a non-fragmented buffer which
        // has actual media payload may use that duration as its range.
        const completeMp4 = /^video\/mp4|^audio\/mp4/i.test(buffer._mime)
          && buffer._mp4.hasMovie && !buffer._mp4.fragmented;
        if (!buffer._hasSegmentTimeline && (buffer._hasMediaSegment || completeMp4)) buffer.noteEnd(seconds);
      }
    }

    bufferedStart() {
      let start = 0;
      for (const buffer of this._buffers) if (buffer._end > 0) start = Math.max(start, buffer._bufferedStart());
      return start;
    }

    bufferedEnd() {
      const active = this._buffers.map((buffer) => buffer._end).filter((end) => end > 0);
      return active.length ? Math.min(...active) : 0;
    }
  }

  function isMediaSource(value) {
    return mediaSources.has(value);
  }

  return {
    MediaSource,
    SourceBuffer,
    isMediaSource,
    TimeRanges,
    makeRanges,
    create(object, creatorOrigin = origin) {
      const id = engineGlobal("crypto").randomUUID();
      const url = `blob:${typeof creatorOrigin === 'symbol' ? 'null' : creatorOrigin}/${id}`;
      if (isMediaSource(object)) {
        object._objectURL = url;
        urls.set(url, { kind: "media-source", source: object, origin: creatorOrigin });
        return url;
      }
      if (isNativeBlob(object)) {
        urls.set(url, { kind: "blob", blob: object, origin: creatorOrigin });
        return url;
      }
      throw new TypeError("URL.createObjectURL: argument is not a Blob or MediaSource.");
    },
    revoke(url, requesterOrigin = origin) {
      const key=String(url),entry=urls.get(key);
      if(entry?.origin===requesterOrigin)urls.delete(key);
    },
    lookup(url, requesterOrigin = origin) {
      const entry=urls.get(String(url));
      return entry?.origin===requesterOrigin?entry:null;
    },
    mediaSourceAt(url) {
      const entry = urls.get(String(url));
      return entry?.kind === "media-source" && entry.origin === origin ? entry.source : null;
    },
  };
}

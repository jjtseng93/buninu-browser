// Keep native stream state private, including across same-agent page realms.
import * as slots from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {captureReader} from '../audio/capture-reader.js';
import {trackConstraints, deviceCapabilities, selectDeviceSettings} from './capture-constraints.js';
import {encodingString} from './encoding-string.js';

const streams = new WeakMap(), observers = new WeakMap();
function membershipChanged(stream) {
  const watching = observers.get(stream);
  if (watching) for (const notify of [...watching]) notify();
}
const contentHints = {
  audio: new Set(['', 'speech', 'speech-recognition', 'music']),
  video: new Set(['', 'motion', 'detail', 'text']),
};
const nativeTracks = new WeakMap(), trackWrappers = new WeakMap();

// A retained clone keeps its capture source alive. The source only weakly
// references clones so that discarded tracks can be collected during playback.
const captureSources = new WeakMap();
const discardedClones = new FinalizationRegistry(({source, ref}) => source.deref()?.clones.delete(ref));

export const isMediaStream = value => streams.has(value);
export const isMediaStreamTrack = value => nativeTracks.has(value);

function selectedVideoSource(stream) {
  const track = streams.get(stream)?.getVideoTracks().find(track => track.readyState === 'live');
  const source = captureSources.get(trackWrappers.get(track));
  return track?.enabled || source?.device ? source : null;
}

export const selectedStreamVideo = stream => selectedVideoSource(stream)?.element;
export const selectedCanvasSource = stream => selectedVideoSource(stream)?.canvasSource;

export function createMediaStreamInterface({window, realm, eventTargets, captureImage, captureSound, overconstrained, DOMException=globalThis.DOMException}) {
  const typeError = message => new realm.inputValueIntrinsics.TypeError(message);
  function streamOf(receiver) {
    const stream = streams.get(receiver);
    if (!stream) throw typeError('Expected a MediaStream');
    return stream;
  }
  function trackOf(value) {
    const track = nativeTracks.get(value);
    if (!track) throw typeError('Expected a MediaStreamTrack');
    return track;
  }
  const trackKey = Symbol();
  function wrapTrack(track) {
    if (!track) return null;
    let wrapper = trackWrappers.get(track);
    if (!wrapper) {
      wrapper = track instanceof window.CanvasCaptureMediaStreamTrack ? new CanvasCaptureMediaStreamTrack(trackKey) : new MediaStreamTrack(trackKey);
      nativeTracks.set(wrapper, track);
      trackWrappers.set(track, wrapper);
    }
    return wrapper;
  }
  function cloneTrack(native) {
    const source = captureSources.get(wrapTrack(native));
    if (source?.device && native.readyState === 'live')
      return deviceTrack(source.device,structuredClone(native[slots.constraints]),{...source.settings},native.enabled,native.contentHint);
    const clone = wrapTrack(native.clone());
    if ((source?.canvasSource || source?.device) && native.readyState === 'ended') captureSources.set(clone, source);
    if (source && native.readyState !== 'ended') {
      const ref = new WeakRef(clone);
      source.clones.add(ref);
      captureSources.set(clone, source);
      discardedClones.register(clone, {source:new WeakRef(source), ref}, clone);
    }
    return clone;
  }
  const soundOf = source => source.sound ?? captureSound(source.element);
  function sourceSettings(track, includeEnded) {
    const native = trackOf(track), source = captureSources.get(track);
    const settings = {};
    if (source?.device) {
      const {deviceId,groupId}=source.settings;
      return includeEnded || native.readyState !== 'ended' ? {...source.settings} : {deviceId,groupId};
    }
    if (source?.canvasSource) {
      settings.deviceId = source.deviceId;
      if (includeEnded || native.readyState !== "ended") {
        const {width, height, rate} = source.canvasSource;
        settings.width = width;
        settings.height = height;
        // Automatic capture follows draws while reporting the source's nominal rate.
        settings.frameRate = rate ?? native.getSettings().frameRate;
        settings.resizeMode = 'none';
      }
    } else if (source && native.kind === 'video') {
      const image = captureImage(source.element);
      if (image) {
        settings.width = image.width();
        settings.height = image.height();
      }
    } else if (source && native.kind === 'audio') {
      const decoder = soundOf(source)?.decoder;
      if (decoder) {
        settings.sampleRate = decoder.sampleRate;
        settings.channelCount = decoder.channels;
      }
    }
    if (settings.height > 0) settings.aspectRatio = settings.width / settings.height;
    return settings;
  }
  class MediaStreamTrack extends eventTargets.EventTarget {
    constructor(key = undefined) {
      if (key !== trackKey) throw typeError('Illegal constructor');
      super();
    }
    get kind() { return trackOf(this).kind; }
    get id() { return trackOf(this).id; }
    get contentHint() { return trackOf(this).contentHint; }
    set contentHint(value) {
      const track = trackOf(this);
      const hint = encodingString(value, (_, message) => typeError(message));
      if (contentHints[track.kind].has(hint)) track.contentHint = hint;
    }
    get label() { return trackOf(this).label; }
    get enabled() { return trackOf(this).enabled; }
    set enabled(value) {
      const native=trackOf(this);
      if (native.enabled===!!value) return;
      native.enabled=!!value;
      const source=captureSources.get(this);
      if (source?.device) {
        if (source.device.physical) source.revision=(source.revision??0)+1;
        source.canvasSource?.update();
      }
    }
    get muted() {
      const native = trackOf(this), source = captureSources.get(this);
      if (source?.device) return false;
      if (source?.canvasSource) return !source.canvasSource.holder.image;
      if (native.kind === 'video' && source) return !captureImage(source.element);
      if (native.kind === 'audio' && source) return source.sound ? false : !soundOf(source)?.history.length;
      return native.muted;
    }
    async applyConstraints(constraints = {}) {
      const native = trackOf(this);
      const settings = sourceSettings(this, false);
      const next = trackConstraints(constraints,typeError);
      const source = captureSources.get(this);
      if (source?.device && native.readyState !== 'ended') {
        const values=selectDeviceSettings(source.device,next,overconstrained);
        Object.assign(source.settings,values);
        source.canvasSource?.update();
        native[slots.constraints]=next;
        return;
      }
      if (native.readyState === 'ended') return;
      for (const [key, range] of Object.entries(next)) {
        if (key === 'advanced' || typeof range !== 'object' || Array.isArray(range)) continue;
        const value = settings[key], exact = range.exact;
        const mismatch = Array.isArray(exact) ? exact.length && !exact.includes(value)
          : exact !== undefined && value !== exact;
        if (mismatch || range.min !== undefined && !(value >= range.min) ||
            range.max !== undefined && !(value <= range.max))
          throw overconstrained(key);
      }
      native[slots.constraints] = next;
    }
    getConstraints() {
      return realm.exposeClonedData(structuredClone(trackOf(this).getConstraints()));
    }
    getCapabilities() {
      const device=captureSources.get(this)?.device;
      if (device) return realm.exposeClonedData(deviceCapabilities(device));
      const settings = sourceSettings(this, true), capabilities = {};
      for (const [key, value] of Object.entries(settings)) {
        // Capture currently delivers its source format without a per-track adapter.
        if (typeof value === 'number') capabilities[key] = {min:value, max:value};
        else capabilities[key] = key === 'resizeMode' ? [value] : value;
      }
      return realm.exposeClonedData(capabilities);
    }
    getSettings() {
      return Object.setPrototypeOf(sourceSettings(this, false), realm.inputValueIntrinsics.ObjectPrototype);
    }
    get readyState() { return trackOf(this).readyState; }
    stop() {
      const track = trackOf(this);
      if (track.readyState === 'ended') return;
      track.stop();
      const source = captureSources.get(this);
      if (source?.device) {
        source.release();
        return;
      }
      if (!source?.canvasSource || source.original.deref()?.readyState === 'live') return;
      for (const ref of source.clones) {
        const clone = ref.deref();
        if (clone && trackOf(clone).readyState === 'live') return;
      }
      source.canvasSource.stop();
    }
    clone() { return cloneTrack(trackOf(this)); }
  }
  for (const type of ['mute','unmute','ended'])
    eventTargets.defineHandler(MediaStreamTrack.prototype, type, trackOf);
  class CanvasCaptureMediaStreamTrack extends MediaStreamTrack {
    get canvas() { return realm.wrap(canvasSource(this).canvas); }
    requestFrame() {
      const source = canvasSource(this);
      if (trackOf(this).readyState === 'live') source.requested = true;
    }
  }
  function canvasSource(track) {
    const source = captureSources.get(track)?.canvasSource;
    if (!source) throw typeError('Expected a canvas capture track');
    return source;
  }
  function canvasStream(canvas, rate, source) {
    const native = canvas.captureStream(rate).getVideoTracks()[0];
    const track = wrapTrack(native);
    captureSources.set(track, {canvasSource:source, deviceId:crypto.randomUUID(), original:new WeakRef(native), clones:new Set()});
    return new MediaStream([track]);
  }
  function sequence(tracks) {
    return Object.setPrototypeOf(tracks.map(wrapTrack), realm.inputValueIntrinsics.ArrayPrototype);
  }
  class MediaStream extends eventTargets.EventTarget {
    constructor(source = undefined) {
      super();
      let tracks = [];
      const other = streams.get(source);
      if (other) tracks = other[slots.tracks].slice();
      else if (arguments.length) {
        if (source == null || (typeof source !== 'object' && typeof source !== 'function'))
          throw typeError('Expected a MediaStream or a sequence of tracks');
        const iterator = source[Symbol.iterator];
        if (typeof iterator !== 'function') throw typeError('Expected an iterable sequence of tracks');
        for (const track of { [Symbol.iterator]: () => Reflect.apply(iterator, source, []) })
          tracks.push(trackOf(track));
      }
      streams.set(this, new window.MediaStream([...new Set(tracks)]));
    }
    get id() { return streamOf(this).id; }
    get active() { return streamOf(this)[slots.tracks].some(track => track.readyState === 'live'); }
    getTracks() { return sequence(streamOf(this)[slots.tracks].slice()); }
    getAudioTracks() { return sequence(streamOf(this).getAudioTracks()); }
    getVideoTracks() { return sequence(streamOf(this).getVideoTracks()); }
    getTrackById(id) {
      const stream = streamOf(this);
      if (!arguments.length) throw typeError('Expected a track ID');
      return wrapTrack(stream.getTrackById(encodingString(id, (_, message) => typeError(message))));
    }
    addTrack(track) {
      const stream = streamOf(this), native = trackOf(track);
      if (stream[slots.tracks].includes(native)) return;
      stream.addTrack(native);
      membershipChanged(stream);
    }
    removeTrack(track) {
      const stream = streamOf(this), native = trackOf(track);
      if (!stream[slots.tracks].includes(native)) return;
      stream.removeTrack(native);
      membershipChanged(stream);
    }
    clone() { return new MediaStream(streamOf(this)[slots.tracks].map(cloneTrack)); }
  }
  for (const Constructor of [MediaStream, MediaStreamTrack, CanvasCaptureMediaStreamTrack]) {
    for (const key of Object.getOwnPropertyNames(Constructor.prototype)) {
      if (key !== 'constructor') Object.defineProperty(Constructor.prototype, key, {enumerable:true});
    }
    Object.defineProperty(Constructor.prototype, Symbol.toStringTag, {value:Constructor.name, configurable:true});
  }
  for (const type of ['addtrack','removetrack'])
    eventTargets.defineHandler(MediaStream.prototype, type, streamOf);
  const captures = new WeakMap(), captureTracks = new WeakMap();
  function update(element, stream, hasAudio, hasVideo, notify) {
    const tracks = captureTracks.get(stream), nativeStream = streamOf(stream);
    for (const kind of ['audio','video']) {
      const old = tracks.get(kind), wanted = kind === 'video' ? hasVideo : hasAudio;
      if (Boolean(old) === Boolean(wanted)) continue;
      if (wanted) {
        const native = new window.MediaStreamTrack(slots.illegalConstructor);
        native[slots.kind] = kind;
        native.muted = true;
        const track = wrapTrack(native);
        captureSources.set(track, {element, stream, clones:new Set()});
        tracks.set(kind, track);
        nativeStream.addTrack(native);
        membershipChanged(nativeStream);
        notify?.(stream, 'addtrack', track);
      } else {
        tracks.delete(kind);
        const native = trackOf(old);
        const source = captureSources.get(old);
        captureSources.delete(old);
        for (const ref of source.clones) {
          const clone = ref.deref();
          if (!clone) continue;
          discardedClones.unregister(clone);
          captureSources.delete(clone);
          const nativeClone = trackOf(clone);
          if (nativeClone.readyState !== 'ended') {
            nativeClone.stop();
            notify?.(clone, 'ended');
          }
        }
        source.clones.clear();
        if (native.readyState !== 'ended') {
          native.stop();
          notify?.(old, 'ended');
        }
        if (nativeStream[slots.tracks].includes(native)) {
          nativeStream.removeTrack(native);
          membershipChanged(nativeStream);
          notify?.(stream, 'removetrack', old);
        }
      }
    }
  }
  const observedCaptures = new WeakMap();
  function capture(element, hasAudio, hasVideo) {
    const stream = new MediaStream();
    captureTracks.set(stream, new Map());
    let refs = captures.get(element);
    if (!refs) captures.set(element, refs = new Set());
    for (const ref of refs) if (!ref.deref()) refs.delete(ref);
    refs.add(new WeakRef(stream));
    // Membership events can still run page code after the caller drops the
    // stream. Root observed streams only for the lifetime of their source.
    eventTargets.observeListeners?.(stream, ['addtrack', 'removetrack'], observed => {
      let retained = observedCaptures.get(element);
      if (observed) {
        if (!retained) observedCaptures.set(element, retained = new Set());
        retained.add(stream);
      } else retained?.delete(stream);
    });
    update(element, stream, hasAudio, hasVideo);
    return stream;
  }
  function updateCapture(element, hasAudio, hasVideo, notify) {
    const refs = captures.get(element);
    if (!refs) return;
    for (const ref of refs) {
      const stream = ref.deref();
      if (stream) update(element, stream, hasAudio, hasVideo, notify);
      else refs.delete(ref);
    }
  }
  function imageCaptureInterface(adoptBitmap) {
    const tracks = new WeakMap();
    function receiver(self) {
      if (!tracks.has(self)) throw typeError('Expected an ImageCapture');
      return tracks.get(self);
    }
    class ImageCapture {
      constructor(videoTrack) {
        if (trackOf(videoTrack).kind !== 'video') throw new DOMException('Expected a video track', 'NotSupportedError');
        tracks.set(this, videoTrack);
      }
      get track() { return receiver(this); }
      async grabFrame() {
        const track = receiver(this), native = trackOf(track);
        if (native.readyState !== 'live') throw new DOMException('Track has ended', 'InvalidStateError');
        const source = captureSources.get(track);
        const image = source && native.enabled && (source.canvasSource ? source.canvasSource.holder.image : captureImage(source.element));
        if (!image) throw new DOMException('No readable video frame is available', 'UnknownError');
        return adoptBitmap({image:image.clone(), width:image.width(), height:image.height(), originClean:true});
      }
    }
    for (const key of ['track','grabFrame']) Object.defineProperty(ImageCapture.prototype, key, {enumerable:true});
    Object.defineProperty(ImageCapture.prototype, Symbol.toStringTag, {value:'ImageCapture', configurable:true});
    return ImageCapture;
  }
  // Match the decoder's bounded interleaved PCM history. Readers get
  // independent cursors, including readers of distinct clones of a track.
  function audioDestination(sampleRate, channels) {
    const native = new window.MediaStreamTrack(slots.illegalConstructor);
    native[slots.kind] = 'audio';
    const track = wrapTrack(native);
    const sound = {decoder:{sampleRate, channels}, history:[], position:0};
    const source = {sound, clones:new Set()};
    captureSources.set(track, source);
    return {
      stream:new MediaStream([track]),
      live() {
        if (native.readyState === 'live') return true;
        for (const ref of source.clones) {
          const clone = ref.deref();
          if (clone && trackOf(clone).readyState === 'live') return true;
        }
        return false;
      },
      write(input, frames, count) {
        if (sound.decoder.channels !== count) {
          sound.decoder.channels = count;
          sound.history = [];
        }
        const samples = new Float32Array(frames * count);
        for (let c = 0; c < count && c * frames < input.length; c++)
          for (let i = 0; i < frames; i++) samples[i * count + c] = input[c * frames + i];
        sound.history.push({start:sound.position, samples});
        sound.position += frames;
        while (sound.history.length > 1 && sound.history[1].start <= sound.position - sampleRate / 2)
          sound.history.shift();
      },
    };
  }
  function audioReader(stream) {
    const tracks = streamOf(stream).getAudioTracks();
    if (!tracks.length) throw new DOMException('Stream has no audio track', 'InvalidStateError');
    const native = tracks.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0];
    return audioTrackReader(wrapTrack(native));
  }
  function audioTrackReader(track) {
    const native = trackOf(track);
    if (native.kind !== 'audio') throw new DOMException('Expected an audio track', 'InvalidStateError');
    const device=captureSources.get(track);
    const input=device?.device?.reader?.(device.settings);
    let revision=device?.revision;
    function sync() {
      if (revision!==device.revision || !native.enabled) {
        revision=device.revision;
        input.discard?.();
      }
      return native.enabled && native.readyState==='live';
    }
    const read = input ? (rate,frames)=>sync() ? input(rate,frames) : null
      : captureReader(() => {
      const source = captureSources.get(track);
      return native.enabled && native.readyState === 'live' && source ? soundOf(source) : null;
    });
    if (input?.available) {
      read.available=()=>sync()?input.available():null;
      read.discard=input.discard;
    }
    read.live = () => native.readyState === 'live';
    return read;
  }
  function deviceTrack(device,constraints,settings,enabled=true,contentHint='') {
    const native=new window.MediaStreamTrack(slots.illegalConstructor);
    native[slots.kind]=device.kind;
    native[slots.constraints]=constraints;
    native.label=device.label;
    native.enabled=enabled;
    native.contentHint=contentHint;
    const track=wrapTrack(native);
    const source={device,settings,clones:new Set()};
    captureSources.set(track,source);
    const ref=new WeakRef(native);
    if (device.camera) source.canvasSource=device.camera(settings,()=>ref.deref()?.enabled);
    source.release=device.retain(track,source.canvasSource);
    return track;
  }
  function endDeviceTrack(track) {
    const native=trackOf(track),source=captureSources.get(track);
    if (source?.device && native.readyState==='live') {
      native.stop();
      source.release();
      return true;
    }
    return false;
  }
  // Read slots instead of calling author-replaceable MediaStream methods.
  // Keep the initial tracks, even if the page changes stream membership.
  function recordingInput(value) {
    const stream = streamOf(value);
    const tracks = stream[slots.tracks].filter(track => track.readyState === 'live');
    const video = tracks.filter(track => track.kind === 'video');
    const audio = tracks.filter(track => track.kind === 'audio');
    const track = video.length && wrapTrack(video[0]);
    return {
      video:video.length, audio:audio.length,
      live:() => tracks.some(track => track.readyState === 'live'),
      listen(notify) {
        let watching = observers.get(stream);
        if (!watching) observers.set(stream, watching = new Set());
        watching.add(notify);
        return () => watching.delete(notify);
      },
      settings:() => sourceSettings(track, true),
      read:audio.length ? audioTrackReader(wrapTrack(audio[0])) : null,
      image() {
        if (!video[0].enabled || video[0].readyState !== 'live') return null;
        const source = captureSources.get(track);
        if (!source) return null;
        return source.canvasSource ? source.canvasSource.holder.image : captureImage(source.element);
      },
    };
  }
  return {recordingInput, deviceTrack, endDeviceTrack, MediaStream, MediaStreamTrack, CanvasCaptureMediaStreamTrack, canvasStream, wrapTrack, capture, updateCapture, imageCaptureInterface, audioReader, audioTrackReader, audioDestination};
}

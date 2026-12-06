// Keep native stream state private, including across same-agent page realms.
import * as slots from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {encodingString} from './encoding-string.js';

const streams = new WeakMap();

export function createMediaStreamInterface({window, realm, eventTargets}) {
  const typeError = message => new realm.inputValueIntrinsics.TypeError(message);
  function streamOf(receiver) {
    const stream = streams.get(receiver);
    if (!stream) throw typeError('Expected a MediaStream');
    return stream;
  }
  function trackOf(value) {
    // Track wrappers are not available until a media source can supply them.
    throw typeError('Expected a MediaStreamTrack');
  }
  function sequence(tracks) {
    return Object.setPrototypeOf(tracks, realm.inputValueIntrinsics.ArrayPrototype);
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
      streams.set(this, new window.MediaStream(tracks));
    }
    get id() { return streamOf(this).id; }
    get active() { return streamOf(this)[slots.tracks].some(track => track.readyState === 'live'); }
    getTracks() { return sequence(streamOf(this)[slots.tracks].slice()); }
    getAudioTracks() { return sequence(streamOf(this).getAudioTracks()); }
    getVideoTracks() { return sequence(streamOf(this).getVideoTracks()); }
    getTrackById(id) {
      const stream = streamOf(this);
      if (!arguments.length) throw typeError('Expected a track ID');
      return stream.getTrackById(encodingString(id, (_, message) => typeError(message)));
    }
    addTrack(track) { streamOf(this).addTrack(trackOf(track)); }
    removeTrack(track) { streamOf(this).removeTrack(trackOf(track)); }
    clone() { return new MediaStream(streamOf(this)[slots.tracks].map(track => track.clone())); }
  }
  for (const key of Object.getOwnPropertyNames(MediaStream.prototype)) {
    if (key !== 'constructor') Object.defineProperty(MediaStream.prototype, key, {enumerable:true});
  }
  Object.defineProperty(MediaStream.prototype, Symbol.toStringTag, {value:'MediaStream', configurable:true});
  for (const type of ['addtrack','removetrack'])
    eventTargets.defineHandler(MediaStream.prototype, type, streamOf);
  return MediaStream;
}

import {encodingString} from './encoding-string.js';
import {uncloneableFacade} from './uncloneable.js';

const navigators = new WeakMap(), sessions = new WeakMap(), metadata = new WeakMap(), chapters = new WeakMap();
const actions = new Set(['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward',
  'skipad', 'stop', 'seekto', 'togglemicrophone', 'togglecamera', 'hangup', 'previousslide',
  'nextslide', 'enterpictureinpicture']);
const mediaKeys = new Map([['MediaPlay','play'], ['MediaPause','pause'], ['MediaStop','stop'],
  ['MediaTrackNext','nexttrack'], ['MediaTrackPrevious','previoustrack'],
  ['MediaFastForward','seekforward'], ['MediaRewind','seekbackward']]);

// A headless session belongs to its document. CDP media keys supply actions
// without granting device access or publishing metadata to an OS service.
export function createMediaSession(baseURL) {
  let TypeError, Promise, DOMException, objectPrototype, arrayPrototype;
  const fail = message => { throw new TypeError(message); };
  const string = value => encodingString(value, (_, message) => new TypeError(message));
  const optional = value => value === undefined ? '' : string(value);
  function check(table, receiver) {
    return table.get(receiver) ?? fail('Illegal invocation');
  }
  function dictionary(value) {
    if (value == null) return {};
    if (typeof value !== 'object' && typeof value !== 'function') fail('Expected a dictionary');
    return value;
  }
  function number(value, finite = true) {
    if (typeof value === 'symbol' || typeof value === 'bigint') fail('Expected a number');
    const result = +value;
    if (finite && !Number.isFinite(result)) fail('Expected a finite number');
    return result;
  }
  function sequence(value, convert) {
    if (value === undefined) return [];
    const iterator = dictionary(value)[Symbol.iterator];
    if (typeof iterator !== 'function') fail('Expected a sequence');
    return Array.from({[Symbol.iterator]: () => Reflect.apply(iterator, value, [])}, convert);
  }
  function image(input) {
    const item = dictionary(input);
    const sizes = optional(item.sizes), src = item.src;
    if (src === undefined) fail('MediaImage requires src');
    const raw = string(src), type = optional(item.type);
    let url;
    try { url = new URL(raw, baseURL()).href; }
    catch { fail("'" + raw + "' can't be resolved to a valid URL."); }
    return {sizes, src:url, type};
  }
  const frozenArray = values => Object.freeze(Object.setPrototypeOf(values, arrayPrototype));
  function artwork(images) {
    return frozenArray(images.map(item => Object.freeze(Object.setPrototypeOf({...item}, objectPrototype))));
  }
  function ChapterInformation() { fail('Illegal constructor'); }
  function chapter(input) {
    const item = dictionary(input);
    const artwork = sequence(item.artwork, image), start = item.startTime;
    const data = {artwork, startTime:start === undefined ? 0 : number(start), title:optional(item.title)};
    const result = uncloneableFacade(Object.create(ChapterInformation.prototype));
    chapters.set(result, data);
    return result;
  }
  function MediaMetadata(init = {}) {
    if (!new.target) fail('MediaMetadata requires new');
    const item = dictionary(init);
    const data = {album:optional(item.album), artist:optional(item.artist), artwork:sequence(item.artwork, image),
      chapterInfo:sequence(item.chapterInfo, chapter), title:optional(item.title)};
    const result = uncloneableFacade(this);
    metadata.set(result, data);
    return result;
  }
  function MediaSession() { fail('Illegal constructor'); }
  const interfaces = {MediaSession, MediaMetadata, ChapterInformation};
  function members(C, source) {
    Object.defineProperties(C.prototype, Object.getOwnPropertyDescriptors(source));
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    Object.defineProperty(C, 'prototype', {writable:false});
  }
  members(ChapterInformation, {
    get title() { return check(chapters, this).title; },
    get startTime() { return check(chapters, this).startTime; },
    get artwork() { return artwork(check(chapters, this).artwork); },
  });
  members(MediaMetadata, {
    get title() { return check(metadata, this).title; },
    set title(value) { check(metadata, this).title = string(value); },
    get artist() { return check(metadata, this).artist; },
    set artist(value) { check(metadata, this).artist = string(value); },
    get album() { return check(metadata, this).album; },
    set album(value) { check(metadata, this).album = string(value); },
    get artwork() { return artwork(check(metadata, this).artwork); },
    set artwork(value) {
      const data = check(metadata, this);
      if (value === undefined) fail('Expected a sequence');
      data.artwork = sequence(value, image);
    },
    get chapterInfo() { return frozenArray(check(metadata, this).chapterInfo.slice()); },
  });
  function active(receiver, key, value, count) {
    return new Promise(resolve => {
      const data = check(sessions, receiver);
      if (!count) fail('Missing active state');
      if (data.disposed) throw new DOMException('The document is not fully active.', 'InvalidStateError');
      data[key] = Boolean(value);
      resolve();
    });
  }
  members(MediaSession, {
    get metadata() { return check(sessions, this).metadata; },
    set metadata(value) {
      const data = check(sessions, this);
      if (value != null && !metadata.has(value)) fail('Expected MediaMetadata');
      data.metadata = value ?? null;
    },
    get playbackState() { return check(sessions, this).playbackState; },
    set playbackState(value) {
      const data = check(sessions, this), next = string(value);
      if (next === 'none' || next === 'playing' || next === 'paused') data.playbackState = next;
    },
    setActionHandler(action, handler) {
      const data = check(sessions, this), name = string(action);
      if (arguments.length < 2 || !actions.has(name)) fail('Invalid media action');
      if (handler == null) data.handlers.delete(name);
      else if (typeof handler === 'function') data.handlers.set(name, handler);
      else fail('Expected an action handler');
    },
    setCameraActive(value) { return active(this, 'camera', value, arguments.length); },
    setMicrophoneActive(value) { return active(this, 'microphone', value, arguments.length); },
    setPositionState(state = {}) {
      const data = check(sessions, this), input = dictionary(state);
      const d = input.duration, duration = d === undefined ? undefined : number(d, false);
      const rate = input.playbackRate, playbackRate = rate === undefined ? 1 : number(rate);
      const p = input.position, position = p === undefined ? 0 : number(p);
      if (d === undefined && rate === undefined && p === undefined) { data.position = null; return; }
      if (!(duration >= 0) || position < 0 || position > duration || !playbackRate) fail('Invalid media position');
      data.position = {duration, playbackRate, position};
    },
  });
  const session = uncloneableFacade(Object.create(MediaSession.prototype));
  const state = {metadata:null, playbackState:'none', handlers:new Map(), position:null};
  sessions.set(session, state);
  return {
    interfaces,
    initialize(page, navigator) {
      TypeError = page.TypeError;
      Promise = page.Promise;
      DOMException = page.DOMException;
      objectPrototype = page.Object.prototype;
      arrayPrototype = page.Array.prototype;
      navigators.set(navigator, session);
      const descriptor = Object.getOwnPropertyDescriptor({
        get mediaSession() { return check(navigators, this); }
      }, 'mediaSession');
      Object.defineProperty(Object.getPrototypeOf(navigator), 'mediaSession', descriptor);
    },
    dispose() {
      state.disposed = true;
      state.handlers.clear();
    },
    dispatch(key, invoke) {
      if (state.disposed) return;
      const action = key === 'MediaPlayPause' ? state.playbackState === 'playing' ? 'pause' : 'play' : mediaKeys.get(key);
      const handler = state.handlers.get(action);
      if (handler) invoke(handler, Object.setPrototypeOf({action}, objectPrototype));
    },
  };
}

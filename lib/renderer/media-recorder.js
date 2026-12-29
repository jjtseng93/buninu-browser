import {isMediaStream} from './media-stream.js';
import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';
import {recordingSession} from './recording-session.js';

import {recordingType} from '../media/recording-types.js';

function rates(options, audio=true, video=true) {
  const {bitsPerSecond:total} = options;
  if (total === undefined) return {audioRate:options.audioBitsPerSecond ?? 128000,
    videoRate:options.videoBitsPerSecond ?? 2500000};
  const audioRate = audio ? Math.max(6000, Math.min(video ? 256000 : 510000,video ? Math.floor(total/10) : total)) : 0;
  return {audioRate, videoRate:video ? Math.max(10000, total-audioRate) : 0};
}

export function createMediaRecorders({realm,mediaStreams,eventTargets,enabled,Event,BlobEvent,ErrorEvent,Blob,DOMException,queueTask}) {
  const states = new WeakMap(), active = new Set();
  const typeError = message => new realm.inputValueIntrinsics.TypeError(message);
  const string = value => encodingString(value,(_,message) => typeError(message));
  const number = value => geometryNumber(value,message => { throw typeError(message); });
  const invalid = () => new DOMException('Invalid recorder state','InvalidStateError');
  const unsupported = () => new DOMException('Unsupported recording configuration','NotSupportedError');
  function state(receiver) {
    const record = states.get(receiver);
    if (!record) throw typeError('Expected a MediaRecorder');
    return record;
  }
  function optionsFrom(init) {
    if (init != null && typeof init !== 'object' && typeof init !== 'function') throw typeError('Expected recorder options');
    const options = {};
    for (const key of ['audioBitrateMode','audioBitsPerSecond','bitsPerSecond','mimeType',
      'videoBitsPerSecond','videoKeyFrameIntervalCount','videoKeyFrameIntervalDuration']) {
      const value = init?.[key];
      if (value === undefined) continue;
      if (key === 'audioBitrateMode' || key === 'mimeType') options[key] = string(value);
      else if (key === 'videoKeyFrameIntervalDuration') {
        options[key] = number(value);
        if (!Number.isFinite(options[key])) throw typeError('Invalid key frame duration');
      } else options[key] = number(value) >>> 0;
    }
    options.mimeType ??= '';
    options.audioBitrateMode ??= 'variable';
    if (!['constant','variable'].includes(options.audioBitrateMode)) throw typeError('Invalid audio bitrate mode');
    options.config = recordingType(options.mimeType,true);
    if (!options.config) throw unsupported();
    return options;
  }
  // Preserve the order of queued events across pause, stop and immediate
  // restart, including an asynchronous final frame of the previous session.
  function queue(record, action, ready) {
    record.tail = record.tail.then(() => ready).then(value => new Promise(resolve => {
      queueTask(() => { try { if (enabled()) action(value); } finally { resolve(); } });
    }));
  }
  const send = (r,event) => eventTargets.dispatchTrusted(r.target,event);
  const fire = (r,type) => queue(r,() => send(r,new Event(type)));
  function finish(record, reason) {
    if (record.pending) {
      record.pending = null;
      record.state = 'inactive';
      active.delete(record);
      fire(record,'stop');
      return;
    }
    const session = record.session;
    if (!session) return;
    record.state = 'inactive';
    record.mime = record.options.mimeType;
    active.delete(record);
    record.session = null;
    if (reason) queue(record,() => send(record,new ErrorEvent('error',{error:new DOMException('Recording failed',reason)})));
    session.close();
    fire(record,'stop');
  }
  class MediaRecorder extends eventTargets.EventTarget {
    constructor(stream, init = {}) {
      super();
      if (!isMediaStream(stream)) throw typeError('Expected a MediaStream');
      const options = optionsFrom(init);
      if (!enabled()) throw unsupported();
      states.set(this,{stream,target:this,options,state:'inactive',mime:options.mimeType,tail:Promise.resolve(),...rates(options)});
    }
    static isTypeSupported(type) {
      if (!arguments.length) throw typeError('Expected a MIME type');
      return !!recordingType(string(type));
    }
    get state() { return state(this).state; }
    get stream() { return state(this).stream; }
    get mimeType() { return state(this).mime; }
    get audioBitsPerSecond() { return state(this).audioRate; }
    get videoBitsPerSecond() { return state(this).videoRate; }
    get audioBitrateMode() { return state(this).options.audioBitrateMode; }
    start(timeslice = undefined) {
      const r = state(this), {options} = r;
      const slice = timeslice === undefined ? Infinity : number(timeslice) >>> 0;
      if (r.state !== 'inactive') throw invalid();
      if (!enabled()) throw unsupported();
      const input = mediaStreams.recordingInput(r.stream);
      const {audio,video} = input;
      if (!input.live() || video > 1 || audio > 1 ||
          (options.videoKeyFrameIntervalCount !== undefined && options.videoKeyFrameIntervalDuration !== undefined))
        throw unsupported();
      const config = options.config;
      if (config.pending) {
        const token = r.pending = {};
        r.state = 'recording';
        active.add(r);
        queue(r,() => {
          if (r.pending !== token) return;
          r.pending = null;
          r.state = 'inactive';
          active.delete(r);
          send(r,new ErrorEvent('error',{error:unsupported()}));
          send(r,new Event('stop'));
        });
        return;
      }
      if (video && (config.type === 'audio' || config.video === false) ||
          audio && !video && config.audio === false) throw unsupported();
      const container = config.container ?? 'webm';
      const mime = (video ? 'video' : 'audio')+'/'+container+';codecs='+[video && 'vp8',audio && 'opus'].filter(Boolean).join(',');
      Object.assign(r,rates(options,!!audio,!!video));
      r.state = 'recording';
      const session = r.session = recordingSession({
        input,slice,container,audioRate:r.audioRate,videoRate:r.videoRate,
        finish:reason => { if (r.session === session) finish(r,reason); },
        deliver(result,timecode) {
          queue(r,bytes => {
            if (!bytes) send(r,new ErrorEvent('error',{error:new DOMException('Encoding failed','UnknownError')}));
            const data = new Blob(bytes ? [bytes] : [],{type:mime});
            send(r,new BlobEvent('dataavailable',{data,timecode}));
          },result.catch(() => null));
        },
      });
      active.add(r);
      queue(r,() => {
        if (r.session === session) r.mime = mime;
        send(r,new Event('start'));
      },session.started);
    }
    stop() { finish(state(this)); }
    pause() {
      const r = state(this);
      if (!r.session) throw invalid();
      if (r.state === 'paused') return;
      r.session.pause();
      r.state = 'paused';
      fire(r,'pause');
    }
    resume() {
      const r = state(this);
      if (!r.session) throw invalid();
      if (r.state === 'recording') return;
      r.session.resume();
      r.state = 'recording';
      fire(r,'resume');
    }
    requestData() {
      const r = state(this);
      if (!r.session) throw invalid();
      r.session.request();
    }
  }
  const proto = MediaRecorder.prototype;
  for (const name of Object.getOwnPropertyNames(proto)) if (name !== 'constructor')
    Object.defineProperty(proto,name,{enumerable:true});
  Object.defineProperty(MediaRecorder,'isTypeSupported',{enumerable:true});
  Object.defineProperty(proto,Symbol.toStringTag,{value:'MediaRecorder',configurable:true});
  for (const type of ['start','stop','dataavailable','pause','resume','error']) eventTargets.defineHandler(proto,type,state);
  return {MediaRecorder,dispose() {
    for (const record of active) {
      record.pending = null;
      record.session?.close(true);
      record.session = null;
      record.state = 'inactive';
    }
    active.clear();
  }};
}

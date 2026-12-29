import {mediaFileTypeSupported, softwareCodecKind} from '../media/codec-support.js';
import {mimeSupported} from '../media/media-source-types.js';
import {recordingType} from '../media/recording-types.js';
import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';

const receivers = new WeakSet(), instances = new WeakMap();
const impliesCodec = new Set(['aac','mp3','mpeg','opus','flac','vorbis','wav','x-wav','wave',
  'ac3','eac3','x-flac','h264','h265','vp8','vp9','av1','av01','hevc','ogg-opus']);
const videoFields = {
  bitrate:'longlong',colorGamut:['srgb','p3','rec2020'],contentType:'string',framerate:'rate',
  hasAlphaChannel:'boolean',hdrMetadataType:['smpteSt2086','smpteSt2094-10','smpteSt2094-40'],
  height:'long',scalabilityMode:'string',spatialScalability:'boolean',transferFunction:['srgb','pq','hlg'],width:'long',
};
const audioFields = {bitrate:'longlong',channels:'string',contentType:'string',samplerate:'long',spatialRendering:'boolean'};
const requirements = ['required','optional','not-allowed'];
const token = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;

// MediaCapabilities describes one codec per track. Validate each input
// separately before consulting the decoder, append or recorder paths.
function parseContentType(value,kind,rtc,fail) {
  const [mime,...parameters] = value.split(';').map(t=>t.trim());
  const [type,subtype,extra] = mime.toLowerCase().split('/');
  if (/[\0\r\n]/.test(value) || extra !== undefined || !subtype || !token.test(subtype) ||
      type !== kind && type !== 'application') fail('Invalid content type');
  let codec;
  for (const param of parameters) {
    const m = /^([^=\s]+)\s*=\s*(?:"([^"]*)"|([^"\s]+))$/.exec(param);
    if (!m || !token.test(m[1]) || (m[3] !== undefined && !token.test(m[3]))) fail('Invalid MIME parameter');
    if (m[1].toLowerCase() !== 'codecs') {
      if (rtc && !['webm','ogg','mp4'].includes(subtype)) continue;
      fail('Expected a codec parameter');
    }
    if (codec !== undefined || !token.test(codec=m[2]??m[3])) fail('Expected one codec');
  }
  if (codec === undefined && !rtc && !impliesCodec.has(subtype)) fail('Missing codec');
  const codecKind = codec && softwareCodecKind(codec);
  if (codecKind && codecKind !== kind) fail('Codec has the wrong media type');
  return type === 'application' ? kind+value.slice(value.indexOf('/')) : value;
}

export function createMediaCapabilities({secure,worker=false,DOMException}) {
  let TypeErrorCtor=TypeError, PromiseCtor=Promise, objectProto, arrayProto;
  const error=message=>new TypeErrorCtor(message);
  const fail=message=>{throw error(message);};
  const string=value=>encodingString(value,(_,message)=>error(message));
  const dictionary = input => {
    if (input != null && typeof input !== 'object' && typeof input !== 'function') fail('Expected a dictionary');
  };
  function read(input,fields,required) {
    dictionary(input);
    const result={};
    for (const [key,convert] of Object.entries(fields)) {
      const v = input?.[key];
      if (v === undefined) {
        if (required.includes(key)) fail('Missing '+key);
        continue;
      }
      if (convert === 'boolean') result[key]=!!v;
      else if (convert === 'string') result[key]=string(v);
      else if (Array.isArray(convert)) {
        const name=string(v);
        if (!convert.includes(name)) fail('Invalid '+key);
        result[key]=name;
      } else {
        const n=geometryNumber(v,fail);
        if (convert==='rate') {
          if (!(n>0) || !Number.isFinite(n)) fail('Invalid frame rate');
          result[key]=n;
        } else result[key]=convert==='long' ? n>>>0 : Number(BigInt.asUintN(64,BigInt(Math.trunc(Number.isFinite(n)?n:0))));
      }
    }
    return result;
  }
  function keySystem(input,config) {
    const values=read(input,{distinctiveIdentifier:requirements,initDataType:'string',keySystem:'string',
      persistentState:requirements},['keySystem']);
    values.distinctiveIdentifier ??= 'optional';
    values.initDataType ??= '';
    values.persistentState ??= 'optional';
    const sessions=input.sessionTypes;
    if (sessions!==undefined) {
      const iterator=sessions?.[Symbol.iterator];
      if (typeof sessions==='string' || typeof iterator!=='function') fail('Expected session types');
      values.sessionTypes=Array.from({[Symbol.iterator]:()=>Reflect.apply(iterator,sessions,[])},string);
    }
    for (const kind of ['audio','video']) {
      const protection=input[kind];
      if (protection === undefined) continue;
      if (!config[kind]) fail('No corresponding track');
      dictionary(protection);
      const scheme=protection?.encryptionScheme, robustness=protection?.robustness;
      values[kind]={robustness:robustness===undefined?'':string(robustness),
        encryptionScheme:scheme==null?null:string(scheme)};
    }
    return values;
  }
  // Every field here has been converted to a primitive or fresh dictionary.
  // Do not return input references or a controller realm prototype.
  function expose(value) {
    if (value && typeof value === 'object') {
      for (const nested of Object.values(value)) expose(nested);
      Object.setPrototypeOf(value,Array.isArray(value)?arrayProto:objectProto);
    }
    return value;
  }
  function query(receiver,input,encode) {
    return new PromiseCtor(resolve=>{
      if (!receivers.has(receiver)) fail('Expected MediaCapabilities');
      dictionary(input);
      const config={};
      const audio=input?.audio, video=input?.video;
      if (audio!==undefined) config.audio=read(audio,audioFields,['contentType']);
      if (video!==undefined) config.video=read(video,videoFields,['bitrate','contentType','framerate','height','width']);
      const type=config.type=string(input?.type);
      const rtc=type==='webrtc', v=config.video, a=config.audio;
      if (!v && !a || !rtc && (encode ? type!=='record' : type!=='file' && type!=='media-source'))
        fail('Invalid media configuration');
      if (v && ((!rtc && (v.scalabilityMode!==undefined || v.spatialScalability!==undefined)) ||
          (rtc || encode) && (v.colorGamut!==undefined || v.transferFunction!==undefined || v.hdrMetadataType!==undefined)))
        fail('Inapplicable video configuration member');
      let supported=!rtc;
      for (const kind of ['audio','video']) {
        if (!config[kind]) continue;
        const mediaType=parseContentType(config[kind].contentType,kind,rtc,fail);
        if (encode) supported &&= !!recordingType(mediaType);
        else supported &&= type==='media-source' ? mimeSupported(mediaType,{requireCodecs:true}) : mediaFileTypeSupported(mediaType);
      }
      const drm = !encode ? input?.keySystemConfiguration : undefined;
      if (drm !== undefined) {
        if (rtc) fail('Key systems are unavailable for WebRTC');
        config.keySystemConfiguration=keySystem(drm,config);
        if (!secure) throw new DOMException('A secure context is required','SecurityError');
        if (worker) throw new DOMException('Key systems require a window','InvalidStateError');
        // No CDM is installed in the headless renderer.
        supported=false;
      }
      if (v) {
        // Both the CPU video surface and the VP8 recording path are SDR.
        if (!v.width || !v.height || v.hasAlphaChannel || v.hdrMetadataType ||
            v.colorGamut && v.colorGamut!=='srgb' || v.transferFunction && v.transferFunction!=='srgb') supported=false;
        if (encode && (v.width>16383 || v.height>16383 || v.width*v.height>16*1024*1024)) supported=false;
      }
      if (a?.spatialRendering || encode && a && Number(a.channels)>2) supported=false;
      // No power-efficient hardware path or frame performance database.
      const result={supported:!!supported,smooth:!!supported&&!v,powerEfficient:false,configuration:config};
      if (!encode) result.keySystemAccess=null;
      resolve(expose(result));
    });
  }
  class MediaCapabilities {
    constructor() { throw error('Illegal constructor'); }
    encodingInfo(configuration) { return query(this,configuration,true); }
    decodingInfo(configuration) { return query(this,configuration,false); }
  }
  const proto=MediaCapabilities.prototype;
  Object.defineProperty(proto,Symbol.toStringTag,{value:'MediaCapabilities',configurable:true});
  for (const key of ['encodingInfo','decodingInfo']) Object.defineProperty(proto,key,{enumerable:true});
  return {MediaCapabilities,initialize(global,navigator) {
    if (worker) Object.defineProperty(global,'MediaCapabilities',{value:MediaCapabilities,enumerable:false,writable:true,configurable:true});
    TypeErrorCtor=global.TypeError;
    PromiseCtor=global.Promise;
    objectProto=global.Object.prototype;
    arrayProto=global.Array.prototype;
    const instance=uncloneableFacade(Object.create(proto));
    instances.set(navigator,instance);
    receivers.add(instance);
    const get=Object.getOwnPropertyDescriptor({get mediaCapabilities(){
      return instances.get(this)??fail('Expected navigator');
    }},'mediaCapabilities').get;
    Object.defineProperty(Object.getPrototypeOf(navigator),'mediaCapabilities',{get,enumerable:true,configurable:true});
    Object.setPrototypeOf(proto,objectProto);
    for (const fn of [MediaCapabilities,proto.encodingInfo,proto.decodingInfo,get]) {
      Object.setPrototypeOf(fn,global.Function.prototype);
      markNative(fn,fn.name);
    }
  }};
}

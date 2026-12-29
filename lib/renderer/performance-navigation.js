import {uncloneableFacade} from './uncloneable.js';
import {createServerTiming} from './server-timing.js';
import {CLASSIC_SCRIPT_TYPES} from './script-types.js';
import {mediaFileTypeSupported} from '../media/codec-support.js';

// Resource Timing exposes a minimized MIME essence, including for navigation.
// Keep this projection separate from response headers and document selection.
function timingContentType(value) {
  if (!value) return '';
  const type=value.split(';',1)[0].trim().toLowerCase();
  if (!type) return '';
  if (CLASSIC_SCRIPT_TYPES.has(type)) return 'text/javascript';
  if (type==='text/json'||type==='application/json'||/^[\w!#$%&'*+.^|~`-]+\/[\w!#$%&'*+.^|~`-]*\+json$/.test(type))
    return 'application/json';
  if (type==='text/xml'||type==='application/xml'||(type.startsWith('application/')&&type.endsWith('+xml')))
    return 'application/xml';
  if (/^image\/(?:svg\+xml|png|apng|jpeg|pjpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|x-png)$/.test(type))
    return type;
  if (type.startsWith('text/'))
    return /^text\/(?:calendar|vcalendar|vcard|directory|ldif|qif|rtf|comma-separated-values|csv|tab-separated-values|tsv|ofx|vnd\.sun\.j2me\.app-descriptor|x-(?:calendar|vcalendar|vcard|qif|csv|vcf|ms-iqy|ms-odc|ms-rqy|ms-contact))$/.test(type)?'':type;
  return mediaFileTypeSupported(type)||type==='message/rfc822'||type==='multipart/related'||type==='multipart/x-mixed-replace'?type:'';
}

// Timing entries expose a coding category, never arbitrary header text.
const timingCodings = new Set(['br','dcb','dcz','deflate','gzip','zstd']);
function timingEncoding(value) {
  if (!value) return '';
  const coding = value.toLowerCase();
  if (timingCodings.has(coding)) return coding;
  return coding.includes(',') ? 'multiple' : '@unknown';
}

const resourceNumbers=['workerStart','workerRouterEvaluationStart','workerCacheLookupStart','redirectStart','redirectEnd','fetchStart','domainLookupStart','domainLookupEnd',
  'connectStart','connectEnd','secureConnectionStart','requestStart','responseStart','responseEnd',
  'transferSize','encodedBodySize','decodedBodySize','responseStatus','firstInterimResponseStart','finalResponseHeadersStart'];
const resourceStrings=['initiatorType','initiatorUrl','workerMatchedRouterSource','workerFinalRouterSource','deliveryType','nextHopProtocol','renderBlockingStatus','contentType','contentEncoding'];
const confidenceRecords = new WeakMap();
const randomizedTriggerRate = 0.1;
const lifecycle=['unloadEventStart','unloadEventEnd','domInteractive','domContentLoadedEventStart',
  'domContentLoadedEventEnd','domComplete','loadEventStart','loadEventEnd'];

// Records use private data shared with PerformanceEntry. Borrowed interface
// operations accept a genuine entry from another Window, but reject lookalikes.
export function createNavigationTiming({PerformanceEntry,entryData,global,clock,marks,url,metadata={}}){
  const error=()=>new (global().TypeError)('Illegal invocation');
  const state=(value,navigation=false)=>{
    const record=entryData.get(value);
    if(!record?.resource||navigation&&!record.navigation)throw error();
    return record;
  };
  const entryJSON=PerformanceEntry.prototype.toJSON;
  class PerformanceResourceTiming extends PerformanceEntry {
    constructor(){throw new (global().TypeError)('Illegal constructor');}
    toJSON(){
      const data=state(this),result=Reflect.apply(entryJSON,this,[]);
      for(const name of [...resourceStrings,...resourceNumbers])result[name]=data.resource[name];
      result.serverTiming=data.serverTiming();
      return result;
    }
  }
  const resourceJSON=PerformanceResourceTiming.prototype.toJSON;
  class PerformanceNavigationTiming extends PerformanceResourceTiming {
    constructor(){throw new (global().TypeError)('Illegal constructor');}
    toJSON(){
      const data=state(this,true),result=Reflect.apply(resourceJSON,this,[]);
      for(const name of [...lifecycle,'type','redirectCount','activationStart','criticalCHRestart','notRestoredReasons','confidence'])result[name]=data.navigation[name];
      return result;
    }
  }
  const members=(Constructor,properties,read)=>{
    for(const name of properties){
      const get=function(){return read(this,name);};
      Object.defineProperty(get,'name',{value:'get '+name,configurable:true});
      Object.defineProperty(Constructor.prototype,name,{get,enumerable:true,configurable:true});
    }
    Object.defineProperty(Constructor.prototype,Symbol.toStringTag,{value:Constructor.name,configurable:true});
    Object.defineProperty(Constructor.prototype,'toJSON',{enumerable:true});
  };
  members(PerformanceResourceTiming,[...resourceStrings,...resourceNumbers,'serverTiming'],(self,name)=>{
    const data=state(self);return name==='serverTiming'?data.serverTiming():data.resource[name];
  });
  members(PerformanceNavigationTiming,[...lifecycle,'type','redirectCount','activationStart','criticalCHRestart','notRestoredReasons','confidence'],
    (self,name)=>state(self,true).navigation[name]);
  const relative=epoch=>epoch?Math.max(0,Math.floor((epoch-clock.timeOrigin)*10)/10):0;
  // Worker globals share the Resource Timing interface and buffer, with
  // no navigation record or lifecycle timestamps on their own timeline.
  const {PerformanceServerTiming, bind} = createServerTiming(global);
  if(!marks)return {PerformanceResourceTiming,PerformanceServerTiming,resourceEntry};
  class PerformanceTimingConfidence {
    constructor() { throw new (global().TypeError)('Illegal constructor'); }
    toJSON() {
      const data = confidenceRecords.get(this);
      if (!data) throw error();
      return Object.setPrototypeOf({...data},global().ObjectPrototype);
    }
  }
  members(PerformanceTimingConfidence,['value','randomizedTriggerRate'],(self,name)=>{
    const data = confidenceRecords.get(self);
    if (!data) throw error();
    return data[name];
  });
  let confidence;
  function timingConfidence() {
    if (!marks.domInteractive) return null;
    if (!confidence) {
      // A navigation predating this renderer includes process startup.
      // Classify that transient condition only, then apply randomized
      // response once per navigation to prevent repeated-read averaging.
      const representative = clock.offset < 0 ? 'low' : 'high';
      const value = Math.random() < randomizedTriggerRate ? (Math.random() < 0.5 ? 'low' : 'high') : representative;
      confidence = {randomizedTriggerRate, value};
    }
    const item = uncloneableFacade(Object.create(PerformanceTimingConfidence.prototype));
    confidenceRecords.set(item, confidence);
    return item;
  }
  const requestStart=relative(metadata.requestStart),responseStart=relative(metadata.responseStart);
  // The transport currently supplies request/headers/body boundaries, but no
  // separate DNS, connection or TLS timestamps. Collapse unavailable phases
  // to fetchStart, without inventing durations or a negotiated protocol.
  const fetchStart=relative(metadata.redirectCount ? metadata.redirectEnd : metadata.fetchStart);
  for (const field of ['unloadEventStart','unloadEventEnd']) {
    if (metadata[field]) marks[field] = relative(metadata[field]);
  }
  const resource=Object.fromEntries(resourceNumbers.map(name=>[name,0]));
  Object.assign(resource,{initiatorType:'navigation',initiatorUrl:'',workerMatchedRouterSource:'',workerFinalRouterSource:'',deliveryType:'',nextHopProtocol:'',renderBlockingStatus:'non-blocking',
    contentType:timingContentType(metadata.contentType),contentEncoding:timingEncoding(metadata.contentEncoding),fetchStart,
    domainLookupStart:fetchStart,domainLookupEnd:fetchStart,connectStart:fetchStart,connectEnd:fetchStart,
    secureConnectionStart:relative(metadata.secureConnectionStart),
    requestStart,responseStart,finalResponseHeadersStart:responseStart,responseEnd:relative(metadata.responseEnd),
    redirectStart:relative(metadata.redirectStart),redirectEnd:relative(metadata.redirectEnd),
    transferSize:metadata.transferSize??0,encodedBodySize:metadata.encodedBodySize??0,decodedBodySize:metadata.decodedBodySize??0,
    responseStatus:metadata.responseStatus??0});
  const navigation={type:['navigate','reload','back_forward','prerender'].includes(metadata.type)?metadata.type:'navigate',
    redirectCount:metadata.redirectCount??0,get activationStart(){return marks.activationStart??0},criticalCHRestart:0,notRestoredReasons:null,
    get confidence(){return timingConfidence();}};
  for(const name of lifecycle)Object.defineProperty(navigation,name,{get:()=>marks[name]??0});
  const entry=uncloneableFacade(Object.create(PerformanceNavigationTiming.prototype));
  entryData.set(entry,{name:url,entryType:'navigation',startTime:0,get duration(){return marks.loadEventEnd??0;},
    resource,navigation,serverTiming:bind(metadata.serverTiming)});
  function resourceEntry(timing) {
    const startTime = Math.max(0, clock.relative(timing.started));
    const end = Math.max(startTime, relative(timing.end));
    const phase = epoch => Math.min(end, Math.max(startTime, relative(epoch)));
    const redirected = timing.allowed && timing.redirectEnd != null;
    const fetchStart = redirected ? phase(timing.fetchStart ?? timing.redirectEnd) : startTime;
    const start = timing.allowed ? fetchStart : 0;
    const responseStart = timing.allowed ? phase(timing.responseStart) : 0;
    // Build each resource record directly. Creating a zeroed entry list
    // first allocates a key/value pair for every field on every response.
    const resource = {
      workerRouterEvaluationStart:0,workerCacheLookupStart:0,workerMatchedRouterSource:'',workerFinalRouterSource:'',
      initiatorUrl:timing.initiatorUrl??'',workerStart:0,redirectStart:redirected ? startTime : 0,redirectEnd:redirected ? phase(timing.redirectEnd) : 0,
      secureConnectionStart:0,firstInterimResponseStart:0,
      initiatorType:timing.kind==='image'?'img':timing.kind==='svg-image'?'image':timing.kind==='stylesheet'?'link':timing.kind,
      deliveryType:timing.cached?'cache':'',nextHopProtocol:'',renderBlockingStatus:timing.blocking?'blocking':'non-blocking',
      contentType:timingContentType(timing.contentType),contentEncoding:timingEncoding(timing.contentEncoding),
      fetchStart,domainLookupStart:start,domainLookupEnd:start,connectStart:start,connectEnd:start,
      requestStart:timing.allowed?phase(timing.requestStart):0,responseStart,finalResponseHeadersStart:responseStart,
      responseEnd:end,transferSize:timing.transferSize??0,encodedBodySize:timing.encodedBodySize??0,
      decodedBodySize:timing.decodedBodySize??0,responseStatus:timing.responseStatus??0,
    };
    const result=uncloneableFacade(Object.create(PerformanceResourceTiming.prototype));
    entryData.set(result,{name:timing.name,entryType:'resource',startTime,duration:end-startTime,
      resource,serverTiming:bind(timing.allowed && timing.serverTiming)});
    return result;
  }
  return {PerformanceResourceTiming,PerformanceNavigationTiming,PerformanceServerTiming,PerformanceTimingConfidence,entry,resourceEntry};
}

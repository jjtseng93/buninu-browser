import {uncloneableFacade} from './uncloneable.js';

const resourceNumbers=['workerStart','redirectStart','redirectEnd','fetchStart','domainLookupStart','domainLookupEnd',
  'connectStart','connectEnd','secureConnectionStart','requestStart','responseStart','responseEnd',
  'transferSize','encodedBodySize','decodedBodySize','responseStatus','firstInterimResponseStart','finalResponseHeadersStart'];
const resourceStrings=['initiatorType','deliveryType','nextHopProtocol','renderBlockingStatus','contentType','contentEncoding'];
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
      for(const name of [...lifecycle,'type','redirectCount','activationStart','criticalCHRestart','notRestoredReasons'])result[name]=data.navigation[name];
      return result;
    }
  }
  const members=(Constructor,properties,read)=>{
    for(const name of properties)Object.defineProperty(Constructor.prototype,name,{
      get(){return read(this,name);},enumerable:true,configurable:true,
    });
    Object.defineProperty(Constructor.prototype,Symbol.toStringTag,{value:Constructor.name,configurable:true});
    Object.defineProperty(Constructor.prototype,'toJSON',{enumerable:true});
  };
  members(PerformanceResourceTiming,[...resourceStrings,...resourceNumbers,'serverTiming'],(self,name)=>{
    const data=state(self);return name==='serverTiming'?data.serverTiming():data.resource[name];
  });
  members(PerformanceNavigationTiming,[...lifecycle,'type','redirectCount','activationStart','criticalCHRestart','notRestoredReasons'],
    (self,name)=>state(self,true).navigation[name]);
  const relative=epoch=>epoch?Math.max(0,Math.floor((epoch-clock.timeOrigin)*10)/10):0;
  const requestStart=relative(metadata.requestStart),responseStart=relative(metadata.responseStart);
  // The transport currently supplies request/headers/body boundaries, but no
  // separate DNS, connection or TLS timestamps. Collapse unavailable phases
  // to fetchStart, without inventing durations or a negotiated protocol.
  const fetchStart=metadata.redirectCount?relative(metadata.redirectEnd):0;
  const resource=Object.fromEntries(resourceNumbers.map(name=>[name,0]));
  Object.assign(resource,{initiatorType:'navigation',deliveryType:'',nextHopProtocol:'',renderBlockingStatus:'non-blocking',
    contentType:metadata.contentType??'',contentEncoding:metadata.contentEncoding??'',fetchStart,
    domainLookupStart:fetchStart,domainLookupEnd:fetchStart,connectStart:fetchStart,connectEnd:fetchStart,
    requestStart,responseStart,finalResponseHeadersStart:responseStart,responseEnd:relative(metadata.responseEnd),
    redirectStart:relative(metadata.redirectStart),redirectEnd:relative(metadata.redirectEnd),
    transferSize:metadata.transferSize??0,encodedBodySize:metadata.encodedBodySize??0,decodedBodySize:metadata.decodedBodySize??0,
    responseStatus:metadata.responseStatus??0});
  const navigation={type:['navigate','reload','back_forward','prerender'].includes(metadata.type)?metadata.type:'navigate',
    redirectCount:metadata.redirectCount??0,activationStart:0,criticalCHRestart:0,notRestoredReasons:null};
  for(const name of lifecycle)Object.defineProperty(navigation,name,{get:()=>marks[name]??0});
  let serverTiming;
  const entry=uncloneableFacade(Object.create(PerformanceNavigationTiming.prototype));
  entryData.set(entry,{name:url,entryType:'navigation',startTime:0,get duration(){return marks.loadEventEnd??0;},
    resource,navigation,serverTiming:()=>serverTiming??=Object.freeze(Object.setPrototypeOf([],global().ArrayPrototype))});
  return {PerformanceResourceTiming,PerformanceNavigationTiming,entry};
}

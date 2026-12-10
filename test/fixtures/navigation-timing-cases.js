(async()=>{
 const result={},error=fn=>{try{return fn()}catch(e){return e.name}},first=performance.getEntriesByType('navigation')[0];
 result.early=first?{count:performance.getEntriesByType('navigation').length,type:first.type,start:first.startTime,duration:first.duration,interactive:first.domInteractive,loadEnd:first.loadEventEnd,name:first.name,entryType:first.entryType}:null;
 const deliveries=[];
 const observer=new PerformanceObserver(list=>deliveries.push(list.getEntries().map(e=>[e===first,e.entryType,e.loadEventEnd>0])));
 observer.observe({type:'navigation',buffered:true});
 await new Promise(resolve=>addEventListener('load',()=>setTimeout(resolve,40),{once:true}));
 const nav=performance.getEntriesByType('navigation')[0];
 result.types=['PerformanceEntry','PerformanceResourceTiming','PerformanceNavigationTiming'].map(n=>[n,typeof window[n],window[n]?error(()=>new window[n]()):null]);
 result.supported=PerformanceObserver.supportedEntryTypes.includes('navigation');result.deliveries=deliveries;
 if(nav){
  result.shape=[nav===first,nav instanceof PerformanceNavigationTiming,nav instanceof PerformanceResourceTiming,nav instanceof PerformanceEntry,Object.getPrototypeOf(PerformanceNavigationTiming)===PerformanceResourceTiming,Object.getPrototypeOf(PerformanceResourceTiming)===PerformanceEntry,Object.getPrototypeOf(nav)===PerformanceNavigationTiming.prototype,Reflect.ownKeys(nav).map(String),Object.prototype.toString.call(nav),nav.initiatorType];
  result.phases=[nav.domInteractive>0,nav.domContentLoadedEventStart>=nav.domInteractive,nav.domContentLoadedEventEnd>=nav.domContentLoadedEventStart,nav.domComplete>=nav.domContentLoadedEventEnd,nav.loadEventStart>=nav.domComplete,nav.loadEventEnd>=nav.loadEventStart,nav.duration===nav.loadEventEnd,nav.toJSON().duration===nav.duration];
  result.brands=['domInteractive','type'].map(n=>error(()=>Object.getOwnPropertyDescriptor(PerformanceNavigationTiming.prototype,n).get.call({})));
  result.resourceBrand=error(()=>Object.getOwnPropertyDescriptor(PerformanceResourceTiming.prototype,'initiatorType').get.call({}));
  result.entryBrand=error(()=>Object.getOwnPropertyDescriptor(PerformanceEntry.prototype,'entryType').get.call({}));
  result.json=nav.toJSON();result.keys=Object.keys(nav.toJSON());
  performance.clearResourceTimings();result.retained=performance.getEntriesByType('navigation')[0]===nav;
  const originalName=nav.name;history.replaceState(null,'','#changed');result.historyName=nav.name===originalName;
 }
 observer.disconnect();
 const frame=document.createElement('iframe');document.body.append(frame);
 const blank=frame.contentWindow.performance.getEntriesByType('navigation');result.blank=blank.map(e=>[e.name,e.entryType]);
 const ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html><script>window.early=performance.getEntriesByType("navigation").map(e=>[e.name,e.duration,e.loadEventEnd])<\/script>';await ready;
 const other=frame.contentWindow,child=other.performance.getEntriesByType('navigation')[0];
 result.frame=[other.early,child?.name,child?.loadEventEnd>0,other.PerformanceNavigationTiming!==PerformanceNavigationTiming];
 if(child&&nav){
  result.foreign=[Object.getOwnPropertyDescriptor(PerformanceEntry.prototype,'name').get.call(child),Object.getOwnPropertyDescriptor(PerformanceNavigationTiming.prototype,'type').get.call(child),Object.getPrototypeOf(other.PerformanceNavigationTiming.prototype.toJSON.call(nav))===other.Object.prototype,Object.getPrototypeOf(other.performance.getEntries())===other.Array.prototype];
  result.clone=error(()=>structuredClone(nav));
  const saved=nav.name;Object.defineProperty(nav,'name',{get(){throw Error('own name')}});Object.defineProperty(nav,'entryType',{get(){throw Error('own type')}});
  result.private=[error(()=>performance.getEntriesByType('navigation')[0]===nav),error(()=>performance.getEntriesByName(saved,'navigation')[0]===nav),error(()=>nav.toJSON().name===saved)];
 }
 window.probeResult=result;
})().catch(e=>window.probeResult={error:String(e),stack:e.stack});
(async()=>{
 if(performance.memory===undefined){window.probeResult={missing:true};return}
 const rows=[],memory=performance.memory,proto=Object.getPrototypeOf(memory),fields=['totalJSHeapSize','usedJSHeapSize','jsHeapSizeLimit'];
 const run=(name,fn)=>{try{rows.push({name,value:fn()})}catch(error){rows.push({name,error:error.name,message:error.message})}};
 const shapeError=(error,realm=globalThis)=>[error.name,Object.getPrototypeOf(error)===realm.TypeError.prototype,error.constructor===realm.TypeError];
 run('surface',()=>[typeof MemoryInfo,Object.prototype.toString.call(memory),Object.keys(memory),Object.getOwnPropertyNames(memory),Object.getOwnPropertyNames(proto),Object.getPrototypeOf(proto)===Object.prototype,memory.constructor===Object,Object.isExtensible(memory)]);
 run('freshSnapshot',()=>[performance.memory!==memory,Object.getPrototypeOf(performance.memory)===proto,...fields.map(key=>memory[key]===performance.memory[key])]);
 run('numericValues',()=>fields.map(key=>[typeof memory[key],Number.isFinite(memory[key]),Number.isInteger(memory[key]),memory[key]>0]));
 run('numericOrdering',()=>memory.usedJSHeapSize<=memory.totalJSHeapSize&&memory.totalJSHeapSize<=memory.jsHeapSizeLimit);
 run('tagDescriptor',()=>{const d=Object.getOwnPropertyDescriptor(proto,Symbol.toStringTag);return [d.value,d.writable,d.enumerable,d.configurable]});
 const getters=fields.map(key=>Object.getOwnPropertyDescriptor(proto,key).get);
 for(const [index,key]of fields.entries()){
  run(key+'-descriptor',()=>{const d=Object.getOwnPropertyDescriptor(proto,key),fn=d.get;return [d.enumerable,d.configurable,d.set===undefined,fn.name,fn.length,Object.getPrototypeOf(fn)===Function.prototype,Object.hasOwn(fn,'prototype'),fn.toString()]});
  for(const receiver of [null,{},Object.create(proto),new Proxy(memory,{get(){throw 15},getPrototypeOf(){throw 16}})])try{getters[index].call(receiver)}catch(error){rows.push({name:key+'-receiver',value:shapeError(error)})}
 }
 run('enumeration',()=>{const keys=[];for(const key in memory)keys.push(key);return keys});
 run('readOnly',()=>{const before=memory.usedJSHeapSize;memory.usedJSHeapSize=7;return [memory.usedJSHeapSize===before,!Object.hasOwn(memory,'usedJSHeapSize')]});
 run('expando',()=>{memory.extra=7;return [memory.extra,Object.keys(memory)]});
 const descriptor=Object.getOwnPropertyDescriptor(Performance.prototype,'memory'),getMemory=descriptor.get;
 run('performanceGetter',()=>[descriptor.enumerable,descriptor.configurable,descriptor.set===undefined,getMemory.name,getMemory.length,Object.getPrototypeOf(getMemory)===Function.prototype]);
 try{getMemory.call({})}catch(error){rows.push({name:'performanceReceiver',value:shapeError(error)})}
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;const other=frame.contentWindow,foreign=other.performance.memory,foreignProto=Object.getPrototypeOf(foreign),foreignGetMemory=Object.getOwnPropertyDescriptor(other.Performance.prototype,'memory').get;
 run('realmSeparation',()=>[proto!==foreignProto,Object.getPrototypeOf(foreignProto)===other.Object.prototype]);
 run('foreignReceiver',()=>getters[0].call(foreign)===foreign.totalJSHeapSize);
 try{Object.getOwnPropertyDescriptor(foreignProto,'totalJSHeapSize').get.call({})}catch(error){rows.push({name:'foreignGetterError',value:shapeError(error,other)})}
 run('borrowedPerformanceGetter',()=>[Object.getPrototypeOf(foreignGetMemory.call(performance))===foreignProto,Object.getPrototypeOf(getMemory.call(other.performance))===proto,Object.getPrototypeOf(foreignGetMemory.call(performance))===proto,Object.getPrototypeOf(getMemory.call(other.performance))===foreignProto]);
 let cloneReads=0;Object.defineProperty(memory,'cloneGetter',{enumerable:true,get(){cloneReads++;throw 21}});try{structuredClone({memory})}catch(error){rows.push({name:'uncloneable',value:[error.name,cloneReads]})}
 const saved=TypeError;try{globalThis.TypeError=function(){throw 'override'};try{getters[0].call({})}catch(error){rows.push({name:'capturedTypeError',value:Object.getPrototypeOf(error)===saved.prototype})}}finally{globalThis.TypeError=saved}
 for(const type of ['classic','module']){
  const url=URL.createObjectURL(new Blob(['postMessage({has:"memory" in performance,global:typeof MemoryInfo})'],{type:'text/javascript'}));
  const worker=new Worker(url,{type});const result=await new Promise((resolve,reject)=>{worker.onmessage=event=>resolve(event.data);worker.onerror=reject});worker.terminate();URL.revokeObjectURL(url);rows.push({name:type+'Worker',value:result});
 }
 frame.remove();window.probeResult=rows;
})()

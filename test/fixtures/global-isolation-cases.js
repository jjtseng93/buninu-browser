export async function isolationCases(){
 const results={};
 function describeGlobal(){
   let owner=globalThis,depth=0;
   while(owner&&!Object.hasOwn(owner,'crossOriginIsolated')){owner=Object.getPrototypeOf(owner);depth++}
   const d=owner&&Object.getOwnPropertyDescriptor(owner,'crossOriginIsolated');
   const result={value:globalThis.crossOriginIsolated,type:typeof globalThis.crossOriginIsolated,depth:owner?depth:null,own:Object.hasOwn(globalThis,'crossOriginIsolated')};
   if(!d)return result;
   result.descriptor=[d.enumerable,d.configurable,typeof d.get,typeof d.set,'value' in d,d.get?.name,d.get?.length,Object.getPrototypeOf(d.get)===Function.prototype,Function.prototype.toString.call(d.get).includes('[native code]')];
   result.receivers=[];
   for(const [name,self] of [['global',globalThis],['undefined',undefined],['null',null],['object',{}],['inherited',Object.create(globalThis)],['proxy',new Proxy(globalThis,{})],['prototype',Object.getPrototypeOf(globalThis)]]){
     try{result.receivers.push([name,'value',d.get.call(self)])}catch(e){result.receivers.push([name,'error',e.name,Object.getPrototypeOf(e)===TypeError.prototype])}
   }
   result.reflectSet=Reflect.set(globalThis,'crossOriginIsolated',true);
   try{Function('crossOriginIsolated=true')();result.sloppy=globalThis.crossOriginIsolated}catch(e){result.sloppy=e.name}
   try{Function('"use strict";crossOriginIsolated=true')();result.strict='returned'}catch(e){result.strict=e.name}
   result.beforeOverride=globalThis.crossOriginIsolated;
   Object.defineProperty(globalThis,'crossOriginIsolated',{value:'own',writable:true,configurable:true});
   result.override=globalThis.crossOriginIsolated;
   if(owner===globalThis)Object.defineProperty(globalThis,'crossOriginIsolated',d);else delete globalThis.crossOriginIsolated;
   return result;
 }
 results.window=describeGlobal();
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
 const other=frame.contentWindow,d=Object.getOwnPropertyDescriptor(window,'crossOriginIsolated'),foreign=Object.getOwnPropertyDescriptor(other,'crossOriginIsolated');
 results.frame=[other.crossOriginIsolated,typeof other.crossOriginIsolated,!!foreign];
 if(d&&foreign)results.borrowed=[d.get.call(other),foreign.get.call(window),d.get!==foreign.get,Object.getPrototypeOf(foreign.get)===other.Function.prototype];
 if(d)results.framesAlias=d.get.call(frames);
 const opaque=document.createElement('iframe'),opaqueReady=new Promise(resolve=>opaque.onload=resolve);
 opaque.setAttribute('sandbox','allow-scripts');opaque.srcdoc='<!doctype html>';document.body.appendChild(opaque);await opaqueReady;
 if(d)try{results.opaqueBorrow=['value',d.get.call(opaque.contentWindow)]}catch(e){results.opaqueBorrow=['error',e.name]}
 try{results.opaqueDirect=['value',opaque.contentWindow.crossOriginIsolated]}catch(e){results.opaqueDirect=['error',e.name]}
 for(const type of ['classic','module']){
  const url=URL.createObjectURL(new Blob(['postMessage(('+describeGlobal.toString()+')())'],{type:'text/javascript'})),worker=new Worker(url,{type});
  try{results[type+'Worker']=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message))})}finally{worker.terminate();URL.revokeObjectURL(url)}
 }
 return results;
}

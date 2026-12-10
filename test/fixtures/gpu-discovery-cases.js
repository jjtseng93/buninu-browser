(async()=>{
 const rows=[],run=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message,local:e.constructor===TypeError})}};
 if(!navigator.gpu){window.probeResult={missing:true};return}
 const gpu=navigator.gpu,features=gpu.wgslLanguageFeatures;
 await run('surface',()=>[Object.prototype.toString.call(gpu),Object.getOwnPropertyNames(GPU.prototype),Object.getOwnPropertyNames(WGSLLanguageFeatures.prototype),Object.keys(gpu),gpu===navigator.gpu,features===gpu.wgslLanguageFeatures]);
 // Available extensions are backend-dependent. Compare set consistency and
 // binding behavior; do not claim Chromium's compiler extensions in Buninu.
 await run('capabilities',()=>[gpu.getPreferredCanvasFormat(),Number.isInteger(features.size),features.size===[...features].length,[...features].every(x=>typeof x==='string')]);
 await run('adapter',async()=>{const a=await gpu.requestAdapter();return a===null?null:[a.info.vendor,a.info.architecture,a.info.device,a.info.description,[...a.features]]});
 for(const arg of [undefined,null,0,'',{}, {powerPreference:'invalid'}, {powerPreference:undefined}, {powerPreference:'low-power'}, {forceFallbackAdapter:true}, {featureLevel:'compatibility'}, {featureLevel:'invalid'}])await run('options-'+JSON.stringify(arg),async()=>{const p=gpu.requestAdapter(arg);return[Object.getPrototypeOf(p)===Promise.prototype,(await p)===null]});
 await run('conversion-order',async()=>{const log=[];await gpu.requestAdapter({get featureLevel(){log.push('featureLevel');return{toString(){log.push('level string');return'core'}}},get powerPreference(){log.push('powerPreference');return{toString(){log.push('power string');return'low-power'}}},get forceFallbackAdapter(){log.push('forceFallbackAdapter');return false},get xrCompatible(){log.push('xrCompatible');return false}});return log});
 for(const method of ['getPreferredCanvasFormat','requestAdapter'])await run(method+'-receiver',async()=>{let p;try{p=gpu[method].call({})}catch(e){return['sync',e.name,e.constructor===TypeError]}try{await p;return'resolved'}catch(e){return['async',e.name,e.constructor===TypeError]}});
 await run('feature-iterator',()=>{const i=features.values(),p=Object.getPrototypeOf(i),base=Object.getPrototypeOf(p);return[Object.prototype.toString.call(i),Object.getOwnPropertyNames(p),Object.getOwnPropertySymbols(p).map(String),Object.getOwnPropertyNames(base),Object.prototype.toString.call(base),features.keys===features.values,features[Symbol.iterator]===features.values]});
 const f=document.createElement('iframe'),ready=new Promise(r=>f.onload=r);f.srcdoc='<!doctype html>';document.body.append(f);await ready;const other=f.contentWindow;
 await run('foreign',()=>[GPU.prototype!==other.GPU.prototype,Object.getPrototypeOf(other.GPU.prototype.requestAdapter.call(gpu))===Promise.prototype,Object.getPrototypeOf(gpu.requestAdapter.call(other.navigator.gpu))===other.Promise.prototype]);
 await run('foreign-feature-iterator',()=>Object.getPrototypeOf(features.values.call(other.navigator.gpu.wgslLanguageFeatures))===Object.getPrototypeOf(other.navigator.gpu.wgslLanguageFeatures.values()));
 for(const C of [GPU,WGSLLanguageFeatures])await run('construct-'+C.name,()=>{try{new C()}catch(e){return[e.name,e.constructor===TypeError]}});
 for(const [type,names]of [[GPU,['wgslLanguageFeatures','getPreferredCanvasFormat','requestAdapter']],[WGSLLanguageFeatures,['size','entries','forEach','has','keys','values']]])for(const name of names){
  await run(type.name+'-'+name+'-shape',()=>{const d=Object.getOwnPropertyDescriptor(type.prototype,name),fn=d.get??d.value;return[fn.name,fn.length,d.enumerable,d.configurable,d.writable??null,typeof d.set,fn.toString(),Object.getPrototypeOf(fn)===Function.prototype,Object.hasOwn(fn,'prototype')]});
 }
 await run('feature-set-aliases',()=>[features.keys!==features.values,features.values===features[Symbol.iterator],features.has('not_an_extension'),features.add===undefined,features.delete===undefined,features.clear===undefined]);
 await run('feature-forEach',()=>{const a=[];const self={};features.forEach(function(v,k,set){a.push([v===k,set===features,this===self])},self);return[a.length===features.size,a.every(x=>x.every(Boolean))]});
 for(const name of ['entries','forEach','has','keys','values'])await run('feature-'+name+'-receiver',()=>{try{features[name].call(new Proxy(features,{}),()=>{})}catch(e){return[e.name,e.constructor===TypeError]}});
 await run('feature-has-missing',()=>{try{features.has()}catch(e){return[e.name,e.constructor===TypeError]}});
 await run('feature-has-symbol',()=>{try{features.has(Symbol())}catch(e){return[e.name,e.constructor===TypeError]}});
 await run('feature-forEach-missing',()=>{try{features.forEach()}catch(e){return[e.name,e.constructor===TypeError]}});
 await run('author-exceptions',async()=>{const marker={},result=[];for(const options of [{get featureLevel(){throw marker}},{featureLevel:{toString(){throw marker}}},{get forceFallbackAdapter(){throw marker}},{get powerPreference(){throw marker}},{powerPreference:{toString(){throw marker}}}])try{await gpu.requestAdapter(options)}catch(e){result.push(e===marker)}try{features.has({toString(){throw marker}})}catch(e){result.push(e===marker)}return result});
 await run('wrong-receiver-before-arguments',async()=>{let reads=0;try{await gpu.requestAdapter.call({}, {get featureLevel(){reads++;return'core'}})}catch(e){return[reads,e.constructor===TypeError]}});
 for(const [name,value]of [['GPU',gpu],['features',features],['iterator',features.values()]])await run('clone-'+name,()=>{let reads=0;Object.defineProperty(value,'extra',{enumerable:true,get(){reads++;throw 3}});try{structuredClone(value)}catch(e){return[e.name,reads]}});
 await run('foreign-errors',async()=>{const result=[];try{await other.GPU.prototype.requestAdapter.call({})}catch(e){result.push(e.constructor===other.TypeError)}try{other.WGSLLanguageFeatures.prototype.has.call({})}catch(e){result.push(e.constructor===other.TypeError)}return result});
 await run('captured-constructors',async()=>{const SavedTypeError=TypeError,SavedPromise=Promise;try{globalThis.TypeError=globalThis.Promise=function(){throw 25};const p=gpu.requestAdapter(12);try{await p}catch(e){return[e.constructor===SavedTypeError,Object.getPrototypeOf(p)===SavedPromise.prototype]}}finally{globalThis.TypeError=SavedTypeError;globalThis.Promise=SavedPromise}});
 f.remove();
 for(const type of ['classic','module'])await run(type+'Worker',async()=>{const url=URL.createObjectURL(new Blob(['postMessage(["gpu" in navigator,typeof GPU,typeof WGSLLanguageFeatures,navigator.gpu?.getPreferredCanvasFormat()])'],{type:'text/javascript'})),w=new Worker(url,{type});try{return await new Promise((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=reject})}finally{w.terminate();URL.revokeObjectURL(url)}});
 window.probeResult=rows;
})().catch(e=>{window.probeResult={fatal:e.name,message:e.message}});

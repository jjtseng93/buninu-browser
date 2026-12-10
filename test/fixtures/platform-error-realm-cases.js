(async()=>{
 const rows=[];
 const shape=(error,realm=globalThis)=>({errorName:error.name,error:error instanceof realm.Error,typed:error instanceof realm[error.name],prototype:Object.getPrototypeOf(error)===realm[error.name].prototype,constructor:error.constructor===realm[error.name],stack:typeof error.stack,stackPresent:typeof error.stack==='string'&&error.stack.length>0});
 const run=(name,fn,realm)=>{try{fn();rows.push({name,success:true})}catch(error){rows.push({name,...shape(error,realm)})}};
 for(const key of ['webdriver','plugins','mimeTypes','userAgent','languages'])run('Navigator.'+key,()=>Object.getOwnPropertyDescriptor(Navigator.prototype,key).get.call({}));
 for(const name of ['Navigator','Screen','Performance','PluginArray','MimeTypeArray'])run('new '+name,()=>new globalThis[name]());
 run('canPlayType',()=>HTMLMediaElement.prototype.canPlayType.call({},'audio/x-m4a'));
 run('Storage.key',()=>Storage.prototype.key.call({},0));
 const iframe=document.createElement('iframe'),ready=new Promise(resolve=>iframe.onload=resolve);iframe.srcdoc='<!doctype html>';document.body.appendChild(iframe);await ready;const other=iframe.contentWindow;
 run('foreignNavigatorGetter',()=>Object.getOwnPropertyDescriptor(other.Navigator.prototype,'plugins').get.call({}),other);
 run('foreignPerformanceGetter',()=>Object.getOwnPropertyDescriptor(other.Performance.prototype,'timeOrigin').get.call({}),other);
 run('foreignNewNavigator',()=>new other.Navigator(),other);
 run('foreignStorageMethod',()=>other.Storage.prototype.key.call({},0),other);
 const getter=Object.getOwnPropertyDescriptor(Navigator.prototype,'plugins').get;
 let stored;try{getter.call({})}catch(e){stored=e}
 const original=TypeError.prototype.name;TypeError.prototype.name='ChangedTypeError';rows.push({name:'prototypeMutation',value:stored.name});TypeError.prototype.name=original;

 for(const name of ['Crypto','SubtleCrypto','CryptoKey','Storage','TrustedTypePolicyFactory','TrustedTypePolicy','TrustedHTML','TrustedScript','TrustedScriptURL','ValidityState'])run('new '+name,()=>new globalThis[name]());
 run('TrustedTypes.badCallback',()=>trustedTypes.createPolicy('bad-callback',{createHTML:1}));
 const emptyPolicy=trustedTypes.createPolicy('empty-policy',{});
 run('TrustedTypes.missingCallback',()=>emptyPolicy.createHTML('x'));
 const originalTypeError=TypeError;
 try{globalThis.TypeError=function(){throw 'replaced TypeError'};let caught;try{getter.call({})}catch(e){caught=e}rows.push({name:'capturedTypeError',value:Object.getPrototypeOf(caught)===originalTypeError.prototype})}finally{globalThis.TypeError=originalTypeError}
 const sentinel=new other.TypeError('foreign author error');
 const policy=trustedTypes.createPolicy('throwing-author',{createHTML(){throw sentinel}});
 let caught;try{policy.createHTML('x')}catch(e){caught=e}rows.push({name:'authorErrorIdentity',value:[caught===sentinel,Object.getPrototypeOf(caught)===other.TypeError.prototype]});
 for(const thrown of [null,undefined,17,{marker:true},new other.TypeError('conversion')]){
  let caught=false;try{trustedTypes.createPolicy({toString(){throw thrown}},{})}catch(e){caught=e===thrown}
  rows.push({name:'authorConversionIdentity',value:caught});
 }
 try{await crypto.subtle.digest.call({},'SHA-256',new Uint8Array())}catch(e){rows.push({name:'SubtleCrypto.rejection',...shape(e)})}
 try{await other.crypto.subtle.digest.call({},'SHA-256',new Uint8Array())}catch(e){rows.push({name:'foreignSubtleCrypto.rejection',...shape(e,other)})}
 iframe.remove();window.probeResult=rows;
})()
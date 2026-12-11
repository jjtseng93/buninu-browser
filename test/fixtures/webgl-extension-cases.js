(async()=>{
 const rows=[],O=Object,T=TypeError;
 const add=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message})}};
 const gl=document.createElement('canvas').getContext('webgl'),gl2=document.createElement('canvas').getContext('webgl2');
 if(!gl){window.probeResult=[{name:'webgl',value:false}];return;}
 const shape=(e,w=window)=>{if(!e)return null;const p=O.getPrototypeOf(e);return[O.prototype.toString.call(e),O.getOwnPropertyNames(e),p&&O.getOwnPropertyNames(p),O.getPrototypeOf(p)===w.Object.prototype,e.constructor===w.Object,O.isExtensible(e),O.isExtensible(p),p&&O.getOwnPropertyDescriptor(p,Symbol.toStringTag)]};
 for(const name of ['WEBGL_debug_renderer_info','OES_element_index_uint']){
  const e=gl.getExtension(name);
  await add(name+'-shape',()=>shape(e));
  await add(name+'-identity',()=>[e===gl.getExtension(name),e===gl.getExtension(name.toLowerCase()),e===gl.getExtension(name.toUpperCase())]);
  await add(name+'-clone',()=>{try{structuredClone(e);return 'cloned'}catch(e){return e.name}});
 }
 const e=gl.getExtension('WEBGL_debug_renderer_info'),p=O.getPrototypeOf(e);
 await add('no-interface-globals',()=>[typeof WebGLDebugRendererInfo,typeof WEBGL_debug_renderer_info,typeof OESElementIndexUint]);
 await add('constants',()=>['UNMASKED_VENDOR_WEBGL','UNMASKED_RENDERER_WEBGL'].map(k=>[e[k],O.getOwnPropertyDescriptor(e,k)??null,O.getOwnPropertyDescriptor(p,k)??null,Reflect.set(e,k,0)]));
 await add('extension-parameters',()=>[typeof gl.getParameter(e.UNMASKED_VENDOR_WEBGL),typeof gl.getParameter(e.UNMASKED_RENDERER_WEBGL),gl.getError()===gl.NO_ERROR]);
 await add('separate-contexts',()=>{const other=document.createElement('canvas').getContext('webgl').getExtension('WEBGL_debug_renderer_info');return[e!==other,O.getPrototypeOf(e)===O.getPrototypeOf(other)]});
 await add('mutable-prototype',()=>{p.probe=7;const out=[e.probe,Reflect.deleteProperty(p,'probe')];e.expando=9;out.push(e.expando,Reflect.deleteProperty(e,'expando'));return out});
 await add('conversion-order',()=>{const seen=[],value={get [Symbol.toPrimitive](){seen.push('get');return hint=>{seen.push(hint);return 'WEBGL_debug_renderer_info'}}};return[gl.getExtension(value)===e,seen]});
 await add('invalid-conversion',()=>[Symbol(),{[Symbol.toPrimitive](){return Symbol()}}].map(value=>{try{gl.getExtension(value);return 'no error'}catch(e){return[O.getPrototypeOf(e)===T.prototype,e.name]}}));
 await add('author-conversion',()=>{const reason={};try{gl.getExtension({toString(){throw reason}})}catch(e){return e===reason}});
 await add('invalid-receiver',()=>{let touched=false;try{WebGLRenderingContext.prototype.getExtension.call({},{toString(){touched=true;return ''}})}catch(e){return[O.getPrototypeOf(e)===T.prototype,touched]}});
 await add('webgl2-debug',()=>gl2?shape(gl2.getExtension('WEBGL_debug_renderer_info')):null);
 await add('webgl2-core-extension',()=>gl2?[gl2.getExtension('OES_element_index_uint')===null,!gl2.getSupportedExtensions().includes('OES_element_index_uint')]:null);
 const frame=document.createElement('iframe');document.body.appendChild(frame);const w=frame.contentWindow,foreign=w.document.createElement('canvas').getContext('webgl');
 await add('foreign-shape',()=>shape(foreign.getExtension('WEBGL_debug_renderer_info'),w));
 await add('foreign-operation',()=>{const x=w.WebGLRenderingContext.prototype.getExtension.call(gl,'WEBGL_debug_renderer_info');return[x===e,O.getPrototypeOf(x)===p,shape(x)]});
 await add('foreign-receiver',()=>{const x=WebGLRenderingContext.prototype.getExtension.call(foreign,'WEBGL_debug_renderer_info');return[x===foreign.getExtension('WEBGL_debug_renderer_info'),shape(x,w),O.getPrototypeOf(x)!==p]});
 await add('foreign-conversion-error',()=>{try{w.WebGLRenderingContext.prototype.getExtension.call(gl,Symbol());return 'no error'}catch(e){return[O.getPrototypeOf(e)===w.TypeError.prototype,O.getPrototypeOf(e)===T.prototype]}});
 await add('captured-intrinsics',()=>{const old=window.Object,oldT=window.TypeError;let count=0;try{window.Object=window.TypeError=function(){count++;throw Error('author')};const x=document.createElement('canvas').getContext('webgl').getExtension('WEBGL_debug_renderer_info');let error;try{gl.getExtension(Symbol())}catch(e){error=e}return[O.getPrototypeOf(x)===p,O.getPrototypeOf(error)===oldT.prototype,count]}finally{window.Object=old;window.TypeError=oldT}});
 frame.remove();window.probeResult=rows;
})();

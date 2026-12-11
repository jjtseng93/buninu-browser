(async()=>{
 const rows=[];
 for(const type of ['classic','module']){
  const value=await new Promise((resolve,reject)=>{
   const code=`const gl=new OffscreenCanvas(2,2).getContext('webgl'),e=gl.getExtension('WEBGL_debug_renderer_info'),p=Object.getPrototypeOf(e);let clone;try{structuredClone(e);clone='cloned'}catch(e){clone=e.name}postMessage([Object.prototype.toString.call(e),Object.getOwnPropertyNames(e),Object.getPrototypeOf(p)===Object.prototype,e.constructor===Object,e===gl.getExtension('webgl_debug_renderer_info'),e.UNMASKED_RENDERER_WEBGL,typeof gl.getParameter(e.UNMASKED_RENDERER_WEBGL),clone]);`;
   const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),worker=new Worker(url,{type});
   worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message))};
  });rows.push({name:type,value});
 }
 window.probeResult=rows;
})();
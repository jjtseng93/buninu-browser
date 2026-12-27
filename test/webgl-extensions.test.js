import {test, expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('WebGL extension interfaces match Chromium shape, identity, conversion and realm ownership', async () => {
  const source = readFileSync(new URL('./fixtures/webgl-extension-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/webgl-extension-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://webgl-extensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('WebGL extension fixture did not finish');
  } finally { host.close(); }
}, 20000);

test('extension prototypes are mutable within a document and isolated across navigation', async () => {
  const host = new RendererHost();
  try {
    for (const path of ['first','next']) {
      await host.call('loadDocument', {url:'https://webgl-extensions.test/'+path, source:'<!doctype html>'});
      expect(await host.call('evaluate', `(()=>{
        const gl=document.createElement('canvas').getContext('webgl');
        const ext=gl.getExtension('WEBGL_debug_renderer_info'),p=Object.getPrototypeOf(ext);
        const clean=ext.extensionMarker===undefined;p.extensionMarker=7;
        const another=document.createElement('canvas').getContext('webgl').getExtension('WEBGL_debug_renderer_info');
        return [clean,another.extensionMarker,ext!==another,Object.prototype.extensionMarker===undefined,
          typeof gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),gl.getError()===gl.NO_ERROR];
      })()`)).toEqual([true,7,true,true,'string',true]);
    }
  } finally { host.close(); }
}, 15000);

test('Worker extensions preserve brands, constants, cached identity and clone rejection', async () => {
  const source = readFileSync(new URL('./fixtures/webgl-extension-worker-cases.js', import.meta.url), 'utf8');
  const oracle = JSON.parse(readFileSync(new URL('./fixtures/webgl-extension-worker-results.json', import.meta.url), 'utf8'));
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://webgl-extensions.test/', source:'<!doctype html><body><script>'+source+'</script>'});
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = await host.call('evaluate', 'window.probeResult || null');
      if (!result) { await Bun.sleep(20); continue; }
      expect(result).toEqual(oracle);
      return;
    }
    throw Error('Worker extension fixture did not finish');
  } finally { host.close(); }
}, 20000);

test('loss locks a WebGL canvas until its loss event is canceled and state is restored',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://graphics.test/',source:'<!doctype html>'});
    for(const type of ['webgl','webgl2']){
      const got=await host.call('evaluate',`(async()=>{
        const canvas=document.createElement('canvas');
        const gl=canvas.getContext('${type}',{xrCompatible:true});
        gl.clearColor(1,0,0,1);
        const ext=gl.getExtension('WEBGL_lose_context');
        const signal=new Promise(resolve=>canvas.addEventListener('webglcontextlost',e=>{
          e.preventDefault();resolve([e.isTrusted,e.cancelable,e instanceof WebGLContextEvent]);
        }));
        ext.loseContext();
        let reason;
        try{await gl.makeXRCompatible()}catch(e){reason=e.name;}
        const first=[gl.isContextLost(),gl.getError(),gl.getError(),gl.drawingBufferWidth,
          gl.getContextAttributes(),gl.createTexture(),canvas.getContext('2d'),reason,await signal];
        const restored=new Promise(resolve=>canvas.addEventListener('webglcontextrestored',e=>resolve(e.isTrusted)));
        ext.restoreContext();
        const event=await restored;
        return [first,event,gl.isContextLost(),gl===canvas.getContext('${type}'),gl.drawingBufferWidth,
            gl.getContextAttributes().xrCompatible,[...gl.getParameter(gl.COLOR_CLEAR_VALUE)],gl.getError()];
      })()`);
      expect(got).toEqual([[true,0x9242,0,0,null,null,null,'InvalidStateError',[true,true,true]],
        true,false,true,300,false,[0,0,0,0],0]);
    }
  }finally{host.close();}
},15000);

test('a virtual XR adapter is opt-in and secure, with independent device and context lifetimes',async()=>{
  for(const enabled of [false,true]){
    const host=new RendererHost({args:enabled?['--buninu-virtual-xr']:[]});
    try{
      for(const scheme of ['http','https']){
        await host.call('loadDocument',{url:scheme+'://graphics.test/',source:'<!doctype html>'});
        const present=enabled&&scheme==='https';
        expect(await host.call('evaluate',"'xr' in navigator")).toBe(present);
        if(!present)continue;
        expect(await host.call('evaluate',`(async()=>{
          const xr=navigator.xr;
          const init={supportedModes:['immersive-vr']};
          const before=await xr.isSessionSupported('immersive-vr');
          const controller=await xr.test.simulateDeviceConnection(init);
          init.supportedModes.length=0;
          const gl=new OffscreenCanvas(2,2).getContext('webgl',{xrCompatible:true});
          const on=await xr.isSessionSupported('immersive-vr');
          const attributes=gl.getContextAttributes();
          attributes.xrCompatible=false;
          await controller.disconnect();
          const after=await xr.isSessionSupported('immersive-vr');
          const other=new OffscreenCanvas(2,2).getContext('webgl',{xrCompatible:true});
          let error;
          try{await other.makeXRCompatible()}catch(e){error=e.name}
          return [xr instanceof XRSystem,before,on,after,gl.getContextAttributes().xrCompatible,
            other.getContextAttributes().xrCompatible,error];
        })()`)).toEqual([true,false,true,false,true,false,'InvalidStateError']);
      }
    }finally{host.close();}
  }
},15000);

test('an OffscreenCanvas worker can recover from canceled WebGL loss with a fresh backing store',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://graphics.test/',source:'<!doctype html>'});
    const script=`
      const canvas=new OffscreenCanvas(2,2),gl=canvas.getContext('webgl');
      const ext=gl.getExtension('WEBGL_lose_context');
      canvas.addEventListener('webglcontextlost',event=>{
        event.preventDefault();
        canvas.width=4;
        ext.restoreContext();
      });
      canvas.addEventListener('webglcontextrestored',()=>{
        gl.clearColor(0,1,0,1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const data=new Uint8Array(4);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,data);
        postMessage([gl.drawingBufferWidth,...data]);
      });
      ext.loseContext();
    `;
    const result=await host.call('evaluate',`new Promise((resolve,reject)=>{
      const worker=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(script)}],{type:'text/javascript'})));
      worker.onmessage=e=>{worker.terminate();resolve(e.data);};
      worker.onerror=e=>reject(Error(e.message));
    })`);
    expect(result).toEqual([4,0,255,0,255]);
  }finally{host.close();}
},15000);

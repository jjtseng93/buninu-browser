import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(expression){
  const host=new RendererHost({args:['--buninu-virtual-xr']});
  try{
    await host.call('loadDocument',{url:'https://graphics.test/',source:'<!doctype html><canvas></canvas>'});
    let value=await host.call('evaluate','globalThis.result=(async()=>{'+expression+'})()');
    for(let i=0;i<2&&value===undefined;i++)value=await host.call('evaluate','result');
    return value;
  }finally{host.close();}
}

test('rigid transforms keep canonical geometry independent of exposed matrix bytes',async()=>{
  expect(await run(`
    const t=new XRRigidTransform({x:2,y:3},{z:2,w:0});
    const matrix=t.matrix;
    matrix[12]=24;
    const same=t.matrix===matrix;
    const inverse=t.inverse;
    structuredClone(matrix.buffer,{transfer:[matrix.buffer]});
    let error;
    try{new XRRigidTransform({},{w:0})}catch(e){error=e.name}
    return [same,t.position instanceof DOMPointReadOnly,t.orientation.z,
      inverse.inverse===t,inverse.matrix[12],t.matrix[12],t.matrix instanceof Float32Array,error];
  `)).toEqual([true,true,1,true,2,2,true,'InvalidStateError']);
},25000);

const setup=`
  const xr=navigator.xr;
  const projectionMatrix=[1,0,0,0,0,1,0,0,0,0,-1,-1,0,0,-.2,0];
  const views=['left','right'].map((eye,i)=>({eye,projectionMatrix,resolution:{width:16,height:12},
    viewOffset:{position:[i-.5,0,0]}}));
  const device=await xr.test.simulateDeviceConnection({supportedModes:['immersive-vr'],
    views,viewerOrigin:{position:[4,3,2]},supportedFeatures:['viewer','local','local-floor']});
  const gl=document.querySelector('canvas').getContext('webgl',{xrCompatible:true});
  const create=()=>xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']});
  const error=promise=>promise.then(()=>null,e=>e.name);
  const denied=await error(create());
  const session=await new Promise(resolve=>xr.test.simulateUserActivation(()=>resolve(create())));
  const layer=new XRWebGLLayer(session,gl);
  const local=await session.requestReferenceSpace('local');
  session.updateRenderState({baseLayer:layer});
`;

test('virtual sessions gate presentation and sample both eyes once per frame',async()=>{
  expect(await run(setup+`
    const busy=await error(create());
    const unsupported=await error(session.requestReferenceSpace('unbounded'));
    const initial=session.renderState.baseLayer;
    let called=false,previous;
    const samples=await new Promise(resolve=>{
      session.requestAnimationFrame((time,frame)=>{
        previous=frame;
        session.cancelAnimationFrame(cancel);
        device.setViewerOrigin({position:[7,0,0]});
        const pose=frame.getViewerPose(local);
        const port=layer.getViewport(pose.views[1]);
        session.requestAnimationFrame((now,next)=>resolve([
          session.renderState.baseLayer===layer,frame.session===session,
          pose.views[0].transform.position.x,pose.views[1].transform.position.x,
          port.x,port.width,layer.framebufferHeight,next.getViewerPose(local).transform.position.x,
          time<=now,frame.predictedDisplayTime===time,
        ]));
      });
      const cancel=session.requestAnimationFrame(()=>{called=true});
    });
    let inactive;
    try{previous.getViewerPose(local)}catch(e){inactive=e.name}
    let ended=false;
    session.onend=e=>{ended=e instanceof XRSessionEvent&&e.session===session&&e.isTrusted};
    await device.disconnect();
    return [denied,busy,unsupported,initial,...samples,called,inactive,ended,await error(session.end())];
  `)).toEqual(['SecurityError','InvalidStateError','NotSupportedError',null,
    true,true,3.5,4.5,16,16,12,7,true,true,false,'InvalidStateError',true,'InvalidStateError']);
},25000);

test('input snapshots keep their list identity and release removed controllers',async()=>{
  expect(await run(setup+`
    const sourceList=session.inputSources;
    const events=[];
    session.oninputsourceschange=e=>events.push([e.added.length,e.removed.length,
      Object.isFrozen(e.added),e instanceof XRInputSourcesChangeEvent]);
    for(const type of ['selectstart','select','selectend']){
      session.addEventListener(type,e=>events.push([type,e.frame.session===session,
        e.inputSource===sourceList[0],e.frame.getPose(e.inputSource.targetRaySpace,local).transform.position.x]));
    }
    const controller=device.simulateInputSourceConnection({handedness:'left',targetRayMode:'tracked-pointer',
      pointerOrigin:{position:[3,2,1]},supportedButtons:[{buttonType:'grip'}],selectionClicked:true});
    const next=()=>new Promise(done=>session.requestAnimationFrame(done));
    await next();
    const [source]=sourceList;
    controller.updateButtonState({buttonType:'grip',pressed:true});
    await next();
    const pressed=source.gamepad.buttons[1].pressed;
    controller.disconnect();
    await next();
    const stable=session.inputSources===sourceList;
    await session.end();
    return [stable,pressed,source.gamepad.connected,sourceList.length,events];
  `)).toEqual([true,true,false,0,[[1,0,true,true],['selectstart',true,true,3],['select',true,true,3],
    ['selectend',true,true,3],[0,1,true,true]]]);
},25000);

test('opaque XR framebuffers are writable only during presentation and keep their bindings',async()=>{
  expect(await run(setup+`
    const target=gl.FRAMEBUFFER;
    const fbo=layer.framebuffer;
    gl.bindFramebuffer(target,fbo);
    gl.deleteFramebuffer(fbo);
    const unchanged=gl.getError()===gl.INVALID_OPERATION&&gl.getParameter(gl.FRAMEBUFFER_BINDING)===fbo;
    gl.clear(gl.COLOR_BUFFER_BIT);
    const blocked=gl.getError()===gl.INVALID_FRAMEBUFFER_OPERATION;
    const valid=await new Promise(done=>session.requestAnimationFrame(()=>{
      gl.clear(gl.COLOR_BUFFER_BIT);
      done(gl.getError()===gl.NO_ERROR&&gl.checkFramebufferStatus(target)===gl.FRAMEBUFFER_COMPLETE);
    }));
    await session.end();
    return [unchanged,blocked,valid,gl.checkFramebufferStatus(target)===gl.FRAMEBUFFER_UNSUPPORTED];
  `)).toEqual([true,true,true,true]);
},25000);

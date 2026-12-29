// Opt-in virtual displays for embedders and automation. No hardware or
// device permissions are granted by this provider. An inline session can
// also run with only the non-tracking viewer reference space.
import {types} from 'node:util';
import {xrTransforms} from './xr-transforms.js';
import {xrSpaces} from './xr-spaces.js';
import {xrInput} from './xr-input.js';
import {xrLayers} from './xr-layers.js';
import {virtualXRContext} from './webgl/interfaces.js';

export function createVirtualXR({eventTargets,Event,DOMException,typeError,queueTask,point,schedule,invoke,userActive,trackingAllowed}){
  const token={},devices=new Map(),sessions=new WeakMap(),renders=new WeakMap();
  const active=new Set();
  const modes=new Set(['inline','immersive-vr','immersive-ar']);
  const features=new Set(['viewer','local','local-floor','bounded-floor','unbounded','secondary-views']);
  const fail=message=>{throw typeError(message)};
  const check=(map,self)=>map.get(self)??fail('Illegal invocation');
  const invalid=message=>{throw new DOMException(message,'InvalidStateError')};
  const unsupported=message=>{throw new DOMException(message,'NotSupportedError')};
  const finite=v=>Number.isFinite(+v)?+v:fail('Expected a finite number');
  function mode(value){
    if(typeof value==='symbol'||!modes.has(value=String(value)))fail('Invalid XR session mode');
    return value;
  }
  let pageArray,pageFloats,pageIndices,visible=true;
  const floats=values=>Object.setPrototypeOf(new Float32Array(values),pageFloats);
  const freeze=list=>Object.freeze(Object.setPrototypeOf(list,pageArray));
  function attributes(ctor,slots,names){
    for(const name of names)Object.defineProperty(ctor.prototype,name,{
      enumerable:true,configurable:true,get(){return check(slots,this)[name];},
    });
  }
  const api={token,eventTargets,DOMException,typeError,point,floats,freeze,check,attributes,sessions,glInfo:virtualXRContext};
  const geometry=api.geometry=xrTransforms(api);
  const spaces=xrSpaces(api),graphics=xrLayers(api,spaces.views);
  const {identity,fromDevice}=geometry;
  const mono={eye:'none',offset:identity,observer:false,width:1,height:1};
  const fire=(target,event)=>eventTargets.dispatchTrusted(target,event);
  const changed=()=>new Promise(resolve=>queueTask(()=>{
    if(trackingAllowed())fire(system,new Event('devicechange'));
    resolve();
  }));
  function viewInfo(source){
    const eye=String(source.eye);
    if(!['none','left','right'].includes(eye))fail('Invalid view eye');
    const projection=Array.from(source.projectionMatrix,finite);
    if(projection.length!==16)fail('Expected a projection matrix');
    const width=finite(source.resolution?.width),height=finite(source.resolution?.height);
    if(width<=0||height<=0)fail('Invalid view size');
    const fov=source.fieldOfView;
    const tangent=k=>Math.tan(finite(fov[k])*Math.PI/180);
    const angles=fov?[tangent('leftDegrees'),tangent('rightDegrees'),tangent('upDegrees'),tangent('downDegrees')]:null;
    let mask=null;
    if(source.visibilityMask){
      const vertices=Array.from(source.visibilityMask.vertices,finite);
      const indices=Array.from(source.visibilityMask.indices,finite);
      if(vertices.length%2||indices.length%3||indices.some(i=>!Number.isInteger(i)||i<0||i>=vertices.length/2))
        fail('Invalid visibility mask');
      mask={vertices,indices};
    }
    return {eye,projection,angles,mask,width,height,offset:fromDevice(source.viewOffset)??identity,observer:!!source.isFirstPersonObserver};
  }
  function bounds(list){
    return Array.from(list??[],p=>({x:finite(p.x),z:finite(p.z)}));
  }
  function deviceInfo(options,modes){
    const scale=finite(options.defaultFramebufferScale??1);
    if(scale<=0)fail('Invalid device scale');
    return {modes,inputs:new Set(),viewer:fromDevice(options.viewerOrigin),floor:fromDevice(options.floorOrigin),
      features:new Set(options.supportedFeatures??[]),emulated:!!options.emulatedPosition,
      views:Array.from(options.views??[],viewInfo),secondary:Array.from(options.secondaryViews??[],viewInfo),
      blend:String(options.environmentBlendMode??'opaque'),interaction:String(options.interactionMode??'screen-space'),
      rates:Array.from(options.supportedFrameRates??[],finite),bounds:bounds(options.boundsCoordinates),scale};
  }
  const inlineDevice=deviceInfo({},new Set(['inline']));
  inlineDevice.viewer=identity;
  inlineDevice.emulated=true;
  function lookup(controller){
    return devices.get(controller)??invalid('Device disconnected');
  }
  const affected=device=>[...active].filter(state=>state.device===device);
  const input=xrInput(api,spaces,{Event,fire,affected,arm});
  class FakeXRDevice {
    constructor(key){if(key!==token)fail('Illegal constructor');}
    get defaultFramebufferScale_(){return lookup(this).scale;}
    setViewerOrigin(value,emulatedPosition=false){
      if(!value)fail('Expected a viewer origin');
      const device=lookup(this);
      device.viewer=fromDevice(value);device.emulated=!!emulatedPosition;
    }
    clearViewerOrigin(){lookup(this).viewer=null;}
    setFloorOrigin(value){lookup(this).floor=fromDevice(value);}
    clearFloorOrigin(){lookup(this).floor=null;}
    setBoundsGeometry(value){lookup(this).bounds=bounds(value);}
    setViews(views,secondaryViews=[]){
      const device=lookup(this);
      const primary=Array.from(views,viewInfo),secondary=Array.from(secondaryViews,viewInfo);
      device.views=primary;
      device.secondary=secondary;
      for(const state of affected(device))if(state.immersive){
        state.viewsChanged=true;
        arm(state);
      }
    }
    simulateInputSourceConnection(init){return input.connect(lookup(this),init);}
    simulateVisibilityChange(state){
      if(!['visible','hidden','visible-blurred'].includes(state))fail('Invalid visibility');
      for(const s of affected(lookup(this)))queueTask(()=>{
        s.deviceVisibility=state;
        updateVisibility(s);
      });
    }
    simulateResetPose(){
      for(const state of affected(lookup(this)))queueTask(()=>{
        if(state.ended)return;
        for(const referenceSpace of state.references)if(spaces.typeOf(referenceSpace).type!=='viewer')
          fire(referenceSpace,new XRReferenceSpaceEvent('reset',{referenceSpace}));
      });
    }
    async disconnect(){
      const device=lookup(this);
      devices.delete(this);
      await Promise.all([changed(),...affected(device).map(finish)]);
    }
  }
  // Synthetic activation applies to this virtual system alone.
  let activeUntil=-Infinity;
  class XRTest {
    constructor(key){if(key!==token)fail('Illegal constructor');}
    simulateUserActivation(callback){
      if(this!==test||typeof callback!=='function')fail('Expected an activation callback');
      activeUntil=performance.now()+5000;
      callback();
    }
    async simulateDeviceConnection(options){
      if(this!==test)fail('Illegal invocation');
      const supported=new Set(Array.from(options?.supportedModes??[],mode));
      if(!supported.size)fail('Expected supported session modes');
      const device=new FakeXRDevice(token);
      devices.set(device,deviceInfo(options,supported));
      await changed();
      return device;
    }
    async disconnectAllDevices(){
      if(this!==test)fail('Illegal invocation');
      await Promise.all([...devices.keys()].map(controller=>controller.disconnect()));
    }
  }
  const test=new XRTest(token);
  const sessionEvents=new WeakMap(),spaceEvents=new WeakMap();
  function updateVisibility(s){
    const next=!s.immersive&&!visible?'hidden':s.deviceVisibility;
    if(s.ended||s.visibilityState===next)return;
    s.visibilityState=next;
    fire(s.session,new XRSessionEvent('visibilitychange',{session:s.session}));
    arm(s);
  }
  function documentVisibility(value){
    visible=value;
    for(const s of active)if(!s.immersive)updateVisibility(s);
  }
  const masks=new WeakMap();
  class XRVisibilityMaskChangeEvent extends Event {
    constructor(type,init){
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const {session,eye,index,vertices,indices}=init??{};
      check(sessions,session);
      if(!['left','right','none'].includes(eye)||index===undefined||
        !types.isFloat32Array(vertices)||!types.isUint32Array(indices))fail('Invalid visibility mask event');
      masks.set(this,{session,eye,index:index>>>0,vertices,indices});
    }
  }
  attributes(XRVisibilityMaskChangeEvent,masks,['session','eye','index','vertices','indices']);
  function reportVisibilityMasks(s,previous){
    const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
    for(const [index,{eye,mask}] of s.views.entries()){
      const before=previous[index]?.mask;
      if(before===mask||before&&mask&&equal(before.vertices,mask.vertices)&&equal(before.indices,mask.indices))continue;
      const vertices=floats(mask?.vertices??[]);
      const indices=Object.setPrototypeOf(new Uint32Array(mask?.indices??[]),pageIndices);
      fire(s.session,new XRVisibilityMaskChangeEvent('visibilitymaskchange',{session:s.session,eye,index,vertices,indices}));
      if(s.ended)break;
    }
  }
  class XRSessionEvent extends Event {
    constructor(type,init){
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const session=init?.session;
      check(sessions,session);
      sessionEvents.set(this,{session});
    }
  }
  attributes(XRSessionEvent,sessionEvents,['session']);
  class XRReferenceSpaceEvent extends Event {
    constructor(type,init){
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const referenceSpace=init?.referenceSpace,transform=init?.transform??null;
      if(!spaces.typeOf(referenceSpace).type)fail('Expected a reference space');
      if(transform!==null)geometry.raw(transform);
      spaceEvents.set(this,{referenceSpace,transform});
    }
  }
  attributes(XRReferenceSpaceEvent,spaceEvents,['referenceSpace','transform']);
  class XRRenderState {
    constructor(key){if(key!==token)fail('Illegal constructor');}
  }
  attributes(XRRenderState,renders,['depthNear','depthFar','inlineVerticalFieldOfView','baseLayer','passthroughFullyObscured']);
  function publish(s,render){
    s.render=render;
    s.renderState??=new XRRenderState(token);
    renders.set(s.renderState,render);
  }
  function currentViews(s){
    if(!s.immersive)return [mono];
    const {views,secondary}=s.device;
    if(!views.length)return [{...mono,projection:[1,0,0,0,0,1,0,0,0,0,-1,-1,0,0,-0.2,0]}];
    return s.features.includes('secondary-views')?views.concat(secondary):views;
  }
  // Schedule only while work remains. A pending layer assignment is
  // committed before choosing callbacks, never halfway through a frame.
  function arm(s){
    if(s.delivering||s.armed||s.ended||s.visibilityState==='hidden'||!s.pending&&!(s.render.baseLayer&&(s.callbacks.size||s.inputsPending||s.viewsChanged)))return;
    s.armed=true;
    schedule(time=>{
      s.armed=false;
      if(s.ended||s.visibilityState==='hidden')return;
      if(s.pending){publish(s,s.pending);s.pending=null;}
      if(!s.render.baseLayer)return;
      // Announce masks on the first display frame even for views supplied
      // at connection, then notify only when their geometry changes.
      const previous=s.lastViews??[];
      if(s.viewsChanged){s.viewsChanged=false;s.views=currentViews(s);}
      s.lastViews=s.views;
      s.delivering=true;
      s.timestamp=time;
      const callbacks=[...s.callbacks];
      const {frame,apiFrame}=spaces.makeFrame(s,time);
      try{
        if(s.views!==previous)reportVisibilityMasks(s,previous);
        if(!s.ended&&s.inputsPending)input.sample(s,time);
        for(const [id,callback] of callbacks){
          if(!s.callbacks.delete(id))continue;
          invoke(callback,time,apiFrame);
        }
      }finally{
        frame.active=false;
        graphics.flush(s);
        s.delivering=false;
        if(s.pending){publish(s,s.pending);s.pending=null;}
        arm(s);
      }
    });
  }
  function finish(s){
    if(s.delivering)graphics.flush(s);
    s.ended=true;
    active.delete(s);
    s.callbacks.clear();
    s.references.clear();
    s.pending=null;
    input.dispose(s);
    graphics.dispose(s);
    return new Promise(resolve=>queueTask(()=>{
      fire(s.session,new XRSessionEvent('end',{session:s.session}));
      resolve();
    }));
  }
  class XRSession extends eventTargets.EventTarget {
    constructor(key){if(key!==token)fail('Illegal constructor');super();}
    async end(){
      const s=check(sessions,this);
      if(s.ended)invalid('Session already ended');
      await finish(s);
    }
    async requestReferenceSpace(type){
      const s=check(sessions,this);
      if(s.ended)invalid('Session ended');
      return spaces.reference(s,String(type));
    }
    requestAnimationFrame(callback){
      const s=check(sessions,this);
      if(typeof callback!=='function')fail('Expected a callback');
      if(s.ended)return 0;
      const id=++s.next;
      s.callbacks.set(id,callback);
      arm(s);
      return id;
    }
    cancelAnimationFrame(handle){
      check(sessions,this).callbacks.delete(handle>>>0);
    }
    updateRenderState(init=undefined){
      const s=check(sessions,this);
      const next={...(s.pending??s.render)};
      const baseLayer=init?.baseLayer;
      if(baseLayer!==undefined){
        if(baseLayer!==null&&check(graphics.layers,baseLayer).state!==s)invalid('Layer belongs to another session');
        next.baseLayer=baseLayer;
      }
      if(init?.passthroughFullyObscured!==undefined&&s.immersive)next.passthroughFullyObscured=!!init.passthroughFullyObscured;
      const near=init?.depthNear,far=init?.depthFar,fov=init?.inlineVerticalFieldOfView;
      if(near!==undefined)next.depthNear=Math.max(0,finite(near));
      if(far!==undefined)next.depthFar=Math.max(0,finite(far));
      if(fov!==undefined){
        if(s.immersive)invalid('Cannot set an inline field of view on an immersive session');
        next.inlineVerticalFieldOfView=Math.max(.01,Math.min(Math.PI-.01,finite(fov)));
      }
      if(s.ended)invalid('Session ended');
      s.pending=next;
      arm(s);
    }
    async updateTargetFrameRate(rate){
      const s=check(sessions,this);
      rate=finite(rate);
      if(s.ended||!s.immersive)invalid('Frame rate unavailable');
      if(!s.device.rates.includes(rate))throw typeError('Unsupported frame rate');
      if(s.frameRate===rate)return;
      s.frameRate=rate;
      queueTask(()=>{if(!s.ended)fire(this,new XRSessionEvent('frameratechange',{session:this}));});
    }
  }
  attributes(XRSession,sessions,['inputSources','trackedSources','renderState','visibilityState','enabledFeatures',
    'environmentBlendMode','interactionMode','frameRate','supportedFrameRates','isSystemKeyboardSupported']);
  for(const name of ['end','visibilitychange','visibilitymaskchange','frameratechange','selectstart','select','selectend',
    'squeezestart','squeeze','squeezeend','inputsourceschange'])eventTargets.defineHandler(XRSession.prototype,name);
  function selectDevice(name){
    for(const device of devices.values())if(device.modes.has(name))return device;
    return name==='inline'?inlineDevice:null;
  }
  class XRSystem extends eventTargets.EventTarget {
    constructor(key){if(key!==token)fail('Illegal constructor');super();}
    get test(){
      if(this!==system)fail('Illegal invocation');
      return test;
    }
    async isSessionSupported(value){
      if(this!==system)fail('Illegal invocation');
      const name=mode(value);
      if(name!=='inline'&&!trackingAllowed())throw new DOMException('XR spatial tracking disabled','SecurityError');
      return !!selectDevice(name);
    }
    async requestSession(value,init=undefined){
      if(this!==system)fail('Illegal invocation');
      const name=mode(value),immersive=name!=='inline';
      const required=Array.from(init?.requiredFeatures??[],String);
      const optional=Array.from(init?.optionalFeatures??[],String);
      const viewerOnly=!immersive&&[...required,...optional].every(feature=>feature==='viewer');
      if(!viewerOnly&&!userActive()&&performance.now()>=activeUntil)
        throw new DOMException('XR session requires user activation','SecurityError');
      if(immersive&&[...active].some(s=>s.immersive))invalid('Immersive session in progress');
      const device=trackingAllowed()?selectDevice(name):immersive?null:inlineDevice;
      if(!device)unsupported('No matching XR device');
      const enabled=new Set(immersive?['viewer','local']:['viewer']);
      const supports=feature=>enabled.has(feature)||features.has(feature)&&device.features.has(feature)
        &&(immersive||feature==='local'||feature==='local-floor');
      for(const feature of required){
        if(!supports(feature))unsupported('Required feature unavailable');
        enabled.add(feature);
      }
      for(const feature of optional)if(supports(feature))enabled.add(feature);
      const session=new XRSession(token),rates=immersive?device.rates:[];
      const s={session,device,immersive,features:[...enabled],enabledFeatures:freeze([...enabled]),
        deviceVisibility:'visible',visibilityState:!immersive&&!visible?'hidden':'visible',environmentBlendMode:device.blend,interactionMode:device.interaction,
        inputs:new Map(),actions:[],inputsPending:immersive&&device.inputs.size>0,
        inputSources:input.list(),trackedSources:input.list(),isSystemKeyboardSupported:false,ended:false,next:0,
        frameRate:rates[0]??null,supportedFrameRates:rates.length?floats(rates):null,
        scales:[],references:new Set(),layers:new Set(),callbacks:new Map()};
      s.views=currentViews(s);
      publish(s,{passthroughFullyObscured:null,depthNear:.1,depthFar:1000,inlineVerticalFieldOfView:immersive?null:Math.PI/2,baseLayer:null});
      sessions.set(session,s);
      active.add(s);
      return session;
    }
  }
  eventTargets.defineHandler(XRSystem.prototype,'devicechange');
  const system=new XRSystem(token);
  const interfaces={XRSystem,XRTest,FakeXRDevice,XRSession,XRSessionEvent,XRReferenceSpaceEvent,XRVisibilityMaskChangeEvent,XRRenderState,
    XRRigidTransform:geometry.XRRigidTransform,...spaces.interfaces,...graphics.interfaces,...input.interfaces};
  for(const [name,ctor] of Object.entries(interfaces)){
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
    for(const key of Object.getOwnPropertyNames(ctor.prototype))
      if(key!=='constructor')Object.defineProperty(ctor.prototype,key,{enumerable:true});
  }
  return {system,interfaces,documentVisibility,available:()=>devices.size>0&&trackingAllowed(),initialize(global,isVisible){
    visible=isVisible;
    pageIndices=global.Uint32Array.prototype;
    input.initialize(global);
    pageArray=global.Array.prototype;
    pageFloats=global.Float32Array.prototype;
  }};
}

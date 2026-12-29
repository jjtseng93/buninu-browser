// Device access is independently gated by the embedding application, the
// document's inherited permissions policy and explicit per-origin decisions.
import {deviceCapabilities,selectDeviceSettings,supportedConstraints,trackConstraints} from './capture-constraints.js';
import {virtualCamera,virtualMicrophone} from './virtual-capture.js';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';

const navigators=new WeakMap(), receivers=new WeakMap(), info=new WeakMap();
export const isMediaDeviceInfo=value=>info.has(value);
const ids=new Map();
const discarded=new FinalizationRegistry(release=>release());
const object=value=>value!=null && (typeof value==='object' || typeof value==='function');
const inputs=[['audio','microphone'],['video','camera']];

// The software sources have no hardware identifiers. Same-origin documents
// within this renderer share the opaque id but receive separate group ids.
function deviceId(origin,kind) {
  if (!origin || origin==='null') return crypto.randomUUID();
  const key=kind+' '+origin;
  if (!ids.has(key)) ids.set(key,crypto.randomUUID());
  return ids.get(key);
}

export function createMediaDevices({realm,DOMException,Event,eventTargets,mediaStreams,permissions,
  virtual,microphone,allowed,enabled,publish,overconstrained,queueTask,origin}) {
  const physical=!virtual && microphone;
  const typeError=message=>new realm.inputValueIntrinsics.TypeError(message);
  const illegal=()=>{throw typeError('Illegal invocation');};
  const state=receiver=>receivers.get(receiver)??illegal();
  const read=receiver=>info.get(receiver)??illegal();
  const token=Symbol(), active=new Set(), exposed=new Set(), devices=new Map();
  let disposed=false;
  const available=()=>!disposed && enabled();
  // A virtual permission prompt is only available when the controller
  // explicitly requested it. Its answer lasts for this document and never
  // mutates the browser permission store or overrides an explicit denial.
  const prompts=virtual==='auto-accept'?new Set():null;
  const listeners=new Set();
  const permission=name=>{
    const value=permissions?.permission(name)??'prompt';
    return value==='prompt' && prompts?.has(name)?'granted':value;
  };
  const granted=name=>permission(name)==='granted';
  const notify=()=>{for (const listener of [...listeners]) listener();};
  const permissionSource=prompts?{permission,subscribePermissions(listener) {
    listeners.add(listener);
    return ()=>listeners.delete(listener);
  }}:permissions;
  function retain(name,track,camera,input) {
    const entry={name,ref:new WeakRef(track),release};
    const unsubscribe=input?.listen(()=>end(entry,true));
    function release() {
      if (!active.delete(entry)) return;
      discarded.unregister(entry);
      unsubscribe?.();
      camera?.stop();
    }
    active.add(entry);
    discarded.register(track,release,entry);
    return release;
  }
  function end(entry,notify) {
    const track=entry.ref.deref();
    if (track && mediaStreams.endDeviceTrack(track) && notify)
      queueTask(()=>eventTargets.dispatchTrusted(track,new Event('ended')));
    entry.release();
  }
  const unsubscribe=(virtual || physical) && permissions?.subscribePermissions(()=>{
    if (prompts) for (const name of prompts) if (permissions.permission(name)!=='prompt') prompts.delete(name);
    for (const name of exposed) if (!granted(name)) exposed.delete(name);
    for (const entry of active) if (!granted(entry.name)) end(entry,true);
    notify();
  });
  function device(kind,name) {
    if (!devices.has(kind)) devices.set(kind,{
      kind,deviceId:deviceId(origin,kind),groupId:crypto.randomUUID(),
      physical:!!physical,label:physical?'Default microphone':kind==='video'?'Virtual camera':'Virtual microphone',
      retain:(track,camera)=>retain(name,track,camera),
      ...(physical?{}:kind==='video'?{camera:(settings,enabled)=>virtualCamera(settings,enabled,publish)}:{reader:virtualMicrophone}),
    });
    return devices.get(kind);
  }
  function enumerate() {
    const result=[];
    if (virtual || physical) for (const [kind,name] of inputs) {
      if (!allowed(name) || (physical && kind!=='audio')) continue;
      const source=exposed.has(name) && granted(name) ? device(kind,name) : null;
      const item=uncloneableFacade(Object.create(InputDeviceInfo.prototype));
      info.set(item,{source,data:{kind:kind+'input',deviceId:source?.deviceId??'',
        label:source?.label??'',groupId:source?.groupId??''}});
      result.push(item);
    }
    return Object.setPrototypeOf(result,realm.inputValueIntrinsics.ArrayPrototype);
  }
  function request(constraints) {
    if (constraints!=null && !object(constraints)) throw typeError('Expected a media stream constraints dictionary');
    const requested=[];
    for (const [kind,name] of inputs) {
      const c=constraints?.[kind];
      if (c) requested.push({kind,name,constraints:object(c)?trackConstraints(c,typeError):{}});
    }
    if (!available()) throw new DOMException('Document is not fully active','InvalidStateError');
    if (!requested.length) throw typeError('Request audio or video');
    return requested;
  }
  async function capture(requested) {
    if (!available()) throw new DOMException('Document is not fully active','InvalidStateError');
    for (const {name} of requested) {
      if (!origin || origin==='null' || !allowed(name) || permissions?.permission(name)==='denied')
        throw new DOMException('Device access is not allowed','NotAllowedError');
    }
    if (!virtual && (!physical || requested.some(item=>item.kind!=='audio')))
      throw new DOMException('No capture device is available','NotFoundError');
    // Reject impossible constraints before prompting. Validate both inputs
    // before opening either one, even for a combined audio/video request.
    for (const item of requested)
      item.selected=selectDeviceSettings(device(item.kind,item.name),item.constraints,overconstrained);
    if (prompts) {
      const prior=prompts.size;
      for (const {name} of requested) if (permission(name)==='prompt') prompts.add(name);
      if (prior!==prompts.size) notify();
    }
    for (const {name} of requested)
      if (!granted(name)) throw new DOMException('Device permission required','NotAllowedError');
    let input;
    if (physical) {
      try { input=await physical.acquire(); }
      catch {
        if (!granted('microphone')) throw new DOMException('Device permission revoked','NotAllowedError');
        throw new DOMException('Unable to open microphone','NotReadableError');
      }
      if (!available() || !granted('microphone') || !allowed('microphone')) {
        input.release();
        throw new DOMException('Device access is no longer allowed','NotAllowedError');
      }
    }
    const tracks=[];
    try {
      for (const {kind,name,constraints,selected} of requested) {
        const source=device(kind,name);
        const connected=input?{...source,reader:input.reader,retain:track=>retain(name,track,null,input)}:source;
        tracks.push(mediaStreams.deviceTrack(connected,constraints,selected));
      }
      const stream=new mediaStreams.MediaStream(tracks);
      for (const {name} of requested) exposed.add(name);
      return stream;
    } catch (error) {
      for (const track of tracks) mediaStreams.endDeviceTrack(track);
      throw new DOMException('Unable to start the selected device','NotReadableError');
    } finally {input?.release();}
  }
  class MediaDeviceInfo {
    constructor(){throw typeError('Illegal constructor');}
    get deviceId(){return read(this).data.deviceId;}
    get groupId(){return read(this).data.groupId;}
    get kind(){return read(this).data.kind;}
    get label(){return read(this).data.label;}
    toJSON(){return realm.exposeClonedData({...read(this).data});}
  }
  class InputDeviceInfo extends MediaDeviceInfo {
    getCapabilities(){
      const {source}=read(this);
      return realm.exposeClonedData(source?deviceCapabilities(source):{});
    }
  }
  class MediaDevices extends eventTargets.EventTarget {
    constructor(key=undefined) {
      super();
      if (key!==token) throw typeError('Illegal constructor');
      receivers.set(this,{request,capture,enumerate,available,queueTask});
    }
    getSupportedConstraints() {
      state(this);
      return realm.exposeClonedData(supportedConstraints());
    }
    enumerateDevices() {
      return new realm.inputValueIntrinsics.Promise((resolve,reject)=>{
        const s=state(this);
        if (s.available()) s.queueTask(()=>{
          try {if (s.available()) resolve(s.enumerate());} catch (error) {reject(error);}
        });
      });
    }
    getUserMedia(constraints={}) {
      return new realm.inputValueIntrinsics.Promise((resolve,reject)=>{
        const s=state(this), requested=s.request(constraints);
        s.queueTask(()=>{
          try {resolve(s.capture(requested));} catch (error) {reject(error);}
        });
      });
    }
  }
  const interfaces={MediaDevices,MediaDeviceInfo,InputDeviceInfo};
  eventTargets.defineHandler(MediaDevices.prototype,'devicechange',state);
  for (const [name,ctor] of Object.entries(interfaces)) {
    const proto=ctor.prototype;
    Object.defineProperty(proto,Symbol.toStringTag,{value:name,configurable:true});
    for (const key of Object.getOwnPropertyNames(proto)) if (key!=='constructor')
      Object.defineProperty(proto,key,{enumerable:true});
  }
  return {interfaces,permissionSource,initialize(global,navigator) {
    navigators.set(navigator,new MediaDevices(token));
    const get=Object.getOwnPropertyDescriptor({get mediaDevices(){return navigators.get(this)??illegal();}},'mediaDevices').get;
    Object.setPrototypeOf(get,global.Function.prototype);
    markNative(get,get.name);
    Object.defineProperty(Object.getPrototypeOf(navigator),'mediaDevices',{get,enumerable:true,configurable:true});
  },dispose() {
    disposed=true;
    if (unsubscribe) unsubscribe();
    listeners.clear();
    prompts?.clear();
    for (const entry of active) end(entry,false);
  }};
}

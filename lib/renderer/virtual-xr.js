// Optional WebXR Test API device discovery for automation. The display has
// a software graphics adapter, but no compositor for presenting XR sessions.
// Only the embedder can install this provider, never page content.
export function createVirtualXR({eventTargets,event,DOMException,typeError,queueTask}) {
  const devices=new Map();
  const modes=new Set(['inline','immersive-vr','immersive-ar']);
  const token={};
  function mode(value){
    if(typeof value==='symbol'||!modes.has(value=String(value)))throw typeError('Invalid XR session mode');
    return value;
  }
  function changed(){
    queueTask(()=>eventTargets.dispatchTrusted(system,event('devicechange')));
  }
  class FakeXRDevice {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
    async disconnect(){
      if(!devices.delete(this))throw new DOMException('Device disconnected','InvalidStateError');
      changed();
    }
  }
  class XRTest {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
    async simulateDeviceConnection(options){
      if(this!==test)throw typeError('Illegal invocation');
      const supported=new Set(Array.from(options?.supportedModes??[],mode));
      if(!supported.size)throw typeError('Expected supported session modes');
      const device=new FakeXRDevice(token);
      devices.set(device,supported);
      changed();
      return device;
    }
    async disconnectAllDevices(){
      if(this!==test)throw typeError('Illegal invocation');
      if(devices.size){devices.clear();changed();}
    }
  }
  const test=new XRTest(token);
  class XRSystem extends eventTargets.EventTarget {
    constructor(key){
      if(key!==token)throw typeError('Illegal constructor');
      super();
    }
    get test(){
      if(this!==system)throw typeError('Illegal invocation');
      return test;
    }
    async isSessionSupported(value){
      if(this!==system)throw typeError('Illegal invocation');
      const name=mode(value);
      for(const supported of devices.values())if(supported.has(name))return true;
      return false;
    }
    async requestSession(value){
      if(this!==system)throw typeError('Illegal invocation');
      mode(value);
      throw new DOMException('XR presentation is unavailable','NotSupportedError');
    }
  }
  eventTargets.defineHandler(XRSystem.prototype,'devicechange');
  const system=new XRSystem(token);
  const interfaces={XRSystem,XRTest,FakeXRDevice};
  for(const [name,ctor] of Object.entries(interfaces))
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
  return {system,interfaces,available:()=>devices.size>0};
}

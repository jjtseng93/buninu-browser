import {combine,inverse,matrix} from './xr-transforms.js';

// Device coordinates are relative to the local origin. Every frame retains
// the positions sampled at its start, even if the device moves in a callback.
export function xrSpaces(api){
  const {token,eventTargets,DOMException,typeError,point,floats,freeze,check,geometry,attributes}=api;
  const {identity,wrap,raw}=geometry;
  const spaces=new WeakMap(),poses=new WeakMap(),views=new WeakMap(),frames=new WeakMap();
  const invalid=()=>{throw new DOMException('XR frame or space is not active','InvalidStateError');};
  const referenceTypes=new Set(['local','viewer','local-floor','bounded-floor','unbounded']);
  const typeOf=space=>check(spaces,space);
  class XRSpace extends eventTargets.EventTarget {
    constructor(key){
      if(key!==token)throw typeError('Illegal constructor');
      super();
    }
  }
  class XRReferenceSpace extends XRSpace {
    constructor(key){super(key);}
    getOffsetReferenceSpace(originOffset){
      const s=typeOf(this);
      return reference(s.state,s.type,combine(s.offset,raw(originOffset)));
    }
  }
  eventTargets.defineHandler(XRReferenceSpace.prototype,'reset');
  class XRBoundedReferenceSpace extends XRReferenceSpace {
    constructor(key){super(key);}
    get boundsGeometry(){
      const s=typeOf(this);
      const bounds=s.state.device.bounds;
      if(s.bounds!==bounds){
        const transform=inverse(s.offset);
        s.points=freeze(bounds.map(({x,z})=>point(...combine(transform,{p:[x,0,z],q:identity.q}).p,1)));
        s.bounds=bounds;
      }
      return s.points;
    }
  }
  function reference(state,type,offset=identity){
    if(!referenceTypes.has(type))throw typeError('Invalid reference space');
    if(!state.features.includes(type))throw new DOMException('Reference space was not enabled','NotSupportedError');
    const space=type==='bounded-floor'?new XRBoundedReferenceSpace(token):new XRReferenceSpace(token);
    spaces.set(space,{state,type,offset});
    state.references.add(space);
    return space;
  }
  function newSpace(state,origin){
    const space=new XRSpace(token);
    spaces.set(space,{state,origin,offset:identity});
    return space;
  }
  function origin(frame,space){
    const s=typeOf(space);
    if(s.state!==frame.state)invalid();
    let base;
    if(s.origin)base=s.origin(frame);
    else switch(s.type){
      case 'viewer':base=frame.viewer;break;
      case 'local-floor':
        base=frame.floor??{...identity,p:[0,-1.6,0]};break;
      case 'bounded-floor':base=frame.floor;break;
      default:base=identity;
    }
    return combine(base,s.offset);
  }
  class XRPose {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
  }
  attributes(XRPose,poses,['transform','emulatedPosition','linearVelocity','angularVelocity']);
  class XRViewerPose extends XRPose {
    constructor(key){super(key);}
    get views(){return check(poses,this).views;}
  }
  function pose(value,emulatedPosition,eyes=null){
    if(!value)return null;
    const result=eyes?new XRViewerPose(token):new XRPose(token);
    poses.set(result,{transform:wrap(value),emulatedPosition,linearVelocity:null,angularVelocity:null,views:eyes});
    return result;
  }
  class XRView {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
    requestViewportScale(scale){
      const view=check(views,this);
      if(scale!=null&&!Number.isFinite(+scale))throw typeError('Invalid viewport scale');
      const factor=scale==null?1:Math.min(1,Math.max(0.125,+scale));
      view.state.scales[view.index]=factor;
      if(!view.used)view.scale=factor;
    }
  }
  attributes(XRView,views,['eye','index','recommendedViewportScale','projectionMatrix','transform','isFirstPersonObserver']);
  function eyeViews(frame,relative){
    const {state}=frame;
    const render=state.render;
    return freeze(frame.views.map((source,index)=>{
      const view=new XRView(token);
      let projection=source.projection;
      if(source.angles){
        const [left,right,up,down]=source.angles;
        const near=render.depthNear,far=render.depthFar;
        projection=[2/(left+right),0,0,0,0,2/(up+down),0,0,
          (right-left)/(right+left),(up-down)/(up+down),(near+far)/(near-far),-1,
          0,0,2*near*far/(near-far),0];
      }else if(!state.immersive){
        const layer=render.baseLayer;
        const y=1/Math.tan(render.inlineVerticalFieldOfView/2);
        const x=layer?y*layer.framebufferHeight/layer.framebufferWidth:y;
        const near=render.depthNear,far=render.depthFar;
        projection=[x,0,0,0,0,y,0,0,0,0,(near+far)/(near-far),-1,0,0,2*near*far/(near-far),0];
      }
      views.set(view,{state,index,eye:source.eye,scale:state.scales[index]??1,recommendedViewportScale:1,
        isFirstPersonObserver:source.observer,projectionMatrix:floats(projection),
        transform:wrap(combine(relative,source.offset))});
      return view;
    }));
  }
  function active(self){
    const frame=check(frames,self);
    if(!frame.active)invalid();
    return frame;
  }
  class XRFrame {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
    getViewerPose(referenceSpace){
      const f=active(this);
      if(!f.animation)invalid();
      const target=typeOf(referenceSpace);
      if(!target.type)throw typeError('Expected a reference space');
      const base=origin(f,referenceSpace);
      // A pose relative to the viewer itself needs no tracking sample.
      if(target.type==='viewer'&&!f.viewer)
        return pose(target.offset,false,eyeViews(f,target.offset));
      if(!base||!f.viewer)return null;
      const relative=combine(inverse(base),f.viewer);
      return pose(relative,f.emulated,eyeViews(f,relative));
    }
    getPose(space,baseSpace){
      const f=active(this),from=origin(f,space),to=origin(f,baseSpace);
      const a=typeOf(space),b=typeOf(baseSpace);
      if(space===baseSpace||a.type&&a.type===b.type)return pose(combine(inverse(b.offset),a.offset),false);
      if(!from||!to)return null;
      return pose(combine(inverse(to),from),f.emulated||!!typeOf(space).emulated?.());
    }
    fillPoses(spaces,baseSpace,transforms){
      const f=active(this),to=origin(f,baseSpace);
      const list=Array.from(spaces);
      if(!ArrayBuffer.isView(transforms)||transforms.length<list.length*16)
        throw typeError('Insufficient space for transforms');
      const base=to&&inverse(to);
      let complete=true;
      for(let i=0;i<list.length;i++){
        const value=combine(base,origin(f,list[i]));
        if(value)transforms.set(matrix(value),16*i);
        else{complete=false;transforms.fill(NaN,16*i,16*i+16);}
      }
      return complete;
    }
  }
  attributes(XRFrame,frames,['session','predictedDisplayTime']);
  function makeFrame(state,timestamp,animation=true){
    const apiFrame=new XRFrame(token),device=state.device;
    const frame={state,session:state.session,predictedDisplayTime:timestamp,animation,active:true,
      viewer:device.viewer,floor:device.floor,emulated:device.emulated,views:state.views};
    frames.set(apiFrame,frame);
    return {frame,apiFrame};
  }
  return {reference,newSpace,views,makeFrame,active,typeOf,checkFrame:value=>check(frames,value),
    interfaces:{XRSpace,XRReferenceSpace,XRBoundedReferenceSpace,XRPose,XRViewerPose,XRFrame,XRView}};
}

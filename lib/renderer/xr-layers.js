// Gate access before command submission. Both the local implementation
// and the WebGL worker see the same commands. Ordinary contexts do not
// retain bindings or pay for a synchronous query on every draw.
function restrictXRFramebuffer(context,framebuffer,available){
  if(!context.xrGuard){
    const opaque=new WeakMap(),gl=context.raw;
    let read,draw;
    const invalid={error:gl.INVALID_OPERATION};
    const unavailable={error:gl.INVALID_FRAMEBUFFER_OPERATION};
    function guard(name,[target,handle]){
      if(name==='bindFramebuffer'){
        if(target===gl.FRAMEBUFFER||target===gl.DRAW_FRAMEBUFFER)draw=opaque.get(handle);
        if(target===gl.FRAMEBUFFER||target===gl.READ_FRAMEBUFFER)read=opaque.get(handle);
      }else if(name==='deleteFramebuffer'){
        if(opaque.has(target))return invalid;
      }else if(draw||read){
        const binding=target===gl.READ_FRAMEBUFFER?read:draw;
        if(name==='getFramebufferAttachmentParameter'&&binding)return {error:gl.INVALID_OPERATION,value:null};
        if(name.startsWith('framebuffer')&&binding)return invalid;
        if(name==='checkFramebufferStatus'&&binding&&!binding.allowed())return {error:0,value:gl.FRAMEBUFFER_UNSUPPORTED};
        if((name.startsWith('draw')&&name!=='drawBuffers'||name.startsWith('clear')&&
            (name==='clear'||name.startsWith('clearBuffer'))||name==='blitFramebuffer')&&draw&&!draw.allowed())
          return unavailable;
        if((name==='readPixels'||name.startsWith('copyTex')||name==='blitFramebuffer')&&read&&!read.allowed())
          return unavailable;
      }
    }
    guard.opaque=opaque;
    context.xrGuard=guard;
  }
  const binding={allowed:available};
  context.xrGuard.opaque.set(framebuffer,binding);
  return ()=>{binding.allowed=()=>false;};
}

// The virtual display uses the same CPU WebGL backend as the canvas. An
// inline layer draws to the canvas itself. Immersive views share a separate
// color/depth framebuffer and occupy disjoint regions of that attachment.
export function xrLayers(api,viewData){
  const {sessions,token,eventTargets,check,attributes,typeError,DOMException,glInfo}=api;
  const layers=new WeakMap(),ports=new WeakMap();
  const invalid=()=>{throw new DOMException('Cannot create an XR layer for this session','InvalidStateError')};
  function prepare(record){
    if(record.framebuffer||!record.state.immersive||record.state.ended)return record.framebuffer;
    const {gl,width,height}=record;
    const previous=gl.getParameter(gl.FRAMEBUFFER_BINDING),storage=gl.getParameter(gl.RENDERBUFFER_BINDING);
    const read=gl.READ_FRAMEBUFFER===undefined?null:gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const framebuffer=gl.createFramebuffer();
    if(!framebuffer)invalid();
    try{
      gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
      function attach(attachment,format){
        const buffer=gl.createRenderbuffer();
        record.buffers.push(buffer);
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
        gl.renderbufferStorage(gl.RENDERBUFFER,format,width,height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,buffer);
      }
      attach(gl.COLOR_ATTACHMENT0,gl.RGBA4);
      if(record.depth&&record.stencil)attach(gl.DEPTH_STENCIL_ATTACHMENT,gl.DEPTH_STENCIL);
      else if(record.depth)attach(gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT16);
      else if(record.stencil)attach(gl.STENCIL_ATTACHMENT,gl.STENCIL_INDEX8);
      record.release=restrictXRFramebuffer(record.context,framebuffer,()=>record.state.delivering&&!record.state.ended);
      return record.framebuffer=record.context.expose(framebuffer,'WebGLFramebuffer');
    }finally{
      gl.bindRenderbuffer(gl.RENDERBUFFER,storage);
      gl.bindFramebuffer(gl.FRAMEBUFFER,previous);
      if(gl.READ_FRAMEBUFFER!==undefined&&read!==previous)gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);
    }
  }
  class XRViewport {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');}
  }
  attributes(XRViewport,ports,['x','y','width','height']);
  class XRLayer extends eventTargets.EventTarget {
    constructor(key){if(key!==token)throw typeError('Illegal constructor');super();}
  }
  class XRWebGLLayer extends XRLayer {
    constructor(session,gl,init=undefined){
      super(token);
      const state=check(sessions,session);
      const info=glInfo(gl);
      if(!info)throw typeError('Expected WebGLRenderingContext');
      if(state.ended||info.lost||state.immersive&&!info.compatible)invalid();
      const factor=+(init?.framebufferScaleFactor??1);
      if(!Number.isFinite(factor))throw typeError('Invalid framebuffer scale');
      const scale=Math.max(.2,Math.min(1,factor*state.device.scale));
      const width=Math.max(1,Math.round(state.views.reduce((sum,v)=>sum+v.width,0)*scale));
      const height=Math.max(1,Math.round(Math.max(...state.views.map(v=>v.height))*scale));
      if(width>4096||height>4096)
        throw new DOMException('Framebuffer too large','OperationError');
      const layer={gl:info.record.raw,context:info.record,state,width,height,depth:init?.depth!==false,
        stencil:!!init?.stencil,framebuffer:null,buffers:[],
        antialias:!state.immersive&&!!info.attributes.antialias,ignoreDepthValues:!!init?.ignoreDepthValues};
      layers.set(this,layer);
      state.layers.add(layer);
    }
    get fixedFoveation(){check(layers,this);return null;}
    set fixedFoveation(value){check(layers,this);}
    get framebuffer(){return prepare(check(layers,this));}
    get framebufferWidth(){const r=check(layers,this);return r.state.immersive?r.width:r.gl.drawingBufferWidth;}
    get framebufferHeight(){const r=check(layers,this);return r.state.immersive?r.height:r.gl.drawingBufferHeight;}
    getViewport(view){
      const v=check(viewData,view),r=check(layers,this);
      if(v.state!==r.state)return null;
      v.used=true;
      const viewport=new XRViewport(token);
      const width=this.framebufferWidth,height=this.framebufferHeight;
      const all=r.state.views;
      if(!all[v.index])return null;
      const total=all.reduce((n,s)=>n+s.width,0);
      const prior=all.slice(0,v.index).reduce((n,s)=>n+s.width,0);
      const x=Math.round(width*prior/total),end=Math.round(width*(prior+all[v.index].width)/total);
      ports.set(viewport,{x,y:0,width:Math.max(1,Math.round((end-x)*v.scale)),height:Math.max(1,Math.round(height*v.scale))});
      return viewport;
    }
    static getNativeFramebufferScaleFactor(session){
      const state=check(sessions,session);
      return state.ended?0:state.immersive?1/state.device.scale:1;
    }
  }
  attributes(XRWebGLLayer,layers,['antialias','ignoreDepthValues']);
  function dispose(state){
    for(const r of state.layers){
      if(r.framebuffer){
        r.release();
        for(const buffer of r.buffers)r.gl.deleteRenderbuffer(buffer);
      }
    }
    state.layers.clear();
  }
  function flush(state){
    for(const r of state.layers)if(r.framebuffer)r.gl.flush();
  }
  return {layers,dispose,flush,interfaces:{XRLayer,XRViewport,XRWebGLLayer}};
}

// Serialized with the QML runtime. Media bytes and clocks stay in HTML's engine.
// WebEngineView (QtWebEngine) is here too: like VideoOutput, an Item holding one HTML
// element, here an iframe the browser lays out, paints and scrolls itself.
export function createQmlMedia({document,elements,effect,untrack,watchWrite,cleanup,listen,host,emit,resolve,registerFocusInput}) {
  const outputs=new WeakMap();
  const defaults=(v,type)=>{
    if(type==='AudioOutput')Object.assign(v,{muted:false,volume:1});
    if(type==='IdleInhibitor')Object.assign(v,{window:null,enabled:false,supported:false});
    if(type==='VideoOutput')Object.assign(v,{fillMode:1,
      sourceRect:{x:0,y:0,width:0,height:0},contentRect:{x:0,y:0,width:0,height:0}});
    if(type==='WebEngineView')Object.assign(v,{url:'',title:'',loadProgress:0,zoomFactor:1,backgroundColor:'white',
      canGoBack:false,canGoForward:false,settings:{javascriptEnabled:true}});
    if(type==='MediaPlayer')Object.assign(v,{source:'',autoPlay:false,audioOutput:null,videoOutput:null,
      position:0,duration:0,playbackState:0,playing:false,mediaStatus:0,error:0,errorString:'',
      hasAudio:false,hasVideo:false,seekable:false,bufferProgress:0,loops:1});
  };
  function start(v,type) {
    if(type==='IdleInhibitor'){
      let warned=false;
      effect(()=>{if(v.enabled&&!warned){warned=true;console.warn('QML IdleInhibitor: sleep inhibition is unavailable; media playback continues.');}});
      return;
    }
    if(type==='WebEngineView'){startWebEngine(v);return;}
    if(type!=='MediaPlayer')return;
    const video=document.createElement('video');
    video.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;pointer-events:none';
    const owner=elements.get(v);owner.appendChild(video);
    const engine=host?.media?.(video);
    if(!engine){v.error=1;v.errorString='Media playback requires a local QML renderer';v.mediaStatus=7;return;}
    let disposed=false,updating=false,stopped=true,generation=0,source,output,repeats=0;
    const update=()=>{
      if(disposed)return;
      const s=engine.snapshot(),oldError=v.error;
      updating=true;
      try{
        v.position=Math.round((s.currentTime||0)*1000);
        v.duration=Number.isFinite(s.duration)?Math.round(s.duration*1000):0;
        v.hasAudio=s.hasAudio;v.hasVideo=s.hasVideo;v.seekable=s.ready;
        v.playing=!s.paused;
        v.playbackState=s.paused?(stopped||s.ended?0:2):1;
        v.mediaStatus=s.error?7:s.ended?6:!source?0:!s.ready?1:s.buffering?3:s.paused?2:5;
        v.bufferProgress=s.ready?1:0;
        if(s.error){v.error=s.error.code===2?2:3;v.errorString=s.error.message||'Media playback failed';}
        else {v.error=0;v.errorString='';}
        if(output){
          const w=s.videoWidth||0,h=s.videoHeight||0;
          output.sourceRect={x:0,y:0,width:w,height:h};
          const bw=Math.max(0,Number(output.width)||0),bh=Math.max(0,Number(output.height)||0);
          const scale=w&&h?(output.fillMode===2?Math.max(bw/w,bh/h):Math.min(bw/w,bh/h)):0;
          const dw=output.fillMode===0?bw:w*scale,dh=output.fillMode===0?bh:h*scale;
          output.contentRect={x:(bw-dw)/2,y:(bh-dh)/2,width:dw,height:dh};
          // Size the existing video node; do not rasterize a second picture.
          video.style.left=(bw-dw)/2+'px';video.style.top=(bh-dh)/2+'px';
          video.style.width=dw+'px';video.style.height=dh+'px';
        }
      }finally{updating=false;}
      if(v.error&&v.error!==oldError)emit(v,'onErrorOccurred',v.error,v.errorString);
    };
    const fail=e=>{if(disposed)return;v.error=1;v.errorString=String(e.message||e);v.mediaStatus=7;v.playbackState=0;v.playing=false;emit(v,'onErrorOccurred',v.error,v.errorString);};
    v.play=()=>{stopped=false;return Promise.resolve(engine.play()).then(update,fail);};
    v.pause=()=>{stopped=false;engine.pause();update();};
    v.stop=()=>{stopped=true;engine.pause();return Promise.resolve(engine.seek(0)).then(update,fail);};
    watchWrite(v,'position',()=>{if(!updating)Promise.resolve(engine.seek(Number(v.position)/1000)).then(update,fail);});
    effect(()=>{
      const target=v.videoOutput;
      const container=target?elements.get(target):owner;
      if(container&&video.parentElement!==container)container.appendChild(video);
      if(output!==target){if(output)outputs.delete(output);output=target;if(output)outputs.set(output,video);}
      if(target){elements.get(target).style.overflow='hidden';video.style.objectFit=target.fillMode===0?'fill':target.fillMode===2?'cover':'contain';}
      untrack(update);
    });
    effect(()=>engine.volume(v.audioOutput&&!v.audioOutput.muted?v.audioOutput.volume:0));
    effect(()=>{
      const url=v.source?resolve(v,v.source):'';
      if(url===source)return;
      source=url;const token=++generation;repeats=0;stopped=true;
      updating=true;
      try{v.error=0;v.errorString='';v.mediaStatus=url?1:0;v.position=0;v.duration=0;}finally{updating=false;}
      Promise.resolve(engine.source(url)).then(()=>{
        if(disposed||token!==generation)return;
        update();if(url&&v.autoPlay)return v.play();
      }).catch(e=>{if(token===generation)fail(e);});
    });
    for(const event of ['loadedmetadata','durationchange','play','playing','pause','timeupdate','seeked','waiting','error'])
      listen(video,event,update);
    listen(video,'ended',()=>{update();if(v.loops===-1||++repeats<Math.max(1,v.loops))void v.play();});
    effect(()=>{if(output){output.width;output.height;output.fillMode;untrack(update);}});
    cleanup(()=>{disposed=true;generation++;engine.dispose();if(output)outputs.delete(output);video.remove();});
  }
  // A subset of QtWebEngine's WebEngineView: url, loadHtml(html, baseUrl), reload, stop,
  // title, loadProgress, loadingChanged(loadingInfo) and navigationRequested(request). The iframe is always sandboxed
  // without allow-same-origin, so its document has an opaque origin and can never reach
  // the QML document; settings.javascriptEnabled (true by default, as in Qt) decides only
  // allow-scripts. runJavaScript and history are not available.
  function startWebEngine(v){
    // Capture ownership now: URL effects can create remote nodes after setup ends.
    const listeners=[];
    const listen=(node,event,fn,options)=>{
      node.addEventListener(event,fn,options);
      const stop=()=>node.removeEventListener(event,fn,options);
      listeners.push(stop);return stop;
    };
    cleanup(()=>{for(const stop of listeners.splice(0))stop();});
    const frame=document.createElement('iframe');
    frame.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;border:0;display:block';
    // Navigations the page starts (a link) come here first: navigationRequested(request),
    // as in Qt, where request.reject() keeps the view on its page.
    frame.setAttribute('data-buninu-navigation','');
    listen(frame,'buninu-navigation',event=>{
      let rejected=false;
      const request={url:String(event.detail?.url??''),navigationType:0,isMainFrame:true,hasFormData:false,
        accept(){rejected=false;},reject(){rejected=true;}};
      emit(v,'onNavigationRequested',request);
      if(rejected)event.preventDefault();
    });
    // Inserted only once its first page is set: an iframe inserted without src fires the load
    // of its initial about:blank, which could land after loadHtml and report success twice.
    const attach=()=>{if(!frame.isConnected&&!disposed)elements.get(v).appendChild(frame);};
    let current='',disposed=false,remote=null,canvas=null,input=null,preparation;
    const openView=(onFrame,onState)=>{
      const prepared=preparation?.claim(onFrame,onState);
      preparation=null;
      return prepared??host.webview(onFrame,onState);
    };
    listen(elements.get(v),'focus',()=>{if(input)input.focus();});
    let remoteStops=[];
    const stopRemote=()=>{
      preparation?.cancel();preparation=null;
      for(const stop of remoteStops.splice(0))stop();
      remote?.dispose();remote=null;canvas?.remove();canvas=null;input?.remove();input=null;
    };
    const remoteView=()=>{
      if(remote)return remote;
      const listen=(node,event,fn,options)=>{
        node.addEventListener(event,fn,options);
        remoteStops.push(()=>node.removeEventListener(event,fn,options));
      };
      canvas=document.createElement('canvas');
      canvas.tabIndex=0;
      canvas.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;outline:none';
      elements.get(v).appendChild(canvas);
      input=document.createElement('textarea');
      input.tabIndex=-1;
      input.style.cssText='position:absolute;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px';
      elements.get(v).appendChild(input);
      const unregister=registerFocusInput?.(v,input);if(unregister)remoteStops.push(unregister);
      listen(canvas,'focus',()=>input?.focus());
      if(document.activeElement===elements.get(v))input.focus();
      let alive=true;remoteStops.push(()=>{alive=false;});
      remote=openView(frame=>{
        if(disposed||!alive||!canvas)return;
        if(canvas.width!==frame.width)canvas.width=frame.width;
        if(canvas.height!==frame.height)canvas.height=frame.height;
        const ImageDataClass=document.defaultView?.ImageData??globalThis.ImageData;
        canvas.getContext('2d').putImageData(new ImageDataClass(new Uint8ClampedArray(frame.pixels.buffer,frame.pixels.byteOffset,frame.pixels.byteLength),frame.width,frame.height),0,0);
        host.presentWebViewFrame?.();
      },state=>{
        if(disposed||!alive)return;
        if(state.url){current=state.url;v.url=state.url;}
        if(state.loading)begin(state.url||current);
        if(state.loaded){v.loadProgress=100;emit(v,'onLoadingChanged',info(2,state.url));}
        if(state.error){v.loadProgress=0;emit(v,'onLoadingChanged',{...info(3,current),errorString:state.error,errorCode:-1});}
      });
      const modifiers=e=>(e.altKey?1:0)|(e.ctrlKey?2:0)|(e.metaKey?4:0)|(e.shiftKey?8:0);
      const pointer=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*v.width/(r.width||1),y:(e.clientY-r.top)*v.height/(r.height||1),modifiers:modifiers(e),buttons:e.buttons||0};};
      const pressed=new Set();
      listen(canvas,'mousedown',e=>{
        e.preventDefault();e.stopPropagation();input.focus();pressed.add(e.button);
        remote?.input('button',{...pointer(e),button:e.button===2?'right':e.button===1?'middle':'left',phase:'down',clickCount:e.detail||1});
      });
      listen(document,'mouseup',e=>{
        if(!pressed.delete(e.button))return;
        e.preventDefault();e.stopPropagation();
        remote?.input('button',{...pointer(e),button:e.button===2?'right':e.button===1?'middle':'left',phase:'up',clickCount:e.detail||1});
      },true);
      listen(document,'mousemove',e=>{
        if(!pressed.size&&e.target!==canvas)return;
        e.stopPropagation();remote?.input('move',pointer(e));
      },true);
      listen(canvas,'wheel',e=>{e.preventDefault();e.stopPropagation();remote?.input('wheel',{...pointer(e),deltaX:e.deltaX,deltaY:e.deltaY});});
      for(const type of ['keydown','keyup'])listen(input,type,e=>{
        e.preventDefault();e.stopPropagation();
        remote?.input('key',{key:e.key,code:e.code,keyCode:e.keyCode,location:e.location,repeat:e.repeat,modifiers:modifiers(e),eventType:type,text:type==='keydown'&&e.key?.length===1&&!e.ctrlKey&&!e.altKey&&!e.metaKey?e.key:''});
      });
      listen(input,'input',()=>{const text=input.value;input.value='';if(text)remote?.input('text',{text});});
      listen(input,'paste',e=>{const text=e.clipboardData?.getData('text/plain');if(text){e.preventDefault();remote?.input('text',{text});}});
      remote.resize(v.width,v.height,document.defaultView?.devicePixelRatio||1);remote.visible(v.visible!==false);
      return remote;
    };
    const info=(status,url)=>({url,status,errorString:'',errorCode:0,errorDomain:0,isErrorPage:false});
    const sandbox=()=>frame.setAttribute('sandbox',v.settings?.javascriptEnabled===false?'':'allow-scripts');
    const begin=url=>{current=url;v.loadProgress=0;emit(v,'onLoadingChanged',info(0,url));};
    v.loadHtml=(html,baseUrl='')=>{
      stopRemote();sandbox();frame.removeAttribute('src');
      begin(baseUrl?String(baseUrl):'about:srcdoc');
      frame.srcdoc=String(html??'');
      attach();
    };
    v.reload=()=>{
      if(remote){remote.reload();return;}
      sandbox();
      if(frame.hasAttribute('srcdoc'))frame.srcdoc=frame.getAttribute('srcdoc');
      else if(frame.hasAttribute('src'))frame.src=frame.getAttribute('src');
    };
    v.stop=()=>{};
    v.goBack=()=>remote?.back();
    v.goForward=()=>remote?.forward();
    v.runJavaScript=(script,callback)=>{
      console.warn('QML WebEngineView: runJavaScript is not available; the view is sandboxed.');
      if(typeof callback==='function')callback(undefined);
    };
    effect(()=>{
      const url=v.url?resolve(v,v.url):'';
      if(!url){untrack(()=>{stopRemote();frame.remove();current='';});return;}
      if(url===current)return;
      if(host?.webview&&/^https?:/i.test(url)){
        untrack(()=>{frame.remove();current=url;remoteView().navigate(url);});return;
      }
      untrack(()=>{stopRemote();sandbox();frame.removeAttribute('srcdoc');begin(url);frame.src=url;attach();});
    });
    effect(()=>{frame.style.backgroundColor=String(v.backgroundColor??'white');});
    effect(()=>{const width=v.width,height=v.height;let visible=true;for(let p=v;p;p=p.parent)if(p.visible===false){visible=false;break;}untrack(()=>{remote?.resize(width,height,document.defaultView?.devicePixelRatio||1);remote?.visible(visible);});});
    listen(document.defaultView,'resize',()=>remote?.resize(v.width,v.height,document.defaultView?.devicePixelRatio||1));
    listen(frame,'load',()=>{
      if(disposed)return;
      v.loadProgress=100;
      emit(v,'onLoadingChanged',info(2,current));
    });
    // Generated bindings install accessors. A plain, empty WebEngineView
    // (including one using loadHtml) needs no controller. Wait for a real
    // remote URL before attaching nodes, focusing or requesting a document.
    if(!current&&Object.getOwnPropertyDescriptor(v,'url')?.get)
      preparation=host?.prepareWebView?.();
    cleanup(()=>{disposed=true;stopRemote();frame.remove();});
  }
  return {defaults,start};
}

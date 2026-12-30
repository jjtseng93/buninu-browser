// A WebEngineView's HTTP document uses the normal isolated browser renderer.
// No QML host capability or parent window is endowed to the embedded web page.
export function createWebView({onFrame,onState,clipboard}) {
  let browser,closed=false,visible=true,dirty=false,capturing=false,timer=null;
  let width=640,height=480,dpr=1,queue=Promise.resolve();
  let loading=false,hasNavigation=false;
  const start=url=>{loading=true;onState({loading:true,url});};
  const finish=()=>{if(!closed){loading=false;onState({loaded:true,url:browser.context.url});dirty=true;schedule();}};
  const ready=import('../headless-shell.js').then(async({createWebViewBrowser})=>{
    // Embedded views have independent controllers. They cannot acquire
    // the outer shell's single-writer profile or restore its primary tab.
    const b=await createWebViewBrowser({clipboard,initialViewport:{width,height,deviceScaleFactor:dpr}});
    browser=b;
    if(closed){b.close();return b;}
    b.context.onFrame(()=>{dirty=true;schedule();});
    b.context.onNavigated(({url})=>{
      if(closed)return;
      onState({url});
    });
    b.context.onLifecycle(name=>{if(name==='load'&&!closed){if(!loading)start(b.context.url);finish();}});
    return b;
  });
  ready.catch(error=>{if(!closed)onState({error:String(error.message||error)});});
  let lastCapture=-Infinity;
  function schedule(){
    if(!closed&&visible&&dirty&&hasNavigation&&!capturing&&!timer)
      timer=setTimeout(capture,Math.max(0,lastCapture+16-performance.now()));
  }
  async function capture(){
    timer=null;if(closed||!visible||!dirty||!browser)return;
    capturing=true;dirty=false;lastCapture=performance.now();
    try {
      const frame=await browser.context.capturePixels();
      if(frame&&!closed)onFrame(frame);
    }catch(error){if(!closed)onState({error:String(error.message||error)});}
    finally{capturing=false;schedule();}
  }
  let pendingKeys;
  function invoke(fn){
    pendingKeys=null;
    queue=queue.catch(()=>{}).then(async()=>{const b=await ready;if(!closed)return fn(b.context);});
    queue.catch(error=>{if(!closed)onState({error:String(error.message||error)});});
    return queue;
  }
  return {
    navigate(url){
      const u=new URL(url);if(!['http:','https:'].includes(u.protocol))throw Error('WebEngineView remote URLs must use HTTP(S)');
      hasNavigation=true;
      return invoke(async ctx=>{start(u.href);await ctx.navigate(u.href);if(loading)finish();});
    },
    resize(w,h,scale=1){w=Math.max(1,Math.min(8192,Math.round(Number(w)||1)));h=Math.max(1,Math.min(8192,Math.round(Number(h)||1)));
      scale=Number.isFinite(scale)&&scale>0?Math.min(4,scale):1;
      if(w===width&&h===height&&scale===dpr)return;width=w;height=h;dpr=scale;return invoke(ctx=>ctx.resize(w,h,scale));},
    visible(value){visible=!!value;if(visible){dirty=true;schedule();}},
    input(type,value){
      if(!hasNavigation)return;
      if(type==='key'){
        // Queue each event in FIFO order on the renderer channel. A burst
        // already waiting behind a paint needs only one presentation wait
        // before the next operation. Never batch across non-key commands.
        if(pendingKeys && pendingKeys.length<16){
          pendingKeys.push(value);
          return queue;
        }
        const keys=[value];
        const result=invoke(async ctx=>{
          if(pendingKeys===keys)pendingKeys=null;
          const replies=await Promise.allSettled(keys.map((key,i)=>ctx.press(key.key,
            i+1===keys.length ? key : {...key, deferKeyPaint:true})));
          const failure=replies.find(reply=>reply.status==='rejected');
          if(failure)throw failure.reason;
        });
        pendingKeys=keys;
        return result;
      }
      return invoke(ctx=>{
      if(type==='text')return ctx.type(value.text);
      if(type==='move')return ctx.move(value.x,value.y,value);
      if(type==='wheel')return ctx.scroll(value.deltaX,value.deltaY,value,{modifiers:value.modifiers});
      if(type==='button')return Promise.resolve(ctx.click(value.x,value.y,value)).then(result=>{if(result?.url&&!closed){onState({url:result.url});if(loading)finish();}});
    });},
    reload(){if(!hasNavigation)return;return invoke(async ctx=>{start(ctx.url);await ctx.reload();if(loading)finish();});},
    back(){if(!hasNavigation)return;return invoke(async ctx=>{start(ctx.url);await ctx.goBack();if(loading)finish();});},
    forward(){if(!hasNavigation)return;return invoke(async ctx=>{start(ctx.url);await ctx.goForward();if(loading)finish();});},
    async dispose(){if(closed)return;closed=true;clearTimeout(timer);browser?.close();await ready.catch(()=>{});browser?.close();},
  };
}

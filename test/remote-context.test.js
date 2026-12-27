import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {canEmbed} from '../lib/renderer/context-tree.js';
const page='https://page.test',other='https://other.test';
const html=(source,headers={})=>new Response('<!doctype html>'+source,{headers:{'content-type':'text/html',...headers}});
function hostWith(fetch){
  return new RendererHost({fetch,timeout:15000,indexedDBDirectory:null,memoryScope:Symbol('test')});
}
test('all ancestors are checked against enforced CSP or X-Frame-Options',()=>{
  const check=(headers,ancestors=[page])=>canEmbed({url:other,headers},ancestors);
  expect(check({'x-frame-options':'SAMEORIGIN'})).toBeFalse();
  expect(check({'x-frame-options':'SAMEORIGIN'},[other])).toBeTrue();
  expect(check({'x-frame-options':'DENY'},[other])).toBeFalse();
  expect(check({'content-security-policy':"frame-ancestors 'none'"})).toBeFalse();
  expect(check({'content-security-policy':"frame-ancestors 'self' https://page.test"},[other,page])).toBeTrue();
  expect(check({'content-security-policy':'frame-ancestors https://page.test'},[page,other])).toBeFalse();
  expect(check({'content-security-policy':'frame-ancestors *, frame-ancestors https://other.test'})).toBeFalse();
  expect(check({'content-security-policy':'frame-ancestors https://*.page.test'},['https://evilpage.test'])).toBeFalse();
});

test('keyboard and text input follow focus into an isolated frame without exposing its document',async()=>{
  const host=hostWith(async()=>html(`<input id=edit><script>
    edit.focus();const seen=[];
    onkeydown=e=>seen.push([e.key,e.code,e.keyCode,e.shiftKey,e.isTrusted]);
    onkeyup=e=>parent.postMessage([seen,edit.value,e.key,e.isTrusted],'*');
  </script>`));
  try{
    await host.call('loadDocument',{url:page+'/',source:`<!doctype html><input id=outer>
      <iframe id=f src="${other}/edit"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`window.reply=new Promise(resolve=>addEventListener('message',
      e=>resolve([e.source===f.contentWindow,e.data]),{once:true}));
      f.focus(); [document.activeElement===f,f.contentDocument]`)).toEqual([true,null]);
    await host.call('type','文字');
    const key={code:'Escape',windowsVirtualKeyCode:27,modifiers:8};
    await host.call('press','Escape',{...key,eventType:'keydown'});
    await host.call('press','Escape',{...key,eventType:'keyup'});
    expect(await host.call('evaluate','reply')).toEqual([true,[[['Escape','Escape',27,true,true]],'文字','Escape',true]]);
    await host.call('evaluate','outer.focus()');
    await host.call('type','ok');
    expect(await host.call('evaluate','outer.value')).toBe('ok');
  }finally{host.close()}
},20000);

test('a foreign frame paints pixels and retains source identity through messages and port transfer',async()=>{
  const host=hostWith(async url=>html(`<style>html,body{background:#14b470}</style>
    <script>
    addEventListener('click',()=>parent.postMessage('clicked','*'));
    addEventListener('message',event=>{
      if(event.data.port){
        event.ports[0].postMessage([event.origin,event.source===parent,event.data.port===event.ports[0],
          location.ancestorOrigins[0],parent===top,typeof Bun,typeof process]);
        return;
      }
      event.source.postMessage(event.data,event.origin);
    });
    </script>`));
  try{
    await host.call('resize',240,160,1);
    await host.call('loadDocument',{url:page+'/',source:`<!doctype html><style>*{border:0;margin:0}</style>
      <iframe id=f width=120 height=80 src="${other}/frame"></iframe>`});
    await host.call('whenLoaded');
    const image=await host.call('screenshot',{format:'rgba',clip:{x:40,y:30,width:1,height:1,scale:1}});
    expect([...image.pixels.slice(0,4)]).toEqual([20,180,112,255]);
    await host.call('evaluate',`globalThis.clicked=new Promise(resolve=>addEventListener('message',e=>resolve(e.data),{once:true}));void 0`);
    await host.call('click',40,30);
    expect(await host.call('evaluate','clicked')).toBe('clicked');
    expect(await host.call('evaluate',`(async()=>{
      const f=document.getElementById('f'),w=f.contentWindow,out=[];
      for(const read of [()=>w.document,()=>w.origin,()=>w.location.href,()=>w.location.ancestorOrigins,()=>w.crossOriginIsolated]){
        try{read();out.push(false)}catch(e){out.push(e instanceof DOMException&&e.name==='SecurityError')}
      }
      out.push(w===frames[0],f.contentDocument===null,w===w.self,w===w.window);
      const reply=new Promise(resolve=>addEventListener('message',e=>resolve([e.origin,e.data,e.source===w]),{once:true}));
      w.postMessage('drop','https://wrong.test');
      w.postMessage('receive','https://other.test');
      out.push(await reply);
      const channel=new MessageChannel(),packet=new Promise(resolve=>channel.port1.onmessage=e=>resolve(e.data));
      w.postMessage({port:channel.port2},'*',[channel.port2]);
      out.push(await packet);channel.port1.close();
      f.remove();out.push(w.closed);
      return out;
    })()`)).toEqual([true,true,true,true,true,true,true,true,true,[other,'receive',true],[page,true,true,page,true,'undefined','undefined'],true]);
  }finally{host.close()}
},25000);

test('opener replies survive window.close and noopener plus isolated policies sever the relationship',async()=>{
  const seen=[];
  const host=hostWith(async(url,init)=>{
    seen.push([String(url),new Headers(init.headers).get('referer')]);
    if(url===other+'/isolated')return html('<script>if(opener)opener.postMessage("leak","*")</script>',{'cross-origin-opener-policy':'same-origin'});
    return html(`<script>
      if(opener){opener.postMessage([name,opener===parent,top===self],'*');close()}
      else fetch('/without-opener')
    </script>`);
  });
  try{
    await host.call('loadDocument',{url:page+'/root',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      let popup;
      const reply=new Promise(resolve=>addEventListener('message',e=>resolve([e.source===popup,e.origin,e.data]),{once:true}));
      popup=open('https://other.test/popup','helper','noopener=no');
      return await reply;
    })()`)).toEqual([true,other,['helper',false,true]]);
    expect(await host.call('evaluate',`open('https://other.test/solo','_blank','noreferrer')===null`)).toBeTrue();
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const w=open('https://other.test/isolated');const timer=setInterval(()=>{if(w.closed){clearInterval(timer);resolve(w.closed)}},10)
    })`)).toBeTrue();
    const end=Date.now()+6000;
    while(!seen.some(([url])=>url===other+'/without-opener')&&Date.now()<end)await Bun.sleep(10);
    expect(seen).toContainEqual([other+'/popup',page+'/']);
    expect(seen).toContainEqual([other+'/solo',null]);
    expect(seen.some(([url])=>url===other+'/without-opener')).toBeTrue();
  }finally{host.close()}
},30000);

test('a denied or removed frame cannot expose a document, deliver messages or execute its body',async()=>{
  const sent=[];
  const host=hostWith(async(url,{signal})=>{
    sent.push(String(url));
    if(String(url)===page+'/bounce')return new Response(null,{status:302,headers:{location:other+'/framed'}});
    if(url===other+'/wait')return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
    return html('<script>parent.postMessage("bad","*");fetch("/leak")</script>',{'x-frame-options':'sameorigin'});
  });
  try{
    await host.call('loadDocument',{url:page+'/',source:`<!doctype html><script>globalThis.msg=[];onmessage=e=>msg.push(e.data)</script>
      <iframe id=f src="${other}/denied"></iframe><iframe id=g src="/bounce"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const f=document.getElementById('f'),w=f.contentWindow;
      const result=[f.contentDocument===null,w.closed,msg];
      f.src='https://other.test/wait';f.getBoundingClientRect();
      f.remove();return result;
    })()`)).toEqual([true,true,[]]);
    expect(sent).toContain(other+'/framed');
    expect(await host.call('evaluate',`document.getElementById('g').contentDocument===null`)).toBeTrue();
    expect(sent).not.toContain(other+'/leak');
  }finally{host.close()}
},20000);

test('two cross-site iframe sessions share a partition without seeing the same-origin top-level database',async()=>{
  const host=hostWith(async url=>{
    if(new URL(url).origin===other)return html(`<script>
      onmessage=async e=>{
        const frame=document.createElement('iframe');
        const loaded=new Promise(resolve=>frame.onload=resolve);
        frame.src='${page}/nested';
        document.body.appendChild(frame);
        await loaded;
        frame.contentWindow.postMessage(e.data,'${page}');
      };
      opener.postMessage("ready",'*')
    </script>`);
    return html(`<script>
      onmessage=async e=>{
        const before=(await indexedDB.databases()).map(x=>x.name);
        if(e.data==='write')await new Promise(resolve=>{
          const r=indexedDB.open('nested');
          r.onsuccess=()=>{r.result.close();resolve()};
        });
        parent.opener.postMessage([before,location.ancestorOrigins[0]],parent.opener.origin);
      };
    </script>`);
  });
  try{
    await host.call('loadDocument',{url:page+'/',source:'<!doctype html>'});
    // Each navigation starts a new renderer. Observe each reply on its
    // own so three startups do not share one evaluate() promise deadline.
    const out=[await host.call('evaluate',`(async()=>{
      globalThis.reply=()=>new Promise(resolve=>addEventListener('message',e=>resolve([e.origin,e.data]),{once:true}));
      await new Promise(resolve=>{
        const r=indexedDB.open('top');r.onsuccess=()=>{r.result.close();resolve()};
      });
      const ready=reply();
      globalThis.popup=window.open('${other}/opener','_blank','noopener=false');
      return ready;
    })()`)];
    for(const action of ['write','read']){
      out.push(await host.call('evaluate',`(()=>{
        const result=reply();
        popup.postMessage('${action}','${other}');
        return result;
      })()`));
    }
    out.push(await host.call('evaluate',`popup.close();indexedDB.databases().then(dbs=>dbs.map(x=>x.name))`));
    expect(out).toEqual([[other,'ready'],[page,[[],other]],[page,[['nested'],other]],['top']]);
  }finally{host.close()}
},25000);

test('popup load and location follow the final same-origin URL and stay private after a redirect',async()=>{
  const host=hostWith(async url=>{
    if(url===page+'/start')return Response.redirect(page+'/final?loaded');
    if(url===page+'/away')return Response.redirect(other+'/private');
    return html(url===other+'/private'?'<script>opener.postMessage("foreign","*")</script>':'<script>history.replaceState(null,"","/final#ready")</script>');
  });
  try{
    await host.call('loadDocument',{url:page+'/root',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const w=open('/start'),events=[];
      w.addEventListener('load',e=>events.push([e.type,e.target===w,e.isTrusted]));
      w.onload=function(e){events.push([this===w,w.location.href]);w.close();resolve(events)};
    })`)).toEqual([['load',true,true],[true,page+'/final#ready']]);
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const w=open('/away'),location=w.location;
      let loaded=false;
      w.onload=()=>loaded=true;
      addEventListener('message',e=>{
        if(e.source!==w)return;
        let error;
        try{error=location.href}catch(e){error=e.name}
        w.close();resolve([e.data,loaded,error]);
      });
    })`)).toEqual(['foreign',false,'SecurityError']);
  }finally{host.close()}
},25000);

test('document.domain validates registrable suffixes without changing message or storage origins',async()=>{
  const host=hostWith(async()=>html(''));
  try{
    await host.call('loadDocument',{url:'https://sub.example.co.uk/path',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const out=[document.domain];
      document.domain='EXAMPLE.co.uk';
      out.push(document.domain,location.origin);
      for(const domain of ['sub.example.co.uk','co.uk','other.example.co.uk','','example.co.uk/','example.co.uk:123']){
        try{document.domain=domain;out.push(false)}catch(e){out.push(e instanceof DOMException&&e.name==='SecurityError')}
      }
      try{document.implementation.createHTMLDocument().domain='example.co.uk'}catch(e){out.push(e.name)}
      return out;
    })()`)).toEqual(['sub.example.co.uk','example.co.uk','https://sub.example.co.uk',...Array(6).fill(true),'SecurityError']);
  }finally{host.close()}
},20000);

test('borrowed popup and postMessage operations keep distinct entry, incumbent and receiver windows',async()=>{
  const host=hostWith(async url=>html(url===page+'/helper/frame'?`<script>
    window.send=(target,id)=>window.postMessage.call(target,id,'*');
    window.launch=target=>window.open.call(target,'popup');
    window.later=(target,code)=>WebAssembly.instantiate(code,{m:{f:window.postMessage.bind(target,2,'*')}});
  </script>`:''));
  try{
    await host.call('loadDocument',{url:page+'/top/index',source:`<!doctype html>
      <iframe src="/helper/frame"></iframe><iframe src="/other/frame"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const helper=frames[0],receiver=frames[1];
      const bytes=Uint8Array.of(0,97,115,109,1,0,0,0,1,4,1,96,0,0,2,7,1,1,109,1,102,0,0,8,1,0);
      const out=[];
      const read=()=>new Promise(resolve=>receiver.onmessage=e=>resolve([e.data,e.source===helper]));
      let message=read();
      helper.send(receiver,1);out.push(await message);
      message=read();
      await helper.later(receiver,bytes);out.push(await message);
      const loaded=w=>new Promise(resolve=>w.onload=()=>{
        out.push([w.location.href,w.opener===receiver]);w.close();resolve();
      });
      await loaded(helper.launch(receiver));
      receiver.args=[helper,loaded];
      const fn=receiver.Function('const [helper,loaded]=window.args;window.done=loaded(helper.launch(window))');
      const log=[];
      const imports={get m(){log.push('m');return {get f(){log.push('f');return fn}}}};
      await WebAssembly.instantiate(new WebAssembly.Module(bytes),imports);await receiver.done;
      await WebAssembly.instantiateStreaming(new Response(bytes,{headers:{'Content-Type':'application/wasm'}}),imports);await receiver.done;
      return [...out,log];
    })()`)).toEqual([[1,true],[2,true],[page+'/top/popup',true],[page+'/other/popup',true],[page+'/other/popup',true],['m','f','m','f']]);
  }finally{host.close()}
},30000);

test('a blob popup uses its captured bytes and creator OPFS even after revocation',async()=>{
  const host=hostWith(()=>{throw Error('A blob popup should not use HTTP')});
  try{
    await host.call('loadDocument',{url:page+'/root',source:'<!doctype html><body>'});
    const code=`<script>
      navigator.storage.getDirectory().then(root=>root.getFileHandle('from-parent'))
        .then(file=>opener.postMessage([origin,location.protocol,file.name],'*'),
          error=>opener.postMessage(error.name,'*'));
    </script>`;
    expect(await host.call('evaluate',`(async()=>{
      await (await navigator.storage.getDirectory()).getFileHandle('from-parent',{create:true});
      const url=URL.createObjectURL(new Blob([${JSON.stringify(code)}],{type:'text/html'}));
      const child=open(url);
      URL.revokeObjectURL(url);
      return new Promise(resolve=>{
        window.onmessage=e=>{resolve([e.source===child,e.origin,e.data]);child.close()};
        setTimeout(()=>resolve([url,child?.closed]),5000);
      });
    })()`)).toEqual([true,page,[page,'blob:','from-parent']]);
  }finally{host.close()}
},15000);

test('a popup exposes its child WindowProxy without granting OPFS to insecure descendants',async()=>{
  const host=hostWith(async url=>new URL(url).protocol==='http:'
    ?html(`<iframe src="${page}/child"></iframe>`)
    :html(`<script>
      const report=value=>top.opener.postMessage(value,'*');
      window.onmessage=window.onmessageerror=e=>report(e.type);
      report([isSecureContext,parent.frames[0]===window]);
    </script>`));
  try{
    await host.call('loadDocument',{url:page+'/root',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const next=()=>new Promise(r=>addEventListener('message',r,{once:true}));
      const ready=next(),host=open('http://other.test/');
      try{
        const e=await ready,child=host.frames[0],result=[e.data,e.source===child];
        for(const value of [{},await navigator.storage.getDirectory()]){
          const reply=next();
          child.postMessage(value,origin);
          result.push((await reply).data);
        }
        return result;
      }finally{host.close()}
    })()`)).toEqual([[false,true],true,'message','messageerror']);
  }finally{host.close()}
},20000);

test('popup callbacks use the current document and history traverses the original window', async () => {
  const host = hostWith(async url => html(`<script>
    addEventListener('load', () => opener.postMessage([location.pathname, history.length], '*'));
  </script>`));
  try {
    await host.call('loadDocument', {url:page+'/root',source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async()=>{
      const events=[];
      const next=()=>new Promise(resolve=>addEventListener('message',e=>resolve(e.data),{once:true}));
      const first=next(),w=open('/a');
      events.push(await first);
      const historyA=w.history;
      const cancelled=w.requestIdleCallback(()=>events.push('cancelled'));
      cancelIdleCallback.call(w,cancelled);
      await new Promise(resolve=>requestIdleCallback.call(w,d=>{
        events.push([d instanceof IdleDeadline, typeof d.didTimeout, d.timeRemaining()>=0]);
        resolve();
      },{timeout:100}));
      const move=async fn=>{
        const loaded=next();
        w.addEventListener('pagehide',e=>events.push([e.type,e.persisted,e.target===w,e.isTrusted]),{once:true});
        fn();
        events.push(await loaded);
      };
      await move(()=>w.location='/b');
      try { historyA.back() } catch(error) { events.push(error.name) }
      events.push([w.history===w.history,w.history instanceof History,w.history.length]);
      await move(()=>w.history.back());
      await move(()=>w.history.forward());
      await move(()=>w.location.replace('/c'));
      await move(()=>w.history.go(-1));
      w.close();
      return events;
    })()`);
    const hidden = ['pagehide',false,true,true];
    expect(result).toEqual([['/a',1], [true,'boolean',true], hidden, ['/b',2], 'SecurityError',
      [true,true,2], hidden, ['/a',2], hidden, ['/b',2], hidden, ['/c',2], hidden, ['/a',2]]);
  } finally { host.close(); }
},30000);

test('popup traversal and idle requests lose authority on a cross-origin redirect', async () => {
  const host = hostWith(async url => url === page+'/away' ? Response.redirect(other+'/private') :
    html('<script>opener.postMessage(location.origin, "*")</script>'));
  try {
    await host.call('loadDocument', {url:page+'/root',source:'<!doctype html>'});
    expect(await host.call('evaluate', `(async()=>{
      const next=()=>new Promise(resolve=>addEventListener('message',e=>resolve(e.data),{once:true}));
      const first=next(),w=open('/a');
      await first;
      const history=w.history, request=w.requestIdleCallback;
      const away=next();
      w.location='/away';
      await away;
      const result=[()=>w.history,()=>history.back(),()=>w.requestIdleCallback,
        ()=>request.call(w,()=>{}),()=>w.cancelIdleCallback].map(fn=>{
        try{fn();return 'allowed'}catch(e){return e.name}
      });
      w.close();
      return result;
    })()`)).toEqual(Array(5).fill('SecurityError'));
  } finally { host.close(); }
},25000);

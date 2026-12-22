import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

function fixture(){
  return new RendererHost({timeout:20000,fetch:async href=>new Response(`<!doctype html><body><script>
    globalThis.value=${JSON.stringify(new URL(href).pathname)};
    parent.postMessage([value,window===self,window===document.defaultView],"*");
  </script>`,{headers:{'content-type':'text/html'}})});
}

test('a saved contentWindow follows same-origin navigations and receives messages as the same WindowProxy',async()=>{
  const host=fixture();
  try{
    await host.call('loadDocument',{url:'https://origin.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const f=document.createElement('iframe'),out=[];
      const next=()=>new Promise(resolve=>addEventListener('message',resolve,{once:true}));
      let pending=next();
      f.src='/one';document.body.appendChild(f);
      const w=f.contentWindow,blank=w.document;
      const request=w.requestIdleCallback;
      for(const path of ['/one','/two']){
        if(path==='/two'){pending=next();f.src=path}
        const e=await pending;
        const id=request.call(w,()=>{});
        w.cancelIdleCallback(id);
        out.push([e.data,e.source===w,w===f.contentWindow,w===frames[0],
          w!==window,w.window===w,w.globalThis===w,w.document===f.contentDocument,
          w.document!==blank,w.document.defaultView===w,w instanceof w.Window,
          w instanceof w.EventTarget,w.value,typeof id]);
        w.value='changed';
      }
      return out;
    })()`)).toEqual(['/one','/two'].map(path=>[[path,true,true],true,true,true,true,true,true,true,true,true,true,true,path,'number']));
  }finally{host.close()}
},25000);

test('a saved same-origin window loses document access when the iframe becomes foreign or opaque',async()=>{
  const host=fixture();
  try{
    await host.call('loadDocument',{url:'https://origin.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const out=[];
      for(const opaque of [false,true]){
        const f=document.createElement('iframe');document.body.append(f);
        const w=f.contentWindow,request=w.requestAnimationFrame;
        if(opaque)f.sandbox='allow-scripts';
        await new Promise(resolve=>{
          addEventListener('message',resolve,{once:true});
          f.src=opaque?'/opaque':'https://remote.test/cross';
        });
        try{request.call(w,()=>{});out.push('callback')}catch(e){out.push(e.name)}
        try{out.push(w.document.URL)}catch(e){out.push(e.name)}
        out.push(f.contentDocument===null);
        f.remove();
      }
      return out;
    })()`)).toEqual(['TypeError','SecurityError',true,'TypeError','SecurityError',true]);
  }finally{host.close()}
},30000);

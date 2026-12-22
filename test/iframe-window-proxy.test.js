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

test('inherited frame origins survive fragment history changes without granting sandbox access',async()=>{
  const host=fixture();
  try{
    await host.call('loadDocument',{url:'https://origin.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const value='<p>content</p><script>window.ran=1<\/script>';
      const blob=URL.createObjectURL(new Blob([value],{type:'text/html'}));
      const text=URL.createObjectURL(new Blob([value],{type:'text/plain'}));
      const out=[];
      for(const name of ['blank','srcdoc','html','text','sandbox','revoked']){
        const f=document.createElement('iframe');
        const ready=new Promise(resolve=>f.onload=resolve);
        if(name==='sandbox')f.sandbox='allow-scripts';
        if(name==='revoked')URL.revokeObjectURL(blob);
        if(name==='srcdoc')f.srcdoc=value;
        else if(name!=='blank')f.src=(name==='text'?text:blob)+'#original';
        document.body.appendChild(f);
        await ready;
        const w=f.contentWindow;
        if(!f.contentDocument){out.push(null);continue}
        const url=w.location.href.split('#')[0];
        w.history.pushState(0,'',url+'#new');
        out.push([w.origin,w.location.href===url+'#new',w.ran||0,w.location.protocol]);
      }
      URL.revokeObjectURL(text);
      return out;
    })()`)).toEqual([
      ['https://origin.test',true,0,'about:'],['https://origin.test',true,1,'about:'],
      ['https://origin.test',true,1,'blob:'],['https://origin.test',true,0,'blob:'],null,
      ['https://origin.test',true,0,'about:']
    ]);
  }finally{host.close()}
},25000);

test('iframe message sources retain the initial WindowProxy through remote and opaque navigations',async()=>{
  const host=fixture();
  try{
    await host.call('loadDocument',{url:'https://origin.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`(async()=>{
      const f=document.createElement('iframe'),out=[];
      document.body.append(f);
      const w=f.contentWindow;
      for(const url of ['https://remote.test/cross','data:text/html,<script>parent.postMessage(1,"*")</script>','/back']){
        const pending=new Promise(r=>addEventListener('message',r,{once:true}));
        f.src=url;
        const e=await pending;
        let readable;
        try{readable=w.document.URL}catch(error){readable=error.name}
        out.push([e.origin,e.source===w,w===f.contentWindow,w===frames[0],readable]);
      }
      return out;
    })()`)).toEqual([
      ['https://remote.test',true,true,true,'SecurityError'],
      ['null',true,true,true,'SecurityError'],
      ['https://origin.test',true,true,true,'https://origin.test/back'],
    ]);
  }finally{host.close()}
},25000);

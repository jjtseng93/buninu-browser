import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const root='https://site.test';
const response=(body,type='text/html')=>new Response(body,{headers:{'content-type':type}});
async function withPage(source,fetch,check){
  const requests=[];
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null,fetch:(url,init)=>{
    requests.push(String(url));
    return fetch(String(url),init);
  }});
  try {
    await host.call('loadDocument',{url:root+'/parent',source:'<!doctype html>'+source,contentType:'text/html'});
    await host.call('whenLoaded');
    await check(code=>host.call('evaluate',code),requests);
  } finally {host.close();}
}

test('object documents expose a named child until detached and do not fetch twice',async()=>{
  await withPage('<object name=dest data=/child>fallback</object>',()=>response('<body>loaded'),
    async(evaluate,requests)=>{
      expect(await evaluate(`(()=>{
        const object=document.querySelector('object'),child=object.contentWindow;
        const before=[window.length,frames.dest===child,object.contentDocument===child.document,child.document.body.textContent];
        object.remove();
        return [...before,window.length,object.contentWindow,object.contentDocument,child.closed];
      })()`)).toEqual([1,true,true,'loaded',0,null,null,true]);
      expect(requests).toEqual([root+'/child']);
    });
},25000);

test('embed uses SVG intrinsic size and clears it when the content changes',async()=>{
  await withPage('<embed src=/picture>',()=>response('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>','image/svg+xml'),
    async evaluate=>{
      expect(await evaluate(`(async()=>{
        const e=document.querySelector('embed'),before=[e.offsetWidth,e.offsetHeight,e.getSVGDocument().documentElement.localName];
        await new Promise(resolve=>{e.onload=resolve;e.src='about:blank'});
        return [...before,e.offsetWidth,e.offsetHeight,e.getSVGDocument()];
      })()`)).toEqual([80,40,'svg',300,150,null]);
    });
},25000);

test('invalid images select object fallback and leave no child browsing context',async()=>{
  await withPage('<script>let errors=0</script><object data=/broken onerror="errors++"><span>fallback</span></object>',
    ()=>response('invalid','image/png'),async evaluate=>{
      expect(await evaluate(`[errors,window.length,document.querySelector('object').contentWindow,
        document.querySelector('span').offsetWidth>0]`)).toEqual([1,0,null,true]);
    });
},25000);

test('a stale object response cannot replace the next document',async()=>{
  const started=Promise.withResolvers(),slow=Promise.withResolvers();
  await withPage('<body>',url=>{
    if(url.endsWith('/slow')){started.resolve();return slow.promise;}
    return response('<body>fast');
  },async(evaluate,requests)=>{
    await evaluate(`window.object=document.createElement('object');
      object.data='/slow';document.body.append(object);void 0`);
    await started.promise;
    await evaluate(`new Promise(resolve=>{object.onload=()=>resolve(true);object.data='/fast'})`);
    slow.resolve(response('<body>slow'));
    await Bun.sleep(80);
    expect(await evaluate(`[window.length,object.contentDocument.body.textContent]`)).toEqual([1,'fast']);
    expect(requests).toEqual([root+'/slow',root+'/fast']);
  });
},25000);

test('object-src checks redirects before a foreign resource can be requested',async()=>{
  await withPage(`<meta http-equiv="Content-Security-Policy" content="object-src 'self'">
    <script>window.violations=[];addEventListener('securitypolicyviolation',e=>violations.push(e.effectiveDirective))</script>
    <object data=/redirect>blocked</object>`,()=>Response.redirect('https://other.test/child',302),
    async(evaluate,requests)=>{
      expect(await evaluate("[violations,window.length,document.querySelector('object').contentDocument]")).toEqual([['object-src'],0,null]);
      expect(requests).toEqual([root+'/redirect']);
    });
},25000);

test('text content stays inert, including a revoked blob after its load',async()=>{
  await withPage('<body>',()=>response('unexpected'),async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      const text='<script>window.executed=true</'+'script>';
      const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}));
      const o=document.createElement('object');
      await new Promise(resolve=>{o.onload=resolve;o.data=url;document.body.append(o)});
      URL.revokeObjectURL(url);
      return [o.contentWindow.executed===undefined,o.contentDocument.body.textContent.includes(text)];
    })()`)).toEqual([true,true]);
    expect(requests).toEqual([]);
  });
},25000);

test('child Location only replaces the document when a script returns a string',async()=>{
  await withPage('<object data=/start></object>',()=>response('<body>initial'),async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      const object=document.querySelector('object'),before=object.contentDocument;
      object.contentWindow.location='javascript:void 0';
      await new Promise(r=>setTimeout(r,20));
      const kept=object.contentDocument===before;
      await new Promise(resolve=>{
        object.onload=resolve;object.contentWindow.location="javascript:'<body>replacement'";
      });
      return [kept,object.contentDocument!==before,object.contentDocument.URL,object.contentDocument.body.textContent];
    })()`)).toEqual([true,true,root+'/start','replacement']);
    expect(requests).toEqual([root+'/start']);
  });
},25000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {transformModuleWithMemberReads} from '../lib/renderer/module-transform.js';
import {rewriteClassicScriptSource} from '../lib/renderer/script-rewrite.js';

const wasm=new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,7,5,1,1,102,0,0,10,6,1,4,0,65,7,11]);
const js=body=>new Response(body,{headers:{'content-type':'text/javascript'}});

test('source phase reads and ordinary imports keep separate syntax in scripts and modules',()=>{
  const result=transformModuleWithMemberReads(`
    import source from './js';
    import source /*name*/ module from './bin';
    export const sources=[source, module, await import/**/ . source (('./bin'))];
  `);
  expect(result.requests).toEqual([{specifier:'./js',type:null},{specifier:'./bin',type:null,sourcePhase:true}]);
  expect(result.code).toContain('__buninu_module__.importSource');
  const classic=rewriteClassicScriptSource("import /*x*/ .source('./bin'); const msg='import.source(url)';",true);
  expect(classic.code).toContain("__importSource__('./bin')");
  expect(classic.code).toContain("'import.source(url)'");
});

test('source imports share the compiled binary with evaluation without fetching its imports',async()=>{
  const seen=[];
  const host=new RendererHost({fetch:async url=>{
    const path=new URL(url).pathname;
    seen.push(path);
    if(path==='/app.js')return js(`
      import source compiled from './binary';
      import * as ns from './binary';
      export {compiled,ns};
    `);
    if(path==='/bad.js')return js('export { missing } from "./binary";');
    if(path==='/normal.js')return js('globalThis.ran=true; export default 7');
    if(path==='/needs-import'){
      // (module (import "./env" "f" (func (result i32))))
      return new Response(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,2,11,1,5,46,47,101,110,118,1,102,0,0]),
        {headers:{'content-type':'application/wasm'}});
    }
    return new Response(wasm,{headers:{'content-type':'application/wasm'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    const result=await host.call('evaluate',`(async()=>{
      const [source,app,ns]=await Promise.all([import.source('./binary'),import('./app.js'),import('./binary')]);
      const abstract=Object.getPrototypeOf(WebAssembly.Module);
      const getter=Object.getOwnPropertyDescriptor(abstract.prototype,Symbol.toStringTag).get;
      const external=await import.source('./needs-import');
      let wrongType=false,missing=false;
      try{await import.source('./normal.js')}catch(e){wrongType=e instanceof SyntaxError}
      const idle=!globalThis.ran;
      const ordinary=await import('./normal.js');
      try{await import('./bad.js')}catch(e){missing=e instanceof SyntaxError}
      return [abstract.name,Object.getPrototypeOf(abstract)===Function.prototype,
        Object.getPrototypeOf(WebAssembly.Module.prototype)===abstract.prototype,
        getter.call(source),getter.call({})===undefined,source instanceof WebAssembly.Module,
        source===app.compiled,ns===app.ns,ns.f(),WebAssembly.namespaceInstance(ns).exports.f===ns.f,
        WebAssembly.Module.imports(external)[0].module,wrongType,idle,ordinary.default,missing];
    })()`);
    expect(result).toEqual(['AbstractModuleSource',true,true,'WebAssembly.Module',true,true,true,true,7,true,'./env',true,true,7,true]);
    expect(seen.filter(x=>x==='/binary')).toHaveLength(1);
    expect(seen.filter(x=>x==='/normal.js')).toHaveLength(1);
    expect(seen).not.toContain('/env');
  }finally{await host.close()}
},20000);

test('a worker imports a Wasm source and its namespace through its own module map',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    const result=await host.call('evaluate',`new Promise((resolve,reject)=>{
      const url='data:application/wasm;base64,${Buffer.from(wasm).toString('base64')}';
      const code="onmessage=async ({data})=>{ const m=await import.source(data); const ns=await import(data); "+
        "postMessage([m instanceof WebAssembly.Module,ns.f(),WebAssembly.namespaceInstance(ns) instanceof WebAssembly.Instance]); }";
      const worker=new Worker('data:text/javascript,'+encodeURIComponent(code));
      worker.onmessage=e=>{worker.terminate();resolve(e.data)};
      worker.onerror=e=>reject(new Error(e.message));
      worker.postMessage(url);
    })`);
    expect(result).toEqual([true,7,true]);
  }finally{await host.close()}
},20000);

test('dynamic modulepreload reports completion and reuses the binary for source imports',async()=>{
  const requests=[];
  const host=new RendererHost({fetch:async url=>{
    requests.push(new URL(url).pathname);
    return new Response(wasm,{headers:{'content-type':'application/wasm'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const result=[];
      for(const i of [1,2]){
        const link=document.createElement('link');
        const ready=new Promise((resolve,reject)=>{link.onload=resolve;link.onerror=reject});
        link.rel='modulepreload';
        if(i===2)document.head.append(link);
        link.href='./binary'+i;
        if(i===1)document.head.append(link);
        await ready;
        const source=await import.source(link.href);
        result.push([new WebAssembly.Instance(source).exports.f(),performance.getEntriesByName(link.href).length]);
      }
      return result;
    })()`)).toEqual([[7,1],[7,1]]);
    expect(requests).toEqual(['/binary1','/binary2']);
  }finally{await host.close()}
},20000);

test('CSP rejects disallowed module requests before prefetch and reports script-src-elem for each phase',async()=>{
  const requests=[];
  const host=new RendererHost({fetch:async url=>{
    requests.push(String(url));
    return new Response(wasm,{headers:{'content-type':'application/wasm','access-control-allow-origin':'https://binary.test'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://binary.test/',contentPolicies:["default-src 'self' https://cdn.test 'nonce-reports'"],
      source:`<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-inline'; script-src-elem 'self' 'unsafe-inline' https://cdn.test/ok/">
        <script nonce="reports">window.reports=[];
          document.addEventListener('securitypolicyviolation',event=>reports.push([
            event instanceof SecurityPolicyViolationEvent,event.isTrusted,event.effectiveDirective,
            event.violatedDirective,event.blockedURI,event.disposition]));</script>
        <script type="module" src="https://cdn.test/rejected"></script>`});
    const result=await host.call('evaluate',`(async()=>{
      const api=await import('./binary'), cdn=await import.source('https://cdn.test/ok/binary');
      let rejected=false;
      try{await import.source('https://cdn.test/bad#fragment')}catch(e){rejected=e instanceof TypeError}
      return [api.f(),cdn instanceof WebAssembly.Module,rejected,reports];
    })()`);
    expect(result).toEqual([7,true,true,['rejected','bad'].map(name=>
      [true,true,'script-src-elem','script-src-elem','https://cdn.test/'+name,'enforce'])]);
    expect(requests).toEqual(['https://binary.test/binary','https://cdn.test/ok/binary']);
  }finally{await host.close()}
},20000);

test('classic scripts retain their own import base and nonce across removal and async calls',async()=>{
  const paths=[];
  const host=new RendererHost({fetch:async url=>{
    const path=new URL(url).pathname;
    paths.push(path);
    if(path==='/assets/start.js')return js(`
      window.fromExternal=async()=>{await Promise.resolve();return import('./late.js')};
      document.currentScript.remove();`);
    if(path==='/assets/late.js')return js("export default 7");
    if(path==='/shared.js')return js("export const answer=42");
    if(path==='/binary')return new Response(wasm,{headers:{'content-type':'application/wasm'}});
    throw new Error('Unexpected request for '+path);
  }});
  try{
    await host.call('loadDocument',{url:'https://modules.test/',hideNonces:true,
      contentPolicies:["script-src 'nonce-allowed' 'wasm-unsafe-eval'"],
      source:`<!doctype html>
        <script nonce="allowed">
          const loadModule=path=>import(path);
          window.first=loadModule('./shared.js').then(m=>m.answer,()=>-1);
          window.getBinary=()=>import.source('./binary');
          document.currentScript.remove();
        </script>
        <script nonce="allowed" src="/assets/start.js"></script>
        <script type="module" nonce="allowed">
          import {answer} from './shared.js';
          window.second=answer;
        </script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      return [await first,window.second,(await fromExternal()).default,
        new WebAssembly.Instance(await getBinary()).exports.f(),
        await import('./unrelated.js').then(()=>false,e=>e instanceof TypeError)];
    })()`)).toEqual([42,42,7,7,true]);
    expect(paths.sort()).toEqual(['/assets/late.js','/assets/start.js','/binary','/shared.js']);
  }finally{await host.close()}
},20000);

test('external modules keep their nonce for static and dynamic Wasm source imports',async()=>{
  const paths=[];
  const host=new RendererHost({fetch:async url=>{
    const path=new URL(url).pathname;
    paths.push(path);
    if(path==='/app.js')return js(`
      import source a from './a.wasm';
      const b=await import.source('./b.wasm');
      window.results=[a,b].map(m=>new WebAssembly.Instance(m).exports.f());`);
    return new Response(wasm,{headers:{'content-type':'application/wasm'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://modules.test/',hideNonces:true,
      contentPolicies:["script-src 'nonce-allowed' 'wasm-unsafe-eval'"],
      source:'<!doctype html><script type="module" nonce="allowed" src="/app.js"></script>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','window.results ?? []')).toEqual([7,7]);
    expect(paths).toEqual(['/app.js','/a.wasm','/b.wasm']);
  }finally{await host.close()}
},20000);

test('speculative module requests do not report blocked descendants before earlier classic scripts run',async()=>{
  const requests=[];
  const host=new RendererHost({fetch:async url=>{
    requests.push(String(url));
    let source='';
    if(url.endsWith('/slow.js')){
      await Bun.sleep(220);
      source=`window.reports=[];
        document.addEventListener('securitypolicyviolation',e=>reports.push(e.blockedURI));`;
    }else if(url.endsWith('/static.js'))source='import source mod from "https://blocked.test/static.wasm"';
    else if(url.endsWith('/dynamic.js'))source='await import.source("https://blocked.test/dynamic.wasm")';
    return new Response(source,{headers:{'content-type':'text/javascript'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://modules.test/',contentPolicies:["script-src 'self'"],
      source:`<!doctype html><script src=/slow.js></script>
        <script type=module src=/static.js></script><script type=module src=/dynamic.js></script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','reports.sort()')).toEqual(['https://blocked.test/dynamic.wasm','https://blocked.test/static.wasm']);
    expect(requests.sort()).toEqual(['https://modules.test/dynamic.js','https://modules.test/slow.js','https://modules.test/static.js']);
  }finally{host.close()}
},20000);

import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function check(policies,code,respond){
  const requests=[];
  const network=new NetworkService({fetch:async url=>{
    requests.push(String(url));
    if(respond)return respond(new URL(url));
    throw Error('Unexpected request');
  }});
  const host=new RendererHost({network,timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://test.local/page',source:'<!doctype html><body>',...policies});
    const result=await host.call('evaluate',`(async()=>{
      const events=[];
      addEventListener('securitypolicyviolation',e=>events.push([e.effectiveDirective,e.blockedURI,e.disposition,e.isTrusted]));
      const value=await (async()=>{${code}})();
      await new Promise(resolve=>setTimeout(resolve,30));
      return {value,events};
    })()`);
    return {...result,requests};
  }finally{await host.close()}
}

test('worker-src fallback blocks before fetch and delivers async errors with working ports',async()=>{
  const {requests,value,events}=await check({contentPolicies:["child-src 'none'; script-src *"]},`
    const a=new Worker('/worker'),b=new SharedWorker('/shared');
    const result=await Promise.all([a,b].map(w=>new Promise(r=>w.onerror=e=>r(e.target===w))));
    a.postMessage(1);
    a.terminate();
    b.port.close();
    return [...result,b.port instanceof MessagePort];
  `);
  expect(requests).toEqual([]);
  expect(value).toEqual([true,true,true]);
  expect(events).toEqual(['/worker','/shared'].map(p=>['worker-src','https://test.local'+p,'enforce',true]));
});

test('Trusted Types conversion for worker scripts runs ahead of URL parsing and worker-src',async()=>{
  const {requests,value,events}=await check({contentPolicies:["require-trusted-types-for 'script'; worker-src data:; default-src 'none'"]},`
    const seen=[];
    try{new Worker('http://[')}catch(e){seen.push(e instanceof TypeError)}
    trustedTypes.createPolicy('default',{createScriptURL(s,type,sink){
      seen.push(type,sink);
      return 'data:text/javascript,postMessage(42)';
    }});
    const worker=new Worker('http://[');
    seen.push(await new Promise(resolve=>worker.onmessage=e=>resolve(e.data)));
    return seen;
  `);
  expect(requests).toEqual([]);
  expect(value).toEqual([true,'TrustedScriptURL','Worker constructor',42]);
  expect(events).toEqual([['require-trusted-types-for','trusted-types-sink','enforce',true]]);
});

const javascript=(source,policy)=>new Response(source,{headers:{
  'content-type':'text/javascript',...(policy?{'content-security-policy':policy}:{}),
}});

test('the owner checks the entire static worker graph before a cross-origin transfer',async()=>{
  const {requests,value,events}=await check({contentPolicies:["worker-src 'self'"]},`
    return Promise.all([Worker,SharedWorker].map(C=>new Promise(resolve=>{
      const w=new C('/main.js',{type:'module'});
      w.onerror=e=>{e.preventDefault();resolve('blocked')};
    })));
  `,()=>javascript("import 'https://cross.local/dep.js'"));
  expect(value).toEqual(['blocked','blocked']);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(url=>url==='https://test.local/main.js')).toBe(true);
  expect(events).toEqual(Array(2).fill(['worker-src','https://cross.local/dep.js','enforce',true]));
});

test('a local worker inherits connect-src while HTTP workers use their own response policies',async()=>{
  const source=`
    addEventListener('securitypolicyviolation',e=>postMessage([e.effectiveDirective,e.blockedURI,e.isTrusted]));
    fetch('https://test.local/ping').then(r=>r.text()).then(s=>postMessage(s),()=>{});
  `;
  for(const type of ['classic','module']){
    const {requests,value,events}=await check({contentPolicies:["connect-src 'none'"]},`
      const blob=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));
      return Promise.all([blob,'/plain.js','/limited.js'].map(url=>new Promise(resolve=>{
        const w=new Worker(url,{type:'${type}'});
        w.onmessage=e=>resolve(e.data);
        w.onerror=e=>resolve(e.message);
      })));
    `,url=>url.pathname==='/ping'?new Response('ok'):javascript(source,url.pathname==='/limited.js'?"connect-src 'none'":''));
    const violation=['connect-src','https://test.local/ping',true];
    expect(value).toEqual([violation,'ok',violation]);
    expect(requests.filter(x=>x.endsWith('/ping')).length).toBe(1);
    expect(events).toEqual([]);
  }
});

test('dynamic imports convert all URLs before fetch and keep their original script base',async()=>{
  const source=`
    const policy=trustedTypes.createPolicy("url",{createScriptURL:url=>url});
    const load=url=>policy.createScriptURL(url);
    const errors=[];
    try{importScripts(load('/avoid.js'),'/untrusted.js')}catch(e){errors.push(e instanceof TypeError)}
    try{importScripts(load('https://cross.test/throw.js'))}catch(e){errors.push(e.name)}
    importScripts(load('/lib/dynamic.js'));
    setTimeout(()=>read().then(m=>postMessage([errors,m.default]),e=>postMessage(e.message)),0);
  `;
  const {requests,value}=await check({},`
    const w=new Worker('/worker.js');
    return new Promise(resolve=>{w.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message)});
  `,url=>{
    if(url.pathname==='/worker.js')return javascript(source,"require-trusted-types-for 'script'");
    if(url.pathname==='/throw.js')return javascript('throw Error("private")');
    if(url.pathname==='/lib/dynamic.js')return javascript("self.read=()=>import('./value.js')");
    return javascript('export default '+JSON.stringify(url.pathname));
  });
  expect(requests.some(url=>url.includes('/avoid.js'))).toBe(false);
  expect(value).toEqual([[true,'NetworkError'],'/lib/value.js']);
});

test('worker timers and compilation use the worker response Trusted Types policy',async()=>{
  const source=`
    const names=[];
    for(const fn of [()=>setTimeout('1'),()=>eval('1'),()=>Function('return 1')])
      try{fn()}catch(e){names.push(e.name)}
    const p=trustedTypes.createPolicy('timer',{createScript:s=>s});
    self.names=names;
    setTimeout(p.createScript('postMessage(self.names)'),0);
  `;
  const {value}=await check({},`
    const w=new Worker('/worker.js');
    return new Promise(resolve=>{w.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message)});
  `,()=>javascript(source,"require-trusted-types-for 'script'"));
  expect(value).toEqual(['TypeError','EvalError','EvalError']);
});

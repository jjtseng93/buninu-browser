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

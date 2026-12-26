import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function connect(headers={},head=''){
  const requests=[];
  const network=new NetworkService({
    fetch:async url=>{requests.push(String(url));return new Response('ok')},
    webSocket:url=>{requests.push(String(url));throw new Error('Intentional transport failure')},
  });
  const host=new RendererHost({network,timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://test.local/',source:'<!doctype html><head>'+head+'</head><body>',...headers});
    const result=await host.call('evaluate',`(async()=>{
      const events=[];
      addEventListener('securitypolicyviolation',e=>{
        events.push([e.effectiveDirective,e.blockedURI,e.disposition,e.isTrusted,e.originalPolicy])
      });
      const socket=await new Promise(resolve=>{
        const ws=new WebSocket('wss://test.local/socket');
        ws.onclose=e=>resolve(e.code);
      });
      const body=await fetch('/text').then(res=>res.text(),e=>e instanceof TypeError?'blocked':e.name);
      const status=await new Promise(resolve=>{
        const x=new XMLHttpRequest();
        x.open('GET','/xhr');x.onloadend=()=>resolve(x.status);x.send();
      });
      await new Promise(resolve=>setTimeout(resolve,20));
      return {socket,body,status,events};
    })()`);
    return {requests,...result};
  }finally{await host.close()}
}

test('connect-src denies sockets, fetch and XHR before transport and ignores duplicate directives',async()=>{
  const policy="connect-src 'none'; connect-src *";
  const result=await connect({},'<meta http-equiv="Content-Security-Policy" content="'+policy+'">');
  expect(result).toEqual({requests:[],socket:1006,body:'blocked',status:0,
    events:['wss://test.local/socket','https://test.local/text','https://test.local/xhr']
      .map(url=>['connect-src',url,'enforce',true,policy])});
},30000);

test('no policy, allowed self and report-only requests keep using the original transport',async()=>{
  const plain=await connect();
  expect(plain).toEqual({requests:['wss://test.local/socket','https://test.local/text','https://test.local/xhr'],
    socket:1006,body:'ok',status:200,events:[]});
  const self=await connect({contentPolicies:["default-src 'none'; connect-src 'self'"]});
  expect(self).toEqual(plain);
  const report=await connect({reportPolicies:["default-src 'none'"]});
  expect(report.requests).toEqual(plain.requests);
  expect(report.events.map(e=>e[2])).toEqual(['report','report','report']);
},30000);

test('CSP checks each redirect before a new request and keeps redirect details out of violation events',async()=>{
  const requests=[];
  const network=new NetworkService({fetch:async url=>{
    requests.push(String(url));
    if(url.startsWith('https://client.test/start'))return new Response(null,{status:302,headers:{location:'/next'}});
    if(url.endsWith('/next'))return new Response(null,{status:302,headers:{location:'https://other.test/details?x=123'}});
    return new Response('export const ok=true',{headers:{'access-control-allow-origin':'*','content-type':'text/javascript'}});
  }});
  const host=new RendererHost({network,timeout:20000});
  try{
    for(const report of [false,true]){
      requests.length=0;
      await host.call('loadDocument',{url:'https://client.test/',source:'<!doctype html><body>',
        [report?'reportPolicies':'contentPolicies']:['connect-src https://client.test/start/; script-src https://client.test/start/']});
      const result=await host.call('evaluate',`(async()=>{
        const events=[];
        addEventListener('securitypolicyviolation',e=>events.push([e.effectiveDirective,e.blockedURI,e.disposition]));
        const a=await fetch('/start/a').then(()=>true,()=>false);
        const b=await CSS.paintWorklet.addModule('/start/b').then(()=>true,()=>false);
        await new Promise(resolve=>setTimeout(resolve,30));
        return [a,b,events];
      })()`);
      const disposition=report?'report':'enforce';
      expect(result).toEqual([report,report,[['connect-src','https://client.test/start/a',disposition],
        ['script-src-elem','https://client.test/start/b',disposition]]]);
      expect(requests.filter(url=>url.includes('other.test'))).toHaveLength(report?2:0);
      expect(requests.filter(url=>url.endsWith('/next'))).toHaveLength(2);
    }
  }finally{await host.close()}
},30000);

test('blank and srcdoc frames inherit meta policies with the creator origin for self',async()=>{
  const requests=[];
  const network=new NetworkService({fetch:async url=>{
    requests.push(String(url));return new Response('ok',{headers:{'access-control-allow-origin':'*'}});
  }});
  const host=new RendererHost({network,timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://test.local/dir/',
      source:'<head><meta http-equiv="Content-Security-Policy" content="connect-src \'self\'"></head><body>'});
    const result=await host.call('evaluate',`(async()=>{
      const result=[];
      for(const src of [null,'<body>child']){
        const frame=document.createElement('iframe');
        if(src)frame.srcdoc=src;
        await new Promise(resolve=>{frame.onload=resolve;document.body.append(frame)});
        for(const url of ['https://test.local/ok','https://other.test/deny'])
          result.push(await frame.contentWindow.fetch(url).then(r=>r.status,()=>0));
      }
      return result;
    })()`);
    expect(result).toEqual([200,0,200,0]);
    expect(requests).toEqual(['https://test.local/ok','https://test.local/ok']);
  }finally{await host.close()}
},25000);

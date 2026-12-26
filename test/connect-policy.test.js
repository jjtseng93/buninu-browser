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

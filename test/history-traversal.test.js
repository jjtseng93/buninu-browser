import {expect,test} from 'bun:test';
import {historyBinding} from '../lib/renderer/history.js';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';

async function fixture(){
  const requests=[];
  const network=new NetworkService({fetch:async url=>{
    requests.push(String(url));
    return new Response('<!doctype html><body><p>hello</p>',{headers:{'content-type':'text/html'}});
  }});
  const browser=await createBrowser({network,spareRenderer:false,rendererTimeout:15000});
  await browser.context.navigate('https://history.test/one');
  return {browser,requests,tab:browser.context};
}

test('scripted back and browser forward keep the live DOM and restore a fresh snapshot of history state',async()=>{
  const {browser,requests,tab}=await fixture();
  try{
    expect(await tab.evaluate(`new Promise(resolve=>{
      globalThis.kept=document.querySelector('p');
      const initial={value:[1]};
      history.replaceState(initial,'');
      initial.value[0]=2;
      const result=[history.state!==initial,history.state===history.state,history.state.value[0]];
      history.state.value[0]=3;
      history.pushState({value:[4]},'','/two#end');
      const events=[];
      addEventListener('popstate',e=>{
        events.push([e.isTrusted,e.state===history.state,e.state.value[0],document.URL,location.href,history.length,kept===document.querySelector('p')]);
      });
      addEventListener('hashchange',e=>resolve([result,events,e.oldURL,e.newURL]),{once:true});
      history.back();
      result.push(location.pathname);
    })`)).toEqual([[true,true,1,'/two'],[[true,true,1,'https://history.test/one','https://history.test/one',2,true]],
        'https://history.test/two#end','https://history.test/one']);
    expect(tab.url).toBe('https://history.test/one');
    await tab.goForward();
    expect(await tab.evaluate('[location.href,history.state.value[0],document.querySelector("p")===kept]'))
      .toEqual(['https://history.test/two#end',4,true]);
    await tab.goBack();
    expect(await tab.evaluate("history.pushState(5,'','/three');[history.length,history.state,location.pathname]")).toEqual([2,5,'/three']);
    await tab.goForward();
    expect(tab.url).toBe('https://history.test/three');
    expect(requests).toEqual(['https://history.test/one']);
  }finally{await browser.close()}
},25000);

test('history state rejects non-clonable data and disallowed URLs before altering the entry',async()=>{
 const {browser,tab}=await fixture();
 try{
   expect(await tab.evaluate(`(()=>{
     const out=[];
     for(const args of [[()=>0,''],[{},'','https://else.test/'],[0,'','http://['],[1]]){
       try{history.pushState(...args)}catch(e){out.push(e.name)}
     }
     const obj={};obj.self=obj;
     history.replaceState(obj,'');
     return [...out,history.state.self===history.state,history.state!==obj,history.length];
   })()`)).toEqual(['DataCloneError','SecurityError','SecurityError','TypeError',true,true,1]);
 }finally{await browser.close()}
},20000);

test('push and replace share a per-document burst limit after URL and state validation',()=>{
  let time=0;
  const location={href:'https://history.test/'};
  const {history}=historyBinding(location,()=>location.href,url=>{location.href=url},undefined,1,{now:()=>time});
  for(let i=0;i<100;i++){
    history.pushState(i,'','#push');
    history.replaceState(i,'','#replace');
  }
  expect(history.length).toBe(101);
  history.pushState(null,'','#ignored');
  history.replaceState(null,'','#ignored');
  expect(location.href).toBe('https://history.test/#replace');
  expect(history.state).toBe(99);
  expect(()=>history.pushState(()=>{},'')).toThrow();
  expect(()=>history.replaceState(null,'','https://other.test/')).toThrow();
  time=10000;
  history.replaceState(123,'','#accepted');
  expect(location.href).toBe('https://history.test/#accepted');
});

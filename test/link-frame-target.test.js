import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const root='http://page.test';
const doc=(body,headers={})=>new Response('<!doctype html>'+body,{headers:{'content-type':'text/html',...headers}});
function fixture(fetch){
  const requests=[],navigations=[];
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null,
    onNavigate:(...args)=>navigations.push(args),fetch:async(url,init)=>{
      requests.push([String(url),new Headers(init.headers).get('referer')]);
      return fetch(String(url),init);
    }});
  return {host,requests,navigations};
}

test('HTML, SVG and MathML hyperlink activation resolves a named iframe and honours the initiating policy',async()=>{
  const {host,requests,navigations}=fixture(()=>doc('<script>parent.postMessage(document.referrer,"*")</script>'));
  try{
    await host.call('loadDocument',{url:root+'/parent',source:'<!doctype html><base target=dest><body>'});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe');
      frame.name='dest';frame.referrerPolicy='no-referrer';document.body.append(frame);
      const output=[];
      for(const ns of [null,'http://www.w3.org/2000/svg','http://www.w3.org/1998/Math/MathML']){
        const link=ns?document.createElementNS(ns,'a'):document.createElement('a');
        if(ns)link.setAttribute('target','dest');
        link.setAttribute('referrerpolicy','origin');
        link.setAttribute('href','/target'+output.length);
        document.body.append(link);
        link.addEventListener('click',e=>e.preventDefault(),{once:true});
        const activate=()=>ns?link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true})):link.click();
        activate();
        link.dispatchEvent(new Event('click'));
        const message=new Promise(resolve=>addEventListener('message',e=>resolve([e.source===frame.contentWindow,e.data]),{once:true}));
        activate();
        output.push(await message);
      }
      return output;
    })()`);
    expect(values).toEqual(Array.from({length:3},()=>[true,root+'/']));
    expect(requests).toEqual([0,1,2].map(i=>[root+'/target'+i,root+'/']));
    expect(navigations).toEqual([]);
  }finally{host.close()}
},25000);

test('a pointer follows a link inside the named frame and rel=noreferrer suppresses its referrer',async()=>{
  const {host,requests,navigations}=fixture(()=>doc('<body>arrived'));
  try{
    await host.call('loadDocument',{url:root+'/parent',source:`<!doctype html>
      <style>*{margin:0}a{display:block;width:100px;height:40px}</style>
      <a href="/clicked" target=dest rel=noreferrer><span>go</span></a><iframe name=dest></iframe>`});
    await host.call('whenLoaded');
    await host.call('evaluate',`window.arrival=new Promise(r=>{
      const f=document.querySelector('iframe');f.onload=()=>r(f.contentDocument.body.textContent)
    });void 0`);
    expect(await host.call('click',10,10)).toBeNull();
    expect(await host.call('evaluate','arrival')).toBe('arrived');
    expect(requests).toEqual([[root+'/clicked',null]]);
    expect(navigations).toEqual([]);
  }finally{host.close()}
},25000);

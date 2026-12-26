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

test('a redirect into a foreign frame fetches once and never reveals a foreign document to its parent',async()=>{
  const foreign='https://other.test';
  const {host,requests}=fixture(url=>url===root+'/start'?
    new Response(null,{status:302,headers:{location:foreign+'/finish'}}):
    doc('<title>private</title><script>parent.postMessage([location.origin,document.referrer],"*")</script>'));
  try{
    await host.call('loadDocument',{url:root+'/parent',source:`<!doctype html><body>
      <script>
        window.result=new Promise(resolve=>addEventListener('message',e=>{
          const f=document.querySelector('iframe');
          let error='unexpected';
          try {f.contentWindow.document}catch(e){error=e.name}
          resolve([e.data,e.source===f.contentWindow,e.origin,f.contentDocument===null,error]);
        },{once:true}))
      </script>
      <iframe referrerpolicy="origin" src="/start"></iframe>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','result')).toEqual([[foreign,root+'/'],true,foreign,true,'SecurityError']);
    expect(requests).toEqual([[root+'/start',root+'/'],[foreign+'/finish',root+'/']]);
  }finally{host.close()}
},25000);

test('window.open resolves a newly named child and an empty URL preserves its current document',async()=>{
  const {host,requests,navigations}=fixture(()=>doc('<body>child document</body>'));
  try{
    await host.call('loadDocument',{url:root+'/parent',encoding:'windows-1252',source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe');
      frame.name='inside';
      document.body.append(frame);
      const current=frame.contentWindow;
      const loaded=new Promise(resolve=>{frame.onload=()=>{if(frame.contentDocument?.body?.textContent)resolve()}});
      const child=window.open('/child?å','inside');
      await loaded;
      child.name='changed';
      const again=window.open('', 'changed');
      return [child===current,again===child,child.document.body.textContent,child.location.search,window.length];
    })()`)).toEqual([true,true,'child document','?%E5',1]);
    expect(requests.map(([url])=>url)).toEqual([root+'/child?%E5']);
    expect(navigations).toEqual([]);
  }finally{await host.close()}
},20000);

test('Enter activates focused HTML, SVG and MathML links once and respects a cancelled click',async()=>{
  const {host,navigations}=fixture(()=>doc('unused'));
  try{
    await host.call('loadDocument',{url:root+'/parent',source:`<!doctype html>
      <a href="/html">html</a><svg><a href="/svg"><text>svg</text></a></svg>
      <math><a href="/math"><mtext>math</mtext></a></math><button>after</button>`});
    await host.call('whenLoaded');
    await host.call('evaluate',`window.events=[];
      for(const a of document.querySelectorAll('a')){
        a.addEventListener('click',e=>{
          events.push([a.getAttribute('href'),e.detail,e.isTrusted]);
          if(events.length%2)e.preventDefault();
        });
      }`);
    for(const [i,path] of ['html','svg','math'].entries()){
      expect(await host.call('evaluate',`(()=>{
        const a=document.querySelectorAll('a')[${i}];a.focus();return document.activeElement===a;
      })()`)).toBe(true);
      await host.call('press','Enter');
      expect(navigations).toHaveLength(i);
      await host.call('press','Enter');
      expect(navigations.map(entry=>entry[0]).at(-1)).toBe(root+'/'+path);
    }
    expect(navigations).toHaveLength(3);
    expect(await host.call('evaluate','events')).toEqual(['html','svg','math'].flatMap(path=>
      [['/'+path,0,true],['/'+path,0,true]]));
    expect(await host.call('evaluate',`document.querySelector("button").focus();document.activeElement.localName`)).toBe('button');
  }finally{host.close()}
},25000);

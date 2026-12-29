import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withFrame(source,testFrame) {
  const requests=[];
  const host=new RendererHost({timeout:30000,fetch:async url=>{
    const path=new URL(url).pathname;
    requests.push(path);
    return new Response('<!doctype html><body>'+path,{headers:{'content-type':'text/html'}});
  }});
  try {
    await host.call('resize',300,200,1);
    await host.call('loadDocument',{url:'https://parent.test/page',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    await testFrame(source=>host.call('evaluate',source),requests);
  } finally {await host.close();}
}

test('lazy iframe retains its blank window until intersection and preserves the selected URL',async()=>{
  await withFrame(`<base href="/first/"><div style="height:5000px"></div>
    <iframe id="child" loading="lazy" src="child"></iframe>`,async(evaluate,requests)=>{
    expect(await evaluate('child.contentWindow.location.href')).toBe('about:blank');
    expect(requests).toEqual([]);
    expect(await evaluate(`new Promise(resolve=>{
      document.querySelector("base").href="/second/";
      child.onload=()=>resolve(child.contentDocument.body.textContent);
      child.scrollIntoView();
    })`)).toBe('/first/child');
    expect(requests).toEqual(['/first/child']);
  });
},30000);

test('lazy iframe changes replace the deferred navigation and eager loading resumes only the last request',async()=>{
  await withFrame('<iframe id="child" hidden loading="lazy" src="old"></iframe>',async(evaluate,requests)=>{
    expect(await evaluate(`new Promise(resolve=>{
      child.onload=()=>resolve(child.contentDocument.body.textContent);
      child.src='/intermediate';
      child.src='/final';
      child.loading='eager';
    })`)).toBe('/final');
    expect(requests).toEqual(['/final']);
  });
},30000);

test('lazy srcdoc stays inactive until resumed and non-scripted child frames eagerly load descendants',async()=>{
  await withFrame(`<iframe id="first" hidden loading="lazy" srcdoc="<p>One"></iframe>
    <iframe id="second" sandbox="allow-same-origin" srcdoc="<iframe hidden loading='lazy' src='/nested'></iframe>"></iframe>`,
    async(evaluate,requests)=>{
      expect(await evaluate('[first.contentDocument.body.textContent, second.contentDocument.querySelector("iframe").contentDocument.body.textContent]'))
        .toEqual(['','/nested']);
      expect(requests).toEqual(['/nested']);
      expect(await evaluate(`new Promise(resolve=>{
        first.onload=()=>resolve(first.contentDocument.body.textContent);
        first.removeAttribute('loading');
      })`)).toBe('One');
    });
},30000);

test('form navigation supersedes an unstarted iframe request and preserves an empty query',async()=>{
  await withFrame('<iframe name="child" hidden loading="lazy" src="old"></iframe><form id="submitter" action="/new" target="child"></form>',
    async(evaluate,requests)=>{
      expect(await evaluate(`new Promise(resolve=>{
        const frame=document.querySelector('iframe');
        frame.onload=()=>resolve(frame.contentWindow.location.href);
        submitter.submit();
        frame.hidden=false;
      })`)).toBe('https://parent.test/new?');
      expect(requests).toEqual(['/new']);
    });
},30000);

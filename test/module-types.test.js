import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const response=(body,mime,status=200)=>new Response(body,{status,headers:{'content-type':mime}});

test('document imports respect type, module identity, MIME, and failed fetch retries',async()=>{
  const requests=[],host=new RendererHost({fetch:async(url,options)=>{
    const path=new URL(url).pathname;
    requests.push([path,new Headers(options.headers).get('accept')]);
    if(path==='/json')return response('{"k":1}','application/vnd.test+json');
    if(path==='/style')return response('p { color: red }','text/css');
    if(path==='/bad')return response('{"k":1}','bad+json');
    if(path==='/retry'&&requests.filter(([p])=>p===path).length===1)return response('missing','text/plain',404);
    return response('export default 5','text/plain');
  }});
  try{
    await host.call('loadDocument',{url:'https://modules.test/',source:`<!doctype html><p>check</p>
      <script type="module">
        import sheet from './style' with {type:'css'};
        document.adoptedStyleSheets=[sheet];
        globalThis.moduleSheet=sheet;
      </script>`});
    const result=await host.call('evaluate',`(async()=>{
      const css=await import('./style',{with:{type:'css'}});
      const [json,text]=await Promise.all([
        import('./json',{with:{type:'json'}}),import('./json',{with:{type:'text'}})
      ]);
      const rejected=[];
      for(const [path,options] of [['./style'],['./bad',{with:{type:'json'}}],['./retry',{with:{type:'text'}}],
          ['./json',{with:{type:'js'}}],['./json',{with:{other:'text'}}],['./json',{with:{type:1}}]]){
        try{await import(path,options);rejected.push(false)}catch(e){rejected.push(e instanceof TypeError)}
      }
      const again=await import('./retry',{with:{type:'text'}});
      return [css.default instanceof CSSStyleSheet, css.default===globalThis.moduleSheet,
        getComputedStyle(document.querySelector('p')).color,json.default.k,text.default,again.default,rejected];
    })()`);
    expect(result).toEqual([true,true,'rgb(255, 0, 0)',1,'{"k":1}','export default 5',Array(6).fill(true)]);
    expect(requests.filter(([p])=>p==='/retry')).toHaveLength(2);
    expect(requests.filter(([p])=>p==='/json')).toEqual([
      ['/json','application/json,*/*;q=0.5'],['/json','text/plain,*/*;q=0.5'],
    ]);
  }finally{await host.close()}
},20000);

test('worker dynamic imports can load text and JSON but reject style sheets',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://modules.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
      const code=\`(async()=>{
        const text=await import('data:application/octet-stream,hi',{with:{type:'text'}});
        const json=await import('data:application/json,42',{with:{type:'json'}});
        let css=false;
        try{await import('data:text/css,body%7B%7D',{with:{type:'css'}})}catch(e){css=e instanceof TypeError}
        postMessage([text.default,json.default,css]);
      })()\`;
      const worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));
      worker.onmessage=e=>{worker.terminate();resolve(e.data)};
      worker.onerror=e=>reject(e.message);
    })`)).toEqual(['hi',42,true]);
  }finally{await host.close()}
},20000);

test('invalid static attributes fail before loading dependencies and use the importing realm',async()=>{
  const seen=[];
  const host=new RendererHost({fetch:async url=>{
    seen.push(new URL(url).pathname);
    return response('invalid','application/json');
  }});
  try{
    await host.call('loadDocument',{url:'https://modules.test/doc',source:`<!doctype html>
      <script>
        globalThis.errors=[];
        addEventListener('error',e=>{
          errors.push([e.error?.constructor===SyntaxError,e.error?.constructor===TypeError,e.filename]);
          e.preventDefault();
        });
      </script>
      <script type="module">import './never' with {unknown:'x'}; import 'unresolvable';</script>
      <script type="module">import './never' with {type:'javascript'};</script>
      <script type="module">import './bad.json' with {type:'json'};</script>`});
    await host.call('whenLoaded');
    expect(await host.call('evaluate','errors')).toEqual([
      [true,false,'https://modules.test/doc'],[false,true,'https://modules.test/doc'],
      [true,false,'https://modules.test/bad.json']
    ]);
    expect(seen).toEqual(['/bad.json']);
  }finally{await host.close()}
},20000);

test('linking rejects ambiguous exports before any bodies run and retries valid subgraphs',async()=>{
  const modules={
    '/left':"export let x='left'; log.push('left')",
    '/right':"export let x='right'; log.push('right')",
    '/both':"export * from './left'; export * from './right'; log.push('both')",
    '/bad':"import {x} from './both'; log.push('bad')",
    '/one':"export * from './left'",
    '/two':"export {x} from './left'",
    '/diamond':"export * from './one'; export * from './two'",
    '/invalid-a':"export {v} from './invalid-b'",
    '/invalid-b':"export {v} from './invalid-a'",
    '/cycle-a':"import {b} from './cycle-b'; export const a=()=>b()",
    '/cycle-b':"import {a} from './cycle-a'; export const b=()=>typeof a",
  };
  const host=new RendererHost({fetch:async url=>response(modules[new URL(url).pathname],'text/javascript')});
  try{
    await host.call('loadDocument',{url:'https://modules.test/',source:'<!doctype html><script>window.log=[]</script>'});
    expect(await host.call('evaluate',`(async()=>{
      const errors=[];
      for(let i=0;i<2;i++)try{await import('./bad')}catch(e){errors.push(e)}
      try{await import('./invalid-a')}catch(e){errors.push(e)}
      const initial=log.slice();
      const both=await import('./both');
      const diamond=await import('./diamond');
      const cycle=await import('./cycle-a');
      return [errors.length,errors.every(e=>e instanceof SyntaxError),errors[0]!==errors[1],initial,
        'x' in both,diamond.x,cycle.a(),log];
    })()`)).toEqual([3,true,true,[],false,'left','function',['left','right','both']]);
  }finally{await host.close()}
},25000);

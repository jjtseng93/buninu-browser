import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

test('worklets have independent module maps, cache dependencies and distinguish runtime errors from fetch and parse failures',async()=>{
  const requests=[];
  const network=new NetworkService({fetch:async url=>{
    const path=new URL(url).pathname;
    requests.push(path);
    const text=path==='/root.js'?'import "./leaf.js";':path==='/throw.js'?'throw Error("runtime")':
      path==='/syntax.js'?'export let = ;':'export const a=1';
    return new Response(text,{status:path==='/missing'?404:200,headers:{'content-type':'text/javascript'}});
  }});
  const host=new RendererHost({network,timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://worklet.test/',source:'<!doctype html><body>'});
    const result=await host.call('evaluate',`(async()=>{
      const audio=new OfflineAudioContext(1,128,8000).audioWorklet;
      const kinds=[CSS.paintWorklet,CSS.layoutWorklet,CSS.animationWorklet,audio];
      for(const value of kinds)await Promise.all([value.addModule('/root.js'),value.addModule('/root.js')]);
      const paint=CSS.paintWorklet;
      const value=await paint.addModule('/throw.js');
      const errors=[];
      for(const url of ['/syntax.js','/missing','file:///invalid','http://[invalid']){
        try{await paint.addModule(url)}catch(e){errors.push([e.name,e instanceof DOMException||e instanceof SyntaxError])}
      }
      return [value===undefined,kinds.every(w=>w instanceof Worklet),paint===kinds[0],new Set(kinds).size,errors];
    })()`);
    expect(result).toEqual([true,true,true,4,[['SyntaxError',true],['AbortError',true],['AbortError',true],['SyntaxError',true]]]);
    expect(requests.filter(p=>p==='/root.js')).toHaveLength(4);
    expect(requests.filter(p=>p==='/leaf.js')).toHaveLength(4);
    await host.call('loadDocument',{url:'http://worklet.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate',`['paintWorklet' in CSS,'Worklet' in globalThis]`)).toEqual([false,false]);
  }finally{await host.close()}
},30000);

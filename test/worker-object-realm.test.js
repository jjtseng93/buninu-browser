import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

for(const type of ['classic','module'])test(type+' workers own their literal prototypes and JSON containers',async()=>{
  const source=`
    const initial=Object.prototype.local
    Object.prototype.local=1
    Array.prototype.item=2
    const values=[{},new Object(),JSON.parse('{}'),Object.fromEntries([])]
    const arrays=[[],new Array(),JSON.parse('[]'),Object.keys({})]
    onmessage=()=>{
      postMessage([initial??0,
        values.every(o=>Object.getPrototypeOf(o)===Object.prototype && o.local===1),
        arrays.every(a=>Object.getPrototypeOf(a)===Array.prototype && a.local===1 && a.item===2),
        Object.getPrototypeOf({__proto__:null})===null,
        Function('return ({}).local')(),
        JSON.parse('{"a":[{}]}').a[0].local]);
    }
  `;
  const host=new RendererHost({timeout:15000,fetch:async()=>new Response(source,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://local.test/',source:'<body>'});
    const result=await host.call('evaluate',`(async()=>{
      const run=()=>new Promise(resolve=>{
        const w=new Worker('/test.js',{type:'${type}'});
        w.onerror=e=>resolve(e.message);
        w.onmessage=e=>{resolve(e.data);w.terminate()};
        w.postMessage(1);
      });
      return [await run(),await run(),({}).local??0,[].item??0];
    })()`);
    const values=[0,true,true,true,1,1];
    expect(result).toEqual([values,values,0,0]);
  }finally{host.close()}
},30000);

for(const type of ['classic','module'])test(type+' Worker class and function prototypes join the worker realm without changing explicit inheritance',async()=>{
  const source=`
    'use strict';
    class Base {
      static original=Object.getPrototypeOf(this.prototype);
      get answer(){return 42}
      inspect(){
        let n=0;
        for(let current=this;current!==Object.prototype;current=Object.getPrototypeOf(current)){
          Object.getOwnPropertyDescriptors(current);
          ++n;
        }
        return n;
      }
    }
    class Derived extends Base {}
    class NoParent extends null {}
    function Plain() {}
    const fn=()=>({ok:true})
    const container={method(){},fn}
    onmessage=()=>{
      try{
        const local=f=>Object.getPrototypeOf(f)===Function.prototype;
        const saved=Object;
        globalThis.Object=null;
        const dynamic=Function('return class {}')();
        globalThis.Object=saved;
        postMessage([new Derived().inspect(),Base.original===Object.prototype,
          Object.getPrototypeOf(Derived)===Base,Object.getPrototypeOf(NoParent.prototype)===null,
          Object.getPrototypeOf(Plain.prototype)===Object.prototype,
          [Plain,fn,Base,Base.prototype.inspect,container.method].every(local),
          fn.name,fn().ok,Object.getPrototypeOf(dynamic.prototype)===Object.prototype]);
      }catch(e){postMessage(e.message)}
    }
  `;
  const host=new RendererHost({timeout:15000,fetch:async()=>new Response(source,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://local.test/',source:'<body>'});
    const result=await host.call('evaluate',`new Promise(resolve=>{
      const w=new Worker('/classes.js',{type:'${type}'});
      w.onerror=e=>resolve(e.message);
      w.onmessage=e=>{resolve(e.data);w.terminate()};
      w.postMessage(1);
    })`);
    expect(result).toEqual([3,true,true,true,true,true,'fn',true,true]);
  }finally{host.close()}
},20000);

test('strict worker scripts can shadow and restore their original name',async()=>{
  const script=`"use strict";
    const initial=self.name;
    let result;
    for(var name in {replacement:true})result=self.name;
    const property=Object.getOwnPropertyDescriptor(self,'name');
    delete self.name;
    const data=[initial,result,property.writable,property.enumerable,property.configurable,self.name];
    if('onconnect' in self)self.onconnect=e=>e.ports[0].postMessage(data);
    else postMessage(data);`;
  const host=new RendererHost({timeout:15000,fetch:async()=>new Response(script,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://local.test/',source:'<body>'});
    for(const shared of [false,true]){
      expect(await host.call('evaluate',`new Promise(resolve=>{
        const w=new ${shared?'SharedWorker':'Worker'}('/scope.js',{name:'original'});
        w.onerror=e=>resolve(e.message);
        (w.port??w).onmessage=e=>{resolve(e.data);if(w.port)w.port.close();else w.terminate()};
      })`)).toEqual(['original','replacement',true,true,true,'original']);
    }
  }finally{await host.close();}
});

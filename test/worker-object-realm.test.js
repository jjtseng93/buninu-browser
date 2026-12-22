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

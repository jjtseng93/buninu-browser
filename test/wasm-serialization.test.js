import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source){
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://clone.test/',source:'<!doctype html>'});
    return await host.call('evaluate',`(async()=>{${source}})()`);
  }finally{await host.close()}
}

test('non-isolated messages reject shared Wasm data in getter order without committing transfers',async()=>{
  const results=await run(`
    const memory=new WebAssembly.Memory({initial:1,maximum:1,shared:true});
    const buffer=memory.buffer,view=new Int32Array(buffer),ports=new MessageChannel();
    Object.setPrototypeOf(memory,null);
    Object.defineProperty(memory,'buffer',{enumerable:true,get(){throw Error('expando')}});
    const broadcast=new BroadcastChannel('test');
    const errors=[];
    for(const send of [(v,b)=>ports.port1.postMessage(v,[b]),(v,b)=>postMessage(v,'*',[b]),
        v=>broadcast.postMessage(v),(v,b)=>structuredClone(v,{transfer:[b]})]){
      const b=new ArrayBuffer(2),calls=[];
      try{send([{get a(){calls.push(1);return memory}},{get b(){calls.push(2)}}],b)}
      catch(e){errors.push([e instanceof DOMException,e.name,calls,b.byteLength])}
    }
    for(const payload of [buffer,view,new Map([[memory,true]])]){
      try{structuredClone(payload)}catch(e){errors.push(e.name)}
    }
    ports.port1.close();ports.port2.close();broadcast.close();
    return [crossOriginIsolated,errors];
  `);
  expect(results).toEqual([false,[...Array(4).fill([true,'DataCloneError',[1],2]),...Array(3).fill('DataCloneError')]]);
},20000);

test('storage rejects Wasm modules in traversal order while ordinary clones remain executable',async()=>{
  expect(await run(`
    const module=new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
    const log=[];
    const data={get a(){log.push('a');return module},get b(){log.push('b')}};
    for(const key of ['pushState','replaceState']){
      try{history[key](data,'','/unexpected')}catch(e){log.push(e.name)}
    }
    return [log,location.pathname,history.state,structuredClone(module) instanceof WebAssembly.Module];
  `)).toEqual([['a','DataCloneError','a','DataCloneError'],'/',null,true]);
},20000);

test('headless notifications serialize data synchronously and report unavailable display asynchronously',async()=>{
  expect(await run(`
    const module=new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
    const log=[];
    try{new Notification('test',{data:[{get x(){log.push('before')}},module,{get y(){log.push('after')}}]})}
    catch(e){log.push(e.name)}
    const info={items:[1]};
    const notification=new Notification('title',{data:info,icon:'/icon'});
    info.items[0]=2;
    const failed=new Promise(resolve=>notification.onerror=e=>resolve([e.type,e.target===notification]));
    return [log,notification.title,notification.icon,notification.data===notification.data,
      notification.data.items[0],await failed,await Notification.requestPermission()];
  `)).toEqual([['before','DataCloneError'],'title','https://clone.test/icon',true,1,['error',true],'default']);
},20000);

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

test('BroadcastChannel sends local Wasm modules to dedicated workers and messageerror across agent clusters',async()=>{
  const partition={},hosts=[];
  const open=async(origin='https://clone.test',storagePartition='default')=>{
    const host=new RendererHost({sharedWorkerPartition:partition,storagePartition});
    hosts.push(host);
    await host.call('loadDocument',{url:origin+'/',source:'<!doctype html>'});
    await host.call('evaluate',`globalThis.inbox=[];globalThis.channel=new BroadcastChannel('multi');
      channel.onmessage=e=>inbox.push(e.data);channel.onmessageerror=e=>inbox.push([e.type,e.data]);true`);
    return host;
  };
  try{
    const a=await open(),b=await open(),other=await open('https://other.test'),third=await open('https://clone.test','third-party:https://outer.test');
    await a.call('evaluate',`(()=>{
      const url=URL.createObjectURL(new Blob(["const c=new BroadcastChannel('multi');c.onmessage=e=>{if(e.data instanceof WebAssembly.Module)postMessage('module')};postMessage('ready')"]));
      const worker=new Worker(url);
      return new Promise(resolve=>worker.onmessage=e=>{
        if(e.data==='ready'){
          channel.postMessage('start');
          channel.postMessage(new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])));
          channel.postMessage('finish');
        }else{worker.terminate();resolve(e.data)}
      });
    })()`).then(value=>expect(value).toBe('module'));
    for(let i=0;i<80&&await b.call('evaluate','inbox.length')<3;i++)await Bun.sleep(15);
    expect(await b.call('evaluate','inbox')).toEqual(['start',['messageerror',null],'finish']);
    for(const host of [a,other,third])expect(await host.call('evaluate','inbox')).toEqual([]);
  }finally{for(const host of hosts)host.close()}
},30000);

test('same-site renderer messages retain the compiled slice and aliases across clones and streaming',async()=>{
  const host=new RendererHost({fetch:async url=>new Response(`<!doctype html><script>
    onmessage=e=>{
      const [m,alias,entries]=e.data;
      e.source.postMessage([m instanceof WebAssembly.Module,m===alias,entries.get(m)===m,
        new WebAssembly.Instance(m).exports.answer()],e.origin);
    };
    onmessageerror=e=>parent.postMessage(e.type,'*');
  </script>`,{headers:{'content-type':'text/html',...(String(url).endsWith('/keyed')?{'Origin-Agent-Cluster':'?1'}:{})}})});
  try{
    await host.call('loadDocument',{url:'https://a.clone.test/',source:'<!doctype html><body>'});
    let result=await host.call('evaluate',`globalThis.moduleRoundTrip=(async()=>{
      const data=new Uint8Array([9,0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,7,10,1,6,97,110,115,119,101,114,0,0,10,6,1,4,0,65,42,11,9]);
      const bytes=data.subarray(1,-1);
      const response=()=>new Response(bytes,{headers:{'Content-Type':'application/wasm'}});
      const m=new WebAssembly.Module(bytes),copy=structuredClone([m,m]);
      const modules=[copy[0],await WebAssembly.compile(bytes),await WebAssembly.compileStreaming(response()),
        (await WebAssembly.instantiateStreaming(response())).module];
      bytes.fill(0);
      const results=[copy[0]===copy[1],copy[0]!==m];
      for(const src of ['https://b.clone.test/frame','https://b.clone.test/keyed','https://else.test/frame']){
        const f=document.createElement('iframe');
        await new Promise(resolve=>{f.onload=resolve;f.src=src;document.body.append(f)});
        for(const module of (src.endsWith('/frame')&&src.includes('b.clone.test')?modules:[m])){
          results.push(await new Promise(resolve=>{
            onmessage=e=>resolve(e.data);
            f.contentWindow.postMessage([module,module,new Map([[module,module]])],'*');
          }));
        }
        f.remove();
      }
      return results;
    })()`);
    // Three remote renderer starts can span more than one five-second
    // evaluation. Observe the same promise under the original test deadline.
    for(let i=0;i<4&&result===undefined;i++)result=await host.call('evaluate','moduleRoundTrip');
    expect(result).toEqual([true,true,...Array(4).fill([true,true,true,42]),'messageerror','messageerror']);
  }finally{host.close()}
},30000);

import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const base='https://shared.test/';
const counter=`
  let count=0;
  onconnect=e=>{
    const port=e.ports[0],n=++count;
    port.onmessage=m=>port.postMessage([n,count,name,location.pathname,m.data,
      self instanceof SharedWorkerGlobalScope,self instanceof WorkerGlobalScope,
      e.source===port,e instanceof MessageEvent,port instanceof MessagePort,
      typeof postMessage,typeof DedicatedWorkerGlobalScope,typeof document,typeof Bun,typeof process]);
  };
`;
async function fixture(routes,run) {
  const hosts=[],requests=[];
  const network=new NetworkService({fetch:async(url,init)=>{
    const path=new URL(url).pathname;
    requests.push([path,new Headers(init.headers).get('referer')]);
    const source=routes[path];
    return new Response(source??'',{status:source==null?404:200,headers:{'content-type':'text/javascript'}});
  }});
  const partition={};
  const open=async(url=base+'page',sharedWorkerPartition=partition)=>{
    const host=new RendererHost({network,sharedWorkerPartition,timeout:20000});
    hosts.push(host);
    await host.call('loadDocument',{url,source:'<!doctype html><body>'});
    return host;
  };
  try{await run(open,requests)}finally{for(const host of hosts)host.close()}
}

const connect=(url='/counter.js',options='one')=>`new Promise(resolve=>{
  const w=globalThis.shared=new SharedWorker(${JSON.stringify(url)},${JSON.stringify(options)});
  w.onerror=e=>resolve('error '+e.message);
  w.port.postMessage('hello');
  w.port.onmessage=e=>resolve([w instanceof SharedWorker,w instanceof EventTarget,
    w.port===w.port,w.port instanceof MessagePort,e.target===w.port,...e.data]);
})`;
const response=(n,count)=>[true,true,true,true,true,n,count,'one','/counter.js','hello',
  true,true,true,true,true,'undefined','undefined','undefined','undefined','undefined'];

test('one shared worker owns a single global across two renderers and outlives its first owner',async()=>{
  await fixture({'/counter.js':counter},async(open,requests)=>{
    const a=await open(),b=await open(base+'other');
    expect(a.pid).not.toBe(b.pid);
    expect(await a.call('evaluate',connect())).toEqual(response(1,1));
    expect(await b.call('evaluate',connect())).toEqual(response(2,2));
    expect(requests).toEqual([['/counter.js',base+'page']]);
    a.close();
    expect(await b.call('evaluate',connect())).toEqual(response(3,3));
    expect(await b.call('evaluate',`new Promise(resolve=>{
      shared.port.onmessage=e=>resolve(e.data.slice(0,2));shared.port.postMessage(1);
    })`)).toEqual([3,3]);
  });
},45000);

test('shared workers separate names, origins and partitions, reject incompatible reuse and release on navigation',async()=>{
  await fixture({'/counter.js':counter},async(open)=>{
    const a=await open(),b=await open(base+'other',{}),c=await open('https://second.test/');
    for(const host of [a,b,c])expect(await host.call('evaluate',connect())).toEqual(response(1,1));
    expect((await a.call('evaluate',connect('/counter.js','another'))).slice(5,8)).toEqual([1,1,'another']);
    for(const options of [{type:'module',name:'one'},{credentials:'omit',name:'one'}])
      expect(await a.call('evaluate',connect('/counter.js',options))).toContain('error ');
    expect(await a.call('evaluate',connect())).toEqual(response(2,2));
    await a.call('loadDocument',{url:base+'reloaded',source:'<body>'});
    expect(await a.call('evaluate',connect())).toEqual(response(1,1));
  });
},45000);

test('shared worker modules receive real transferred ports and preserve aliases, bytes and pending messages',async()=>{
  await fixture({
    '/module.js':`import {prefix} from "./value.js";
      self.onconnect=({ports:[p]})=>p.onmessage=e=>{
        const q=e.ports[0],{port,bytes}=e.data;
        q.onmessage=m=>q.postMessage([prefix,m.data,q===port,bytes[0],self.name]);
      };`,
    '/value.js':'export const prefix="module"',
  },async(open)=>{
    const host=await open();
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const worker=new SharedWorker('/module.js',{name:'test',type:'module'});
      worker.onerror=e=>resolve(e.message);
      const ch=new MessageChannel(),bytes=new Uint8Array([11]);
      ch.port1.postMessage(5);
      worker.port.postMessage({port:ch.port2,bytes},[ch.port2,bytes.buffer]);
      ch.port1.onmessage=e=>resolve([bytes.byteLength,...e.data]);
    })`)).toEqual([0,'module',5,true,11,'test']);
  });
},30000);

test('worker creation checks origin, URL conversion, invalid options and asynchronous startup failures',async()=>{
  await fixture({},async(open,requests)=>{
    const host=await open();
    expect(await host.call('evaluate',`(()=>{
      const attempt=fn=>{try{fn();return 'ok'}catch(e){return e.name}};
      return [attempt(()=>new SharedWorker()), attempt(()=>new SharedWorker({toString(){throw new RangeError()}})),
        attempt(()=>new SharedWorker('http://[')),attempt(()=>new SharedWorker('/x',{type:'other'}))];
    })()`)).toEqual(['TypeError','RangeError','SyntaxError','TypeError']);
    for(const url of ['https://other.test/x','file:///x','about:blank','unsupported:'])
      expect(await host.call('evaluate',connect(url))).toContain('error ');
    expect(requests).toHaveLength(0);
    expect(await host.call('evaluate',connect('/missing.js'))).toContain('error ');
    expect(requests).toEqual([['/missing.js',base+'page']]);
    const opaque=await open('data:,');
    expect(await opaque.call('evaluate',`(()=>{try{new SharedWorker('data:,')}catch(e){return e.name}})()`)).toBe('SecurityError');
  });
},30000);

test('revocation after construction does not invalidate a shared worker Blob startup lease',async()=>{
  await fixture({},async(open,requests)=>{
    const host=await open();
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const b=new Blob(["onconnect=e=>e.source.postMessage('ok')"],{type:'text/javascript'});
      b.arrayBuffer=()=>{throw Error('No author hooks')};
      const url=URL.createObjectURL(b);
      const w=new SharedWorker(url);
      URL.revokeObjectURL(url);
      w.port.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message);
    })`)).toBe('ok');
    expect(requests).toHaveLength(0);
  });
},30000);

test('a data worker has an opaque origin and close ends that worker generation',async()=>{
  await fixture({},async(open,requests)=>{
    const host=await open();
    for(let i=0;i<2;i++){
      const value=await host.call('evaluate',`new Promise(resolve=>{
        const w=new SharedWorker("data:,let n=0;onconnect=e=>{e.source.postMessage([++n,self.origin,location.origin]);close()}");
        w.port.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message);
      })`);
      expect(value).toEqual([1,'null','null']);
    }
    expect(requests).toHaveLength(0);
  });
},30000);

test('a same-origin iframe and the top document join the same worker with independent ports',async()=>{
  await fixture({'/counter.js':counter},async(open)=>{
    const host=await open();
    expect(await host.call('evaluate',connect())).toEqual(response(1,1));
    const result=await host.call('evaluate',`new Promise(resolve=>{
      const frame=document.createElement('iframe');
      frame.onload=()=>{
        const w=new frame.contentWindow.SharedWorker('/counter.js','one');
        w.port.onmessage=e=>{resolve(e.data.slice(0,2));frame.remove()};
        w.port.postMessage(0);
      };
      frame.srcdoc='<body>frame</body>';
      document.body.append(frame);
    })`);
    expect(result).toEqual([2,2]);
    expect(await host.call('evaluate',connect())).toEqual(response(3,3));
  });
},30000);

test('shared workers with or without COEP keep agent cluster boundaries for isolated clients',async()=>{
  const network=new NetworkService({fetch:async url=>new Response(`
    onconnect=e=>{
      const port=e.ports[0];
      port.onmessageerror=()=>port.postMessage('blocked');
      port.onmessage=()=>port.postMessage('unexpected');
      port.postMessage([crossOriginIsolated,typeof SharedArrayBuffer]);
    };`,{headers:{'content-type':'text/javascript',
      ...(String(url).endsWith('/allowed.js')?{'Cross-Origin-Embedder-Policy':'require-corp'}:{})}})});
  const host=new RendererHost({network,timeout:15000});
  try{
    await host.call('loadDocument',{url:base,source:'<!doctype html>',
      isolation:{isolated:true,embedder:'require-corp'}});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const worker=new SharedWorker('/allowed.js'),received=[];
      worker.port.onmessage=e=>{
        received.push(e.data);
        if(received.length===1)worker.port.postMessage(new WebAssembly.Memory({initial:1,maximum:1,shared:true}));
        else resolve(received);
      };
    })`)).toEqual([[false,'undefined'],'blocked']);
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const worker=new SharedWorker('/missing.js');
      worker.onerror=e=>{e.preventDefault();resolve('blocked')};
      worker.port.onmessage=e=>resolve(e.data);
    })`)).toEqual([false,'undefined']);
  }finally{host.close()}
},26000);

test('a shared worker has OPFS and its own agent cluster even with an isolated first client',async()=>{
  const script=`let n=0;
    onconnect=async e=>{
      const id=++n,root=await navigator.storage.getDirectory();
      e.ports[0].postMessage([id,crossOriginIsolated,typeof SharedArrayBuffer,root instanceof FileSystemDirectoryHandle]);
    };`;
  await fixture({'/opfs.js':script},async open=>{
    const isolated=await open();
    await isolated.call('loadDocument',{url:base+'isolated',source:'<!doctype html>',
      isolation:{isolated:true,embedder:'require-corp'}});
    expect(await isolated.call('evaluate','crossOriginIsolated')).toBeTrue();
    const run=url=>`new Promise(resolve=>{
      const w=globalThis.shared=new SharedWorker(${url});
      w.onerror=()=>resolve('error');
      w.port.onmessage=e=>resolve(e.data);
    })`;
    expect(await isolated.call('evaluate',run("'/opfs.js'"))).toEqual([1,false,'undefined',true]);
    const ordinary=await open();
    expect(await ordinary.call('evaluate',run("'/opfs.js'"))).toEqual([2,false,'undefined',true]);
    const blob=`URL.createObjectURL(new Blob([${JSON.stringify(script)}],{type:'text/javascript'}))`;
    expect(await isolated.call('evaluate',run(blob))).toEqual([1,false,'undefined',true]);
  });
},30000);

test('opaque shared workers inherit HTTPS mixed-content checks without creator cookie authority',async()=>{
  const seen=[];
  const network=new NetworkService({fetch:async(url,init)=>{
    seen.push([url,init.headers.get('origin'),init.headers.get('cookie')]);
    return new Response('ok',{headers:{'access-control-allow-origin':'*'}});
  }});
  const host=new RendererHost({network,timeout:15000});
  const script=`onconnect=async e=>{
    const blocked=await fetch('http://insecure.test/').then(()=>false,()=>true);
    const text=await fetch('https://shared.test/ok').then(r=>r.text(),e=>e.name);
    e.source.postMessage([origin,blocked,text]);close();
  }`;
  try{
    await host.call('loadDocument',{url:base,source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      document.cookie='test=1';
      const w=new SharedWorker(${JSON.stringify('data:text/javascript,'+encodeURIComponent(script))});
      w.port.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message);
    })`)).toEqual(['null',true,'ok']);
    expect(seen).toEqual([[base+'ok','null',null]]);
  }finally{await host.close();}
},25000);

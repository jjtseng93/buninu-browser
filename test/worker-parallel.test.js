import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function isolated(code,network,inspect){
  const host=new RendererHost({network,timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://threads.test/',source:'<!doctype html><body>',isolation:{isolated:true,embedder:'require-corp'}});
    const result=await host.call('evaluate',`(async()=>{
      function worker(source,type='classic'){
        const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        const w=new Worker(url,{type});
        URL.revokeObjectURL(url);
        return w;
      }
      ${code}
    })()`);
    await inspect?.(host);
    return result;
  }finally{await host.close()}
}

test('a blocked worker can be notified by a second agent using shared Wasm memory',async()=>{
  const result=await isolated(`
    const memory=new WebAssembly.Memory({initial:1,maximum:1,shared:true});
    const a=worker('onmessage=e=>{const v=new Int32Array(e.data.buffer);postMessage(["ready",crossOriginIsolated,typeof Bun,typeof process]);const r=Atomics.wait(v,0,0,5000);postMessage([r,v[1]])}');
    const b=worker('onmessage=e=>{const v=new Int32Array(e.data.buffer);v[1]=42;function wake(){if(Atomics.notify(v,0))postMessage(1);else setTimeout(wake,1)}wake()}','module');
    return new Promise(resolve=>{
      const log=[];
      const finish=x=>{a.terminate();b.terminate();resolve(x)};
      a.onerror=b.onerror=e=>finish('error '+e.message);
      a.onmessage=e=>{log.push(e.data);if(e.data[0]==='ready')b.postMessage(memory);else if(log.length===3)finish(log)};
      b.onmessage=e=>{log.push(e.data);if(log.length===3)finish(log)};
      a.postMessage(memory);
      setTimeout(()=>finish(['timeout',log]),3600);
    })
  `);
  expect(result[0]).toEqual(['ready',true,'undefined','undefined']);
  expect(result).toContainEqual(['ok',42]);
  expect(result).toContain(1);
},25000);

test('a nested worker can start and wake a blocked parent',async()=>{
  const child=`onmessage=e=>{
    const v=new Int32Array(e.data);
    Atomics.store(v,0,37);
    Atomics.notify(v,0);
  }`;
  const parent=`onmessage=e=>{
    const url=URL.createObjectURL(new Blob([${JSON.stringify(child)}],{type:"text/javascript"}));
    const worker=new Worker(url);
    URL.revokeObjectURL(url);
    const v=new Int32Array(e.data);
    worker.postMessage(e.data);
    const status=Atomics.wait(v,0,0,3000);
    postMessage([status,Atomics.load(v,0)]);
  }`;
  const [status,value]=await isolated(`
    const w=worker(${JSON.stringify(parent)});
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.postMessage(new SharedArrayBuffer(4));
    })
  `);
  expect(['ok','not-equal']).toContain(status);
  expect(value).toBe(37);
},25000);

test('isolated workers use the document network and storage and receive transferred ports',async()=>{
  const source=`onmessage=async e=>{
    const port=e.ports[0];
    try{
      const text=await (await fetch('/ping')).text();
      const request=indexedDB.open('parallel');
      request.onerror=()=>port.postMessage(request.error.name);
      request.onsuccess=()=>{
        request.result.close();
        port.postMessage([text,e.data===port,navigator.hardwareConcurrency]);
      };
    }catch(error){port.postMessage(String(error))}
  }`;
  const network=new NetworkService({fetch:async url=>new Response(
    new URL(url).pathname==='/worker.js'?source:'pong',
    {headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp'}}
  )});
  const result=await isolated(`
    const w=new Worker('/worker.js');
    const {port1,port2}=new MessageChannel();
    const reply=await new Promise(resolve=>{
      w.onerror=e=>resolve(e.message);
      port1.onmessage=e=>resolve(e.data);
      w.postMessage(port2,[port2]);
    });
    w.terminate();
    return [reply,(await indexedDB.databases()).some(db=>db.name==='parallel'),navigator.hardwareConcurrency];
  `,network);
  expect(result).toEqual([['pong',true,result[2]],true,result[2]]);
},25000);

test('sibling workers exchange transferred ports while their parent is in Atomics.wait',async()=>{
  const left=`onmessage=e=>{
    const p=e.ports[0],v=new Int32Array(e.data),channel=new MessageChannel();
    channel.port1.onmessage=event=>{
      Atomics.store(v,0,event.data);Atomics.notify(v,0);
    };
    p.postMessage({port:channel.port2,n:61},[channel.port2]);
  }`;
  const right=`onmessage=e=>{
    e.ports[0].onmessage=event=>{
      const {port,n}=event.data;
      if(port===event.ports[0])port.postMessage(n+1);
    };
  }`;
  const parent=`onmessage=e=>{
    const spawn=source=>new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
    const a=spawn(${JSON.stringify(left)}),b=spawn(${JSON.stringify(right)});
    const {port1,port2}=new MessageChannel(),view=new Int32Array(e.data);
    a.postMessage(e.data,[port1]);b.postMessage(e.data,[port2]);
    Atomics.wait(view,0,0,3000);
    postMessage(Atomics.load(view,0));
  }`;
  const result=await isolated(`
    const w=worker(${JSON.stringify(parent)});
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.postMessage(new SharedArrayBuffer(4));
    });
  `);
  expect(result).toBe(62);
},25000);

test('a returned port drains queued messages in order and outlives its forwarding worker',async()=>{
  const source=`onmessage=e=>{
    const p=e.ports[0];
    p.onmessage=()=>postMessage('old owner');
    postMessage({p,map:new Map([[p,p]])},[p]);
    close();
  }`;
  const result=await isolated(`
    const w=worker(${JSON.stringify(source)}),{port1,port2}=new MessageChannel();
    const returned=new Promise(resolve=>{w.onmessage=resolve});
    port1.postMessage('queued');
    w.postMessage(null,[port2]);
    port1.postMessage('in flight');
    const e=await returned;
    w.terminate();
    const {p,map}=e.data;
    if(!p||p!==e.ports[0]||map.get(p)!==p)return 'wrong owner';
    return new Promise(resolve=>{
      const values=[];
      const finish=()=>{port1.close();p.close();resolve(values)};
      p.onmessage=event=>{
        values.push(event.data);
        if(event.data==='local')p.postMessage('reply');
      };
      port1.onmessage=event=>{values.push(event.data);finish()};
      port1.postMessage('local');
      setTimeout(finish,1200);
    });
  `);
  expect(result).toEqual(['queued','in flight','local','reply']);
},25000);

test('an isolated worker can use a SharedWorker port from a different renderer',async()=>{
  const shared=`onconnect=e=>{
    const p=e.ports[0];
    p.onmessage=event=>p.postMessage('echo '+event.data);
  }`;
  const source=`onmessage=e=>{
    const p=e.ports[0];
    const seen=[];
    p.onmessage=event=>{
      seen.push(event.data);
      if(seen.length===2){p.close();postMessage(seen)}
    };
    p.postMessage('worker');
  }`;
  const result=await isolated(`
    const shared=new SharedWorker('/echo.js');
    const w=worker(${JSON.stringify(source)});
    return new Promise(resolve=>{
      w.onerror=shared.onerror=e=>resolve(e.message);
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      shared.port.postMessage('page');
      w.postMessage(null,[shared.port]);
    });
  `,new NetworkService({fetch:async()=>new Response(shared,{headers:{'Content-Type':'text/javascript'}})}));
  expect(result).toEqual(['echo page','echo worker']);
},25000);

test('self.close drains messages through the end of the current worker task',async()=>{
  const result=await isolated(`
    const w=worker("onmessage=()=>{postMessage(1);close();postMessage(2);Promise.resolve().then(()=>postMessage(3))}");
    return new Promise(resolve=>{
      const log=[];
      w.onmessage=e=>{log.push(e.data);if(log.length===3)resolve(log)};
      w.postMessage(null);
      setTimeout(()=>resolve(log),3000);
    });
  `);
  expect(result).toEqual([1,2,3]);
},25000);

test('isolated worker WebSockets use the worker URL, events and binary types through the document network',async()=>{
  const seen=[];
  const server=Bun.serve({hostname:'127.0.0.1',port:0,
    fetch(req,server){
      seen.push([req.headers.get('origin'),req.headers.get('sec-websocket-protocol'),req.headers.get('cookie')]);
      if(!server.upgrade(req,{headers:{'Sec-WebSocket-Protocol':'echo'}}))return new Response('failed',{status:400});
    },
    websocket:{message(socket,data){socket.send(data)}},
  });
  const source=`
    const ws=new WebSocket('socket','echo'), log=[];
    ws.onopen=e=>{
      log.push([ws.url,ws.protocol,ws instanceof EventTarget,e instanceof Event,e.isTrusted]);
      ws.send('hello');
      const bytes=new Uint8Array([1,2,3,4]);
      ws.send(bytes.subarray(1,3));bytes.fill(0);
    };
    ws.onmessage=async e=>{
      if(typeof e.data==='string')log.push([e.data,e.origin,e instanceof MessageEvent,e.isTrusted]);
      else if(ws.binaryType==='blob'){
        log.push([e.data instanceof Blob,...new Uint8Array(await e.data.arrayBuffer())]);
        ws.binaryType='arraybuffer';
        ws.send(new Blob([new Uint8Array([5,6])]));
      }else{
        log.push([e.data instanceof ArrayBuffer,...new Uint8Array(e.data)]);
        ws.close(4001,'ok');
      }
    };
    ws.onerror=()=>log.push('error');
    ws.onclose=e=>postMessage([...log,[e instanceof CloseEvent,e instanceof Event,e.code,e.reason,ws.readyState]]);
  `;
  const network=new NetworkService({
    fetch:async()=>new Response(source,{headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp'}}),
    webSocket:(url,options)=>new WebSocket('ws://127.0.0.1:'+server.port+'/',options),
  });
  network.setDocumentCookie('https://threads.test/','sid=worker; Secure; SameSite=Strict');
  try{
    const result=await isolated(`
      const w=new Worker('/dir/worker.js',{type:'module'});
      return new Promise(resolve=>{
        const finish=value=>{w.terminate();resolve(value)};
        w.onmessage=e=>finish(e.data);
        w.onerror=e=>finish(e.message);
        setTimeout(()=>finish('timeout'),5000);
      });
    `,network);
    expect(result).toEqual([
      ['wss://threads.test/dir/socket','echo',true,true,true],
      ['hello','wss://threads.test',true,true],[true,2,3],[true,5,6],[true,true,4001,'ok',3],
    ]);
    expect(seen).toEqual([['https://threads.test','echo','sid=worker']]);
  }finally{server.stop(true)}
},25000);

test('nested WebSockets work during parent Atomics.wait and are closed with the worker tree',async()=>{
  const closed=Promise.withResolvers();
  const server=Bun.serve({hostname:'127.0.0.1',port:0,
    fetch(req,server){if(!server.upgrade(req))return new Response('failed',{status:400})},
    websocket:{open(socket){socket.send(new Uint8Array([3,0,0,0,0,128,0,0,0]))},message(){},close(socket,code){closed.resolve(code)}},
  });
  const child=`onmessage=e=>{
    const v=new Int32Array(e.data);
    const socket=new WebSocket('ws://127.0.0.1:${server.port}/');
    socket.binaryType='arraybuffer';
    socket.onmessage=event=>{Atomics.store(v,0,new Uint8Array(event.data)[5]);Atomics.notify(v,0)};
    socket.onerror=()=>{Atomics.store(v,0,-1);Atomics.notify(v,0)};
  }`;
  const parent=`onmessage=e=>{
    const u=URL.createObjectURL(new Blob([${JSON.stringify(child)}],{type:'text/javascript'}));
    const w=new Worker(u),v=new Int32Array(e.data);
    URL.revokeObjectURL(u);
    w.postMessage(v.buffer);
    Atomics.wait(v,0,0,4500);
    postMessage(Atomics.load(v,0));
  }`;
  try{
    const result=await isolated(`
      const w=worker(${JSON.stringify(parent)});
      return new Promise(resolve=>{
        w.onmessage=e=>{w.terminate();resolve(e.data)};
        w.postMessage(new SharedArrayBuffer(4));
      });
    `,new NetworkService(),async()=>{
      // Wait for terminate() to release the socket before closing the document.
      expect(await Promise.race([closed.promise,Bun.sleep(2000)])).toBe(1001);
    });
    expect(result).toBe(128);
  }finally{server.stop(true)}
},25000);

test('opaque and blocked worker WebSockets preserve Origin and the document mixed-content policy',async()=>{
  const seen=[];
  const network=new NetworkService({webSocket:(url,options)=>{seen.push([url,options.headers.Origin]);throw Error('unreachable')}});
  const code=`const ws=new WebSocket('wss://threads.test/check'),events=[];
    ws.onerror=e=>events.push(e.type);ws.onclose=e=>postMessage([...events,e.code])`;
  const results=await isolated(`
    const opaque=new Worker('data:text/javascript,'+encodeURIComponent(${JSON.stringify(code)}));
    const blocked=worker(${JSON.stringify(code.replace('wss:','ws:'))});
    return Promise.all([opaque,blocked].map(w=>new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.onerror=e=>resolve(e.message);
    })));
  `,network);
  expect(results).toEqual([['error',1006],['error',1006]]);
  expect(seen).toEqual([['wss://threads.test/check','null']]);
},25000);

test('closing a connecting worker WebSocket does not open a replacement HTTP/2 stream',async()=>{
  let retries=0;
  const network=new NetworkService({webSocket:()=>{
    const socket=new EventTarget();
    socket.close=()=>socket.dispatchEvent(new CloseEvent('close',{code:1006}));
    return socket;
  }});
  network.webSocketOverH2=()=>{retries++;return null};
  const result=await isolated(`
    const w=worker("const ws=new WebSocket('wss://threads.test/');ws.onclose=e=>postMessage(e.code);ws.close()");
    return new Promise(resolve=>{w.onmessage=e=>{w.terminate();resolve(e.data)}});
  `,network);
  expect(result).toBe(1006);
  expect(retries).toBe(0);
},25000);

test('isolated workers share live Blob URLs, including new, revoked and worker-owned entries',async()=>{
  const code=`onmessage=async({data})=>{
    try{
      const r=await fetch(data);
      URL.revokeObjectURL(data);
      const owned=URL.createObjectURL(new Blob(['worker'],{type:'text/plain'}));
      postMessage([await r.text(),r.headers.get('content-type'),owned]);
    }catch(e){postMessage(e.name)}
  }`;
  const result=await isolated(`
    const first=worker(${JSON.stringify(code)});
    const second=worker("onmessage=async e=>{try{postMessage(await(await fetch(e.data)).text())}catch(err){postMessage(err.name)}}");
    const send=(w,url)=>new Promise(resolve=>{
      w.onmessage=e=>resolve(e.data);w.onerror=e=>resolve(e.message);w.postMessage(url);
    });
    const read=url=>fetch(url).then(r=>r.text(),e=>e.name);
    const url=URL.createObjectURL(new Blob(['parent'],{type:'text/x-test'}));
    const [text,mime,owned]=await send(first,url);
    const parts=[text,mime,await read(url),await read(owned),await send(second,owned)];
    first.terminate();
    parts.push(await read(owned),await send(second,owned));
    second.terminate();
    return parts;
  `);
  expect(result).toEqual(['parent','text/x-test','TypeError','worker','worker','TypeError','TypeError']);
},25000);

test('isolated Blob workers keep only the captured entry request after immediate revocation',async()=>{
  const result=await isolated(`
    const source="fetch(location.href).then(()=>postMessage('stale'),e=>postMessage(e.name))";
    return Promise.all(['classic','module'].map(type=>new Promise(resolve=>{
      const w=worker(source,type);
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.onerror=e=>resolve(e.message);
    })));
  `);
  expect(result).toEqual(['TypeError','TypeError']);
},25000);

test('isolated data workers cannot consume or revoke the document Blob URLs',async()=>{
  const source=`onmessage=async e=>{
    const own=URL.createObjectURL(new Blob(['private']));
    URL.revokeObjectURL(e.data);
    const read=url=>fetch(url).then(r=>r.text(),err=>err.name);
    postMessage([own,await read(own),await read(e.data)]);
  }`;
  const result=await isolated(`
    const w=new Worker('data:text/javascript,'+encodeURIComponent(${JSON.stringify(source)}));
    const parent=URL.createObjectURL(new Blob(['parent']));
    const [url,own,other]=await new Promise(resolve=>{
      w.onmessage=e=>resolve(e.data);w.onerror=e=>resolve([e.message]);w.postMessage(parent);
    });
    const read=url=>fetch(url).then(r=>r.text(),e=>e.name);
    const readings=[url.startsWith('blob:null/'),own,other,await read(url),await read(parent)];
    w.terminate();return readings;
  `,new NetworkService());
  expect(result).toEqual([true,'private','TypeError','TypeError','parent']);
},25000);

test('a nested Blob worker inherits its opaque creator identity and can open a sibling blob',async()=>{
  const child=`onmessage=async e=>{try{postMessage(await(await fetch(e.data)).text())}catch(err){postMessage(err.name)}}`;
  const source=`const u=URL.createObjectURL(new Blob([${JSON.stringify(child)}],{type:'text/javascript'}));
    const child=new Worker(u);
    child.onmessage=e=>postMessage(e.data);
    child.onerror=e=>postMessage(e.message);
    child.postMessage(URL.createObjectURL(new Blob(['private'])))`;
  expect(await isolated(`
    const w=new Worker('data:text/javascript,'+encodeURIComponent(${JSON.stringify(source)}));
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.onerror=e=>resolve(e.message);
    });
  `,new NetworkService())).toBe('private');
},25000);

test('an isolated worker forwards console messages to its owning document exactly once',async()=>{
  const code=`console.warn('worker output',42);postMessage('logged')`;
  const state=await isolated(`
    const w=worker(${JSON.stringify(code)});
    return new Promise(resolve=>{w.onmessage=e=>{w.terminate();resolve(e.data)}});
  `,undefined,async host=>{
    const entries=await host.call('consoleMessages');
    expect(entries.filter(e=>e.text==='worker output 42')).toEqual([{level:'warn',text:'worker output 42'}]);
  });
  expect(state).toBe('logged');
},25000);

test('isolated worker permission status follows the controller and opaque workers receive no grants',async()=>{
  const host=new RendererHost({timeout:18000,memoryScope:Symbol('isolated-permissions')});
  try{
    const name='persistent-storage';
    await host.call('loadDocument',{url:'https://threads.test/',source:'<!doctype html>',isolation:{isolated:true,embedder:'require-corp'}});
    host.setPermission({name,state:'granted'});
    const source=`(async()=>{
      const status=await navigator.permissions.query({name:'persistent-storage'});
      status.onchange=e=>postMessage([status.state,e.isTrusted]);
      postMessage([status.state,status instanceof PermissionStatus]);
    })()`;
    const initial=await host.call('evaluate',`(async()=>{
      const code=${JSON.stringify(source)};
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      const w=globalThis.w=new Worker(url);
      URL.revokeObjectURL(url);
      const other=new Worker('data:text/javascript,'+encodeURIComponent(code));
      const values=await Promise.all([w,other].map(o=>new Promise(r=>o.onmessage=e=>r(e.data))));
      other.terminate();
      globalThis.changed=new Promise(r=>w.onmessage=e=>r(e.data));
      return values;
    })()`);
    expect(initial).toEqual([['granted',true],['prompt',true]]);
    host.setPermission({name,state:'denied'});
    expect(await host.call('evaluate','changed')).toEqual(['denied',true]);
    await host.call('evaluate','w.terminate()');
  }finally{await host.close()}
},25000);

test('isolated workers draw paths, decode bitmaps and render WebGL with a private CanvasKit heap',async()=>{
  const source=`(async()=>{
    const path=new Path2D();path.rect(0,0,2,2);
    const canvas=new OffscreenCanvas(2,2),ctx=canvas.getContext('2d');
    ctx.fillStyle='red';ctx.fill(path);
    const bitmap=await createImageBitmap(canvas);
    const copy=new OffscreenCanvas(2,2),dest=copy.getContext('2d');
    dest.drawImage(bitmap,0,0);bitmap.close();
    const result=[[...dest.getImageData(1,1,1,1).data]];
    const image=await createImageBitmap(new ImageData(2,3));
    result.push([image.width,image.height]);image.close();
    const bytes=await copy.convertToBlob();
    const decoded=await createImageBitmap(bytes);
    result.push([bytes.type,decoded.width,decoded.height]);decoded.close();
    for(const name of ['webgl','webgl2']){
      const gl=new OffscreenCanvas(1,1).getContext(name),pixel=new Uint8Array(4);
      gl.clearColor(0,1,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      result.push([...pixel]);
    }
    postMessage(result);
  })().catch(e=>postMessage(String(e)))`;
  const result=await isolated(`
    const w=worker(${JSON.stringify(source)});
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.onerror=e=>resolve(e.message);
    });
  `);
  expect(result).toEqual([[255,0,0,255],[2,3],['image/png',2,2],[0,255,0,255],[0,255,0,255]]);
},25000);

test('isolated worker transfers canvas aliases through a MessagePort and back without exposing an extra port',async()=>{
  const source=`onmessage=e=>{
    const c=e.data.canvas;
    e.ports[0].postMessage({canvas:c,map:new Map([[c,c]]),ok:c instanceof OffscreenCanvas&&e.ports.length===1&&e.data.set.has(c)},[c]);
  }`;
  const result=await isolated(`
    const w=worker(${JSON.stringify(source)}),{port1,port2}=new MessageChannel();
    const el=document.createElement('canvas');
    const original=el.transferControlToOffscreen();
    const packet=new Promise(resolve=>{port1.onmessage=resolve;port1.onmessageerror=()=>resolve(null)});
    w.postMessage({canvas:original,set:new Set([original])},[port2,original]);
    const event=await packet;
    w.terminate();port1.close();
    if(!event)return null;
    const {canvas,map,ok}=event.data;
    const c=canvas.getContext('2d');c.fillStyle='blue';c.fillRect(0,0,1,1);
    const copy=document.createElement('canvas').getContext('2d');copy.drawImage(el,0,0);
    return [ok,original.width,event.ports.length,map.get(canvas)===canvas,canvas instanceof OffscreenCanvas,
      ...copy.getImageData(0,0,1,1).data];
  `);
  expect(result).toEqual([true,0,0,true,true,0,0,255,255]);
},25000);

test('isolated worker canvas updates preserve resize, transparency and the final frame on termination',async()=>{
  const source=`onmessage=e=>{
    const c=e.data,ctx=c.getContext('2d');
    c.width=4;c.height=2;
    ctx.fillStyle='blue';ctx.fillRect(0,0,4,2);
    ctx.clearRect(2,0,2,2);
    ctx.fillStyle='rgba(255,0,0,0.5)';ctx.fillRect(2,0,1,2);
    postMessage('drawn');
  }`;
  const result=await isolated(`
    const el=document.createElement('canvas'),off=el.transferControlToOffscreen();
    const w=worker(${JSON.stringify(source)});
    const done=new Promise(resolve=>{w.onmessage=e=>{w.terminate();resolve(e.data)}});
    w.postMessage(off,[off]);
    const value=await done;
    const c=document.createElement('canvas').getContext('2d');c.drawImage(el,0,0);
    return [value,el.width,el.height,...c.getImageData(1,1,3,1).data];
  `);
  expect(result).toEqual(['drawn',4,2,0,0,255,255,255,0,0,128,0,0,0,0]);
},25000);

test('nested script, fetch and storage requests do not depend on a blocked parent worker',async()=>{
  const seen=[];
  const child=`onmessage=async({data:[buffer,index]})=>{
    const view=new Int32Array(buffer);
    try{
      view[index]=1;
      const text=await(await fetch('https://threads.test/nested?'+index)).text();
      if(text!=='ok')throw Error('fetch');
      view[index]=2;
      await indexedDB.databases();
      view[index]=3;
      const root=await navigator.storage.getDirectory();
      const file=await root.getFileHandle('child-'+index,{create:true});
      const handle=await file.createSyncAccessHandle();
      const written=handle.write(new Uint8Array([42]));
      handle.close();
      await root.removeEntry('child-'+index);
      view[index]=written===1?4:-4;
    }catch{view[index]*=-1}
    Atomics.add(view,0,1);Atomics.notify(view,0);
  }`;
  const parent=`onmessage=e=>{
    const view=new Int32Array(e.data);
    const blob=URL.createObjectURL(new Blob([${JSON.stringify(child)}],{type:'text/javascript'}));
    new Worker('child.js').postMessage([view.buffer,1]);
    new Worker(blob).postMessage([view.buffer,2]);
    URL.revokeObjectURL(blob);
    const until=Date.now()+3200;
    let done;
    while((done=Atomics.load(view,0))<2&&Date.now()<until)Atomics.wait(view,0,done,until-Date.now());
    postMessage([...view]);
  }`;
  const network=new NetworkService({fetch:async(url,init)=>{
    const {pathname,search}=new URL(url);
    seen.push([pathname+search,new Headers(init.headers).get('referer')]);
    const body=pathname.endsWith('/parent.js')?parent:pathname.endsWith('/child.js')?child:'ok';
    return new Response(body,{headers:{'content-type':'text/javascript','cross-origin-embedder-policy':'require-corp',
      'referrer-policy':pathname.endsWith('/child.js')?'no-referrer':'unsafe-url'}});
  }});
  const result=await isolated(`
    const w=new Worker('/dir/parent.js');
    return new Promise(resolve=>{
      w.onerror=e=>resolve(e.message);
      w.onmessage=e=>{w.terminate();resolve(e.data)};
      w.postMessage(new SharedArrayBuffer(12));
    });
  `,network);
  expect(result).toEqual([2,4,4]);
  expect(seen).toContainEqual(['/dir/child.js','https://threads.test/dir/parent.js']);
  expect(seen).toContainEqual(['/nested?1',null]);
  expect(seen).toContainEqual(['/nested?2','https://threads.test/dir/parent.js']);
},25000);

test('terminating a blocked worker releases network requests made by its nested worker',async()=>{
  const started=Promise.withResolvers(),aborted=Promise.withResolvers();
  const network=new NetworkService({fetch:async(url,init)=>{
    if(!url.endsWith('/pending'))throw Error('unexpected request');
    return new Promise((resolve,reject)=>{
      init.signal.addEventListener('abort',()=>{aborted.resolve(true);reject(init.signal.reason)},{once:true});
      started.resolve(true);
    });
  }});
  const host=new RendererHost({network,timeout:18000});
  const source=`
    const u=URL.createObjectURL(new Blob(["fetch('https://threads.test/pending')"]));
    new Worker(u);URL.revokeObjectURL(u);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,12000);
  `;
  try{
    await host.call('loadDocument',{url:'https://threads.test/',source:'<!doctype html>',isolation:{isolated:true,embedder:'require-corp'}});
    await host.call('evaluate',`(()=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}]));
      globalThis.w=new Worker(url);URL.revokeObjectURL(url);
    })()`);
    expect(await Promise.race([started.promise,Bun.sleep(6000)])).toBeTrue();
    await host.call('evaluate','w.terminate()');
    expect(await Promise.race([aborted.promise,Bun.sleep(2000)])).toBeTrue();
  }finally{await host.close()}
},25000);

test('isolated OffscreenCanvas uses the document text shaper and bundled fallback fonts',async()=>{
  function draw(){
    const context=new OffscreenCanvas(144,45).getContext('2d');
    context.font='18px sans-serif';
    const metrics=context.measureText('W 字');
    context.fillText('W 字',1,18);
    context.font='bold 16px monospace';
    context.strokeText('Worker',1,40);
    const bytes=context.getImageData(0,0,144,45).data;
    let count=0,hash=0;
    for(const byte of bytes){
      if(byte)count++;
      hash=(Math.imul(hash,31)+byte)>>>0;
    }
    return [metrics.width,metrics.actualBoundingBoxRight,context.font,count,hash];
  }
  const source=`postMessage((${draw})())`;
  const [page,thread]=await isolated(`
    const w=worker(${JSON.stringify(source)});
    const page=(${draw})();
    return new Promise(resolve=>{
      w.onmessage=e=>{w.terminate();resolve([page,e.data])};
      w.onerror=e=>resolve([page,e.message]);
    });
  `);
  expect(thread).toEqual(page);
  expect(thread[0]).toBeGreaterThan(18);
  expect(thread[3]).toBeGreaterThan(0);
},25000);

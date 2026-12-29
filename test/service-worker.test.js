import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

const base='https://worker.test/';
async function fixture(routes,run) {
  const hosts=[],requests=[],sharedWorkerPartition={};
  const network=new NetworkService({fetch:async(url,init)=>{
    const path=new URL(url).pathname;
    requests.push([path,new Headers(init.headers).get('service-worker')]);
    const script=routes[path];
    if(script instanceof Response)return script.clone();
    return new Response(script??'',{status:script===undefined?404:200,headers:{'content-type':'text/javascript'}});
  }});
  const open=async(url=base+'page',partition=sharedWorkerPartition)=>{
    const host=new RendererHost({network,sharedWorkerPartition:partition,timeout:12000});
    hosts.push(host);
    await host.call('loadDocument',{url,source:'<!doctype html><body>'});
    return host;
  };
  try{await run(open,requests)}finally{for(const host of hosts)host.close()}
}

test('service worker cookie subscriptions use registration identity and send only visible, deduplicated changes',async()=>{
  await fixture({'/worker.js':`
    self.oncookiechange=event=>event.waitUntil((async()=>{
      const recipients=await self.clients.matchAll({includeUncontrolled:true});
      for(const client of recipients)client.postMessage(['change',event.isTrusted,event instanceof ExtendableCookieChangeEvent,
        Object.isFrozen(event.changed),event.changed,event.deleted]);
    })());
    self.onmessage=event=>event.waitUntil((async()=>{
      const subscriptions=await self.registration.cookies.getSubscriptions();
      let denied;
      try{await self.cookieStore.getAll({url:'https://other.test/'})}catch(e){denied=e.name}
      await cookieStore.set('fromworker','ok');
      event.source.postMessage(['result',subscriptions,denied,await cookieStore.get('token')]);
    })());
  `},async open=>{
    const host=await open();
    const evaluate=code=>host.call('evaluate',code);
    expect(await evaluate(`(async()=>{
      const sw=navigator.serviceWorker;
      await sw.register('/worker.js');
      const r=await sw.ready,c=r.cookies;
      await c.subscribe([{name:'token'},{name:'token'},{name:'token',url:'/page'}]);
      let error;
      try{await c.subscribe([{name:'rejected'},{url:'https://other.test/'}])}catch(e){error=e.name}
      const event=new Promise(resolve=>sw.onmessage=e=>resolve(e.data));
      await cookieStore.set('token','secret');
      const result=await event;
      const reply=new Promise(resolve=>sw.onmessage=e=>resolve(e.data));
      r.active.postMessage('go');
      return [c===r.cookies,c instanceof CookieStoreManager,error,result,await reply,await cookieStore.get('fromworker')];
    })()`)).toEqual([true,true,'TypeError',['change',true,true,true,[{name:'token',value:'secret'}],[]],
      ['result',[{name:'token',url:base},{name:'token',url:base+'page'}],'TypeError',{name:'token',value:'secret'}],
      {name:'fromworker',value:'ok'}]);
    expect(await evaluate(`(async()=>{
      const sw=navigator.serviceWorker;
      const old=await sw.getRegistration();
      await old.unregister();
      const next=await sw.register('/worker.js');
      if(!next.active)await new Promise(resolve=>next.installing.addEventListener('statechange',()=>{
        if(next.active)resolve();
      }));
      const list=await next.cookies.getSubscriptions();
      await next.cookies.subscribe([{name:'token'}]);
      await old.cookies.unsubscribe([{name:'token'}]);
      return [list,await next.cookies.getSubscriptions(),await old.cookies.getSubscriptions()];
    })()`)).toEqual([[],[{name:'token',url:base}],[]]);
  });
},45000);

test('an installing service worker communicates with a real WindowClient and shares origin IndexedDB',async()=>{
  await fixture({'/db.js':`
    const open=indexedDB.open('shared-db');
    open.onupgradeneeded=()=>open.result.createObjectStore('s').put('from-worker',1);
    const done=new Promise(resolve=>open.onsuccess=()=>{open.result.close();resolve()});
    oninstall=e=>e.waitUntil(done);
    onactivate=e=>e.waitUntil(clients.claim());
    onmessage=e=>e.waitUntil(done.then(()=>e.source.postMessage([e.data,
      self instanceof ServiceWorkerGlobalScope,e instanceof ExtendableMessageEvent,
      e.source instanceof WindowClient,e.origin,typeof document,typeof postMessage,
      typeof Bun,typeof process,registration.scope,serviceWorker.scriptURL])));
  `},async(open,requests)=>{
    const host=await open();
    let result=await host.call('evaluate',`globalThis.exchange=(async()=>{
      const sw=navigator.serviceWorker;
      const reg=await sw.register('/db.js'),w=reg.installing;
      const response=new Promise(resolve=>sw.onmessage=e=>resolve([e.source===w,e.origin,...e.data]));
      const claim=new Promise(resolve=>sw.oncontrollerchange=()=>resolve(sw.controller===w));
      const ready=sw.ready;
      w.postMessage(42);
      const message=await response;
      const r=indexedDB.open('shared-db');
      const value=await new Promise(resolve=>r.onsuccess=()=>{
        const q=r.result.transaction('s').objectStore('s').get(1);
        q.onsuccess=()=>{r.result.close();resolve(q.result)};
      });
      return [w instanceof ServiceWorker,reg instanceof ServiceWorkerRegistration,sw instanceof ServiceWorkerContainer,
        await ready===reg,await claim,reg.active===w,value,...message];
    })()`);
    // Worker startup and two IDB opens can span more than one evaluation.
    for(let i=0;i<3&&result===undefined;i++)result=await host.call('evaluate','exchange');
    expect(result).toEqual([true,true,true,true,true,true,'from-worker',true,'https://worker.test',
      42,true,true,true,'https://worker.test','undefined','undefined','undefined','undefined',base,base+'db.js']);
    expect(requests).toEqual([['/db.js','script']]);
  });
},30000);

test('registration checks transport security, origin, MIME, redirects, allowed scope and script errors',async()=>{
  await fixture({
    '/wrong.js':new Response(''),
    '/redirect.js':new Response(null,{status:302,headers:{location:'/good.js'}}),
    '/bad.js':'throw Error("no")','/good.js':'',
    '/sub/worker.js':'',
    '/sub/allowed.js':new Response('',{headers:{'content-type':'application/javascript','service-worker-allowed':'/'}}),
  },async(open,requests)=>{
    const page=await open(),insecure=await open('http://worker.test/');
    expect(await insecure.call('evaluate',"[typeof navigator.serviceWorker,typeof ServiceWorker]")).toEqual(['undefined','undefined']);
    let result=await page.call('evaluate',`globalThis.registrations=(async()=>{
      const sw=navigator.serviceWorker,results=[];
      for(const url of ['https://other.test/a.js','/non%2fpath.js','/wrong.js','/redirect.js','/sub/worker.js','/missing.js','/bad.js','/sub/allowed.js']){
        try{results.push((await sw.register(url,{scope:'/'})).scope)}catch(e){results.push(e.name)}
      }
      return results;
    })()`);
    // Multiple isolated worker starts can outlast one evaluation. Continue
    // waiting on the original registrations without issuing new requests.
    for(let i=0;i<4&&result===undefined;i++)result=await page.call('evaluate','registrations');
    expect(result).toEqual(['SecurityError','TypeError','TypeError','TypeError','SecurityError','TypeError','TypeError',base]);
    expect(requests.map(r=>r[0])).toEqual(['/wrong.js','/redirect.js','/sub/worker.js','/missing.js','/bad.js','/sub/allowed.js']);
  });
},40000);

test('service worker scopes survive document replacement, separate partitions, and transfer MessagePorts',async()=>{
  await fixture({'/port.js':`
    onmessage=async e=>{
      const list=await clients.matchAll({includeUncontrolled:true});
      e.ports[0].postMessage([e.data.port===e.ports[0],list.some(c=>c.id===e.source.id),e.source.url,e.source.type]);
    };
  `},async(open,requests)=>{
    const host=await open();
    expect(await host.call('evaluate',`(async()=>{
      const sw=navigator.serviceWorker;
      const r=await sw.register('/port.js');
      const active=await sw.ready;
      return [active===r,sw.controller===null,r===await sw.getRegistration()];
    })()`)).toEqual([true,true,true]);
    await host.call('loadDocument',{url:base+'next',source:'<body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const {port1,port2}=new MessageChannel();
      port1.onmessage=e=>resolve(e.data);
      navigator.serviceWorker.controller.postMessage({port:port2},[port2]);
    })`)).toEqual([true,true,base+'next','window']);
    for(const page of [await open('https://other.test/'),await open(base,{})])
      expect(await page.call('evaluate','navigator.serviceWorker.getRegistrations().then(x=>x.length)')).toBe(0);
    expect(await host.call('evaluate',`(async()=>{
      const sw=navigator.serviceWorker;
      const [reg]=await sw.getRegistrations();
      return [reg.active===sw.controller,await reg.unregister(),await reg.unregister(),
        (await sw.getRegistrations()).length,!!sw.controller];
    })()`)).toEqual([true,true,false,0,true]);
    expect(requests.length).toBe(1);
  });
},45000);

test('a rejected install lifetime retires the worker and does not leave a registration',async()=>{
  await fixture({'/error.js':"oninstall=e=>e.waitUntil(Promise.reject(Error('install failed')))"},async open=>{
    const host=await open();
    expect(await host.call('evaluate',`(async()=>{
      const sw=navigator.serviceWorker,reg=await sw.register('/error.js'),worker=reg.installing;
      await new Promise(resolve=>worker.onstatechange=resolve);
      return [worker.state,await sw.getRegistration()===undefined];
    })()`)).toEqual(['redundant',true]);
  });
},25000);

test('storage estimates include registered service worker sources only for the owning origin and partition',async()=>{
 const script='// test registration '+ '測試'.repeat(300);
 await fixture({'/usage.js':script},async open=>{
   const owner=await open(),peer=await open(),foreign=await open('https://other.test/page'),isolated=await open(base+'isolated',{});
   const estimate=host=>host.call('evaluate','navigator.storage.estimate().then(e=>e.usageDetails.serviceWorkerRegistrations??0)');
   const before=await estimate(owner);
   expect(before).toBe(0);
   await owner.call('evaluate',`navigator.serviceWorker.register('/usage.js').then(r=>{globalThis.reg=r;return true})`);
   const bytes=Buffer.byteLength(base)+Buffer.byteLength(base+'usage.js')+Buffer.byteLength(script);
   expect(await estimate(owner)).toBe(bytes);
   expect(await estimate(peer)).toBe(bytes);
   expect(await estimate(foreign)).toBe(0);
   expect(await estimate(isolated)).toBe(0);
   expect(await owner.call('evaluate','reg.unregister()')).toBeTrue();
   expect(await estimate(peer)).toBe(0);
 });
},45000);

test('Trusted Types protect registration URLs and the service worker has its own response policy',async()=>{
  const entry=new Response(`
    let result;
    try{importScripts('/denied.js');result='allowed'}catch(e){result=e.name}
    self.onmessage=e=>e.ports[0].postMessage(result);
  `,{headers:{'Content-Type':'text/javascript','Content-Security-Policy':"require-trusted-types-for 'script'"}});
  await fixture({'/worker.js':entry},async(open,requests)=>{
    const host=await open();
    await host.call('loadDocument',{url:base+'page',source:'<!doctype html><body>',
      contentPolicies:["require-trusted-types-for 'script'; worker-src 'self'"]});
    const result=await host.call('evaluate',`(async()=>{
      const service=navigator.serviceWorker;
      const blocked=await service.register('/denied.js').then(()=>false,e=>e instanceof TypeError);
      const p=trustedTypes.createPolicy('register',{createScriptURL:s=>s});
      await service.register(p.createScriptURL('/worker.js'));
      const registration=await service.ready;
      const {port1,port2}=new MessageChannel();
      const message=new Promise(resolve=>port1.onmessage=e=>resolve(e.data));
      registration.active.postMessage(0,[port2]);
      return [blocked,await message];
    })()`);
    expect(result).toEqual([true,'TypeError']);
    expect(requests.map(([path])=>path)).toEqual(['/worker.js']);
  });
});

test('active fetch events handle a scoped frame and its requests without intercepting the registering client',async()=>{
  await fixture({
    '/route.js':`
      self.onfetch=event=>{
        const {request}=event;
        if(new URL(request.url).pathname==='/app/'){
          event.respondWith(new Response('<!doctype html><script>globalThis.controlled=!!navigator.serviceWorker.controller</script><body>intercepted', {headers:{'Content-Type':'text/html'}}));
          return;
        }
        if(request.url.endsWith('/fallback'))return;
        if(request.url.endsWith('/error')){event.respondWith(null);return;}
        if(request.url.endsWith('/forward')){event.respondWith(fetch(request));return;}
        event.respondWith((async()=>new Response(JSON.stringify([
          event instanceof FetchEvent, event instanceof ExtendableEvent,request instanceof Request,
          request.method,request.mode,request.destination,request.headers.get('x-test'),
          await request.text(),!!event.clientId,!!(await clients.get(event.clientId))
        ]),{status:201,headers:{'Content-Type':'application/json','set-cookie':'ignored=1'}}))());
      };
    `,
    '/app/':new Response('<body>original',{headers:{'content-type':'text/html'}}),
    '/fallback':'network','/forward':'forwarded','/request':'outside'
  },async(open,requests)=>{
    const host=await open();
    let answer=await host.call('evaluate',`globalThis.checks=(async()=>{
      const sw=navigator.serviceWorker;
      const reg=await sw.register('/route.js',{scope:'/app/'});
      const worker=reg.installing||reg.active||reg.waiting;
      if(worker.state!=='activated')await new Promise(resolve=>{
        worker.onstatechange=()=>{if(worker.state==='activated')resolve()};
      });
      const outside=await (await fetch('/request')).text();
      const f=document.createElement('iframe');
      await new Promise(resolve=>{f.onload=resolve;f.src='/app/';document.body.append(f);});
      const w=f.contentWindow;
      const r=await w.fetch('/request',{method:'POST',headers:{'X-Test':'seen'},body:'payload'});
      const failure=await w.fetch('/error').then(()=>false,e=>e.name);
      return [outside,w.document.body.textContent,w.controlled,w.navigator.serviceWorker.controller?.state,
        r.status,await r.json(),r.headers.has('set-cookie'),document.cookie,
        await (await w.fetch('/fallback')).text(),await (await w.fetch('/forward')).text(),failure];
    })()`);
    for(let i=0;i<3&&answer===undefined;i++)answer=await host.call('evaluate','checks');
    expect(answer).toEqual(['outside','intercepted',true,'activated',201,
      [true,true,true,'POST','cors','','seen','payload',true,true],false,'','network','forwarded','TypeError']);
    expect(requests.map(([path])=>path)).toEqual(['/route.js','/request','/fallback','/forward']);
  });
},40000);

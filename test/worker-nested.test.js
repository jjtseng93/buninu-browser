import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function page(scripts,run) {
  const log=[];
  const network=new NetworkService({fetch:async (url,init)=>{
    const path=new URL(url).pathname;
    log.push([path,new Headers(init.headers).get('referer')]);
    const code=scripts[path];
    return new Response(code??'throw Error("unexpected request")',{headers:{
      'content-type':'text/javascript','referrer-policy':path==='/scripts/parent.js'?'no-referrer':'same-origin',
    }});
  }});
  const host=new RendererHost({network,timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://example.test/page',source:'<body>'});
    await run(script=>host.call('evaluate',script),log);
  }finally{await host.close()}
}
for (const type of ['classic','module']) test('a nested '+type+' worker receives ports and answers in its owner realm',async()=>{
  await page({
    '/scripts/parent.js':`
      const child=new Worker('child.js',{type:'${type}',name:'nested'});
      child.onerror=e=>{postMessage(e.message);e.preventDefault()};
      let blocked=false;
      try{new Worker('https://other.test/child.js')}catch(e){blocked=e.name==='SecurityError'}
      child.onmessage=e=>postMessage([name,child instanceof Worker,child instanceof EventTarget,
        e instanceof MessageEvent,e.target===child,blocked,e.data]);
      const channel=new MessageChannel();
      child.postMessage({port:channel.port2},[channel.port2]);
      channel.port1.postMessage('ping');`,
    '/scripts/child.js':`onmessage=e=>{e.data.port.onmessage=inner=>postMessage([self.name,inner.data,
       location.pathname,e.ports[0]===e.data.port,typeof document,typeof Bun]);};`,
  },async(evaluate,log)=>{
    const answer=await evaluate(`new Promise(resolve=>{
      const w=new Worker('/scripts/parent.js',{name:'parent',type:'${type}'});
      w.onerror=e=>resolve(e.message);w.onmessage=e=>{resolve(e.data);w.terminate()};
    })`);
    expect(answer).toEqual(['parent',true,true,true,true,true,['nested','ping','/scripts/child.js',true,'undefined','undefined']]);
    expect(log).toEqual([['/scripts/parent.js','https://example.test/page'],['/scripts/child.js',null]]);
  });
},20000);

test('terminating the parent releases its children and cancels their queued tasks',async()=>{
  await page({
    '/scripts/parent.js':`const c=new Worker('child.js');c.onmessage=()=>postMessage('started');`,
    '/scripts/child.js':`postMessage('running');setTimeout(()=>fetch('/late'),350);`,
  },async(evaluate,log)=>{
    expect(await evaluate(`new Promise(resolve=>{
      const w=new Worker('/scripts/parent.js');w.onerror=e=>resolve(e.message);w.onmessage=e=>{w.terminate();resolve(e.data)};
    })`)).toBe('started');
    await Bun.sleep(430);
    expect(log.map(r=>r[0])).toEqual(['/scripts/parent.js','/scripts/child.js']);
  });
},20000);

test('the page and nested workers report one concurrently runnable script thread',async()=>{
  await page({
    '/scripts/parent.js':`
      const child=new Worker('child.js');
      child.onmessage=e=>postMessage([navigator.hardwareConcurrency,e.data]);
    `,
    '/scripts/child.js':'postMessage(navigator.hardwareConcurrency)',
  },async evaluate=>{
    expect(await evaluate(`new Promise(resolve=>{
      const w=new Worker('/scripts/parent.js');
      w.onmessage=e=>{w.terminate();resolve([navigator.hardwareConcurrency,...e.data])};
    })`)).toEqual([1,1,1]);
  });
},20000);

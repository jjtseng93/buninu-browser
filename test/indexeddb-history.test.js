import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {closeMemoryScope} from '../lib/indexeddb/browser-storage.js';

async function scenario(first,second){
  const scope=Symbol('test'),reports=[],loads=[];
  const host=new RendererHost({indexedDBDirectory:null,memoryScope:scope,fetch:async url=>{
    const {pathname,searchParams}=new URL(url);
    if(pathname==='/report'){
      reports.push(JSON.parse(searchParams.get('v')));
      return new Response('');
    }
    loads.push(pathname);
    const source=pathname==='/first'?first:second;
    return new Response(`<!doctype html><body><script>
      const report=value=>fetch('/report?v='+encodeURIComponent(JSON.stringify(value)));
      const open=version=>new Promise((resolve,reject)=>{
        const r=indexedDB.open('session',version);
        r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('store'))r.result.createObjectStore('store')};
        r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
      });
      ${source}
    </script>`,{headers:{'content-type':'text/html'}});
  }});
  try{
    await host.call('loadDocument',{url:'https://history.test/main',source:'<!doctype html>'});
    expect(await host.call('evaluate',`window.open('/first','_blank','noopener')===null`)).toBeTrue();
    const end=Date.now()+15000;
    while(!reports.length&&Date.now()<end)await Bun.sleep(20);
    expect(reports.length).toBe(1);
    return {result:reports[0],loads};
  }finally{host.close();await Promise.resolve();closeMemoryScope(scope)}
}

test('returning to a page preserves its realm, pauses timers, and retains writes queued at pagehide',async()=>{
  const out=await scenario(`
    const lifecycle=[];
    for(const type of ['freeze','resume','visibilitychange'])
      document.addEventListener(type,e=>lifecycle.push([e.type,document.visibilityState]));
    addEventListener('pageshow',async e=>{
      lifecycle.push(['show',e.persisted]);
      if(e.persisted){
        const db=await open(1),r=db.transaction('store').objectStore('store').get(5);
        r.onsuccess=()=>report([r.result,lifecycle,history.length,window.opener===null]);
        return;
      }
      const db=await open(1);
      addEventListener('pagehide',e=>{
        lifecycle.push(['hide',e.persisted]);
        const tx=db.transaction('store','readwrite');
        tx.objectStore('store').put('saved',5);
        db.close();
        setTimeout(()=>lifecycle.push('unexpected timer'),300);
      });
      location.href='/second';
    });
  `,`addEventListener('pageshow',()=>setTimeout(()=>history.back(),400))`);
  expect(out.loads).toEqual(['/first','/second']);
  expect(out.result).toEqual(['saved',[
    ['show',false],['hide',true],['visibilitychange','hidden'],['freeze','hidden'],
    ['resume','hidden'],['visibilitychange','visible'],['show',true],
  ],2,true]);
},25000);

test('an upgrade evicts a cached page with an open connection and does not call the suspended listener',async()=>{
  const out=await scenario(`
    addEventListener('pageshow',async e=>{
      const db=await open(1);
      window.held=db;
      db.onversionchange=()=>report('suspended code ran');
      location.href='/second';
    });
  `,`
    addEventListener('pageshow',async()=>{
      const db=await open(2);report([db.version,history.length]);db.close();
    });
  `);
  expect(out.result).toEqual([2,2]);
},25000);

test('a cached writable stream is discarded on exclusive contention and cannot overwrite the new writer',async()=>{
  const out=await scenario(`
    addEventListener('pageshow',async e=>{
      const dir=await navigator.storage.getDirectory();
      const file=await dir.getFileHandle('shared',{create:true});
      if(history.length>1){
        report([e.persisted,await (await file.getFile()).text()]);
        return;
      }
      window.writer=await file.createWritable();
      await writer.write('uncommitted');
      location.href='/second';
    });
  `,`addEventListener('pageshow',async()=>{
    const root=await navigator.storage.getDirectory();
    const file=await root.getFileHandle('shared');
    const writer=await file.createWritable({mode:'exclusive'});
    await writer.write('second');
    await writer.close();
    history.back();
  })`);
  expect(out).toEqual({result:[false,'second'],loads:['/first','/second','/first']});
},25000);

for(const conflict of [false,true])test(`worker file state across history traversal (conflict=${conflict})`,async()=>{
  const worker=`
    let handle,ticked=false;
    onmessage=async event=>{
      if(!handle){
        const dir=await navigator.storage.getDirectory();
        const file=await dir.getFileHandle('shared',{create:true});
        handle=await file.createSyncAccessHandle();
        handle.write(new Uint8Array([42]));
        setTimeout(()=>{ticked=true},500);
        postMessage('ready');
      }else{
        const bytes=new Uint8Array(1);
        handle.read(bytes,{at:0});
        handle.close();
        postMessage([bytes[0],ticked]);
      }
    };
  `;
  const out=await scenario(`
    let w;
    addEventListener('pageshow',async e=>{
      if(history.length>1&&!e.persisted){
        const file=await (await navigator.storage.getDirectory()).getFileHandle('shared');
        report(['reloaded',...(new Uint8Array(await (await file.getFile()).arrayBuffer()))]);
        return;
      }
      if(!w){
        w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})));
        w.onmessage=e=>e.data==='ready'?location.href='/second':report(e.data);
      }
      w.postMessage(0);
    });
  `,`addEventListener('pageshow',async()=>{
    const root=await navigator.storage.getDirectory();
    const file=await root.getFileHandle('${conflict?'shared':'other'}',{create:true});
    const writer=await file.createWritable({mode:'exclusive'});
    await writer.abort();
    setTimeout(()=>history.back(),600);
  })`);
  expect(out).toEqual(conflict?
    {result:['reloaded',42],loads:['/first','/second','/first']}:
    {result:[42,false],loads:['/first','/second']});
},25000);

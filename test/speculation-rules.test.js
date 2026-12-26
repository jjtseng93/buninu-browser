import {expect,test} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';
import {SpeculativeNavigation} from '../lib/network/speculative-navigation.js';
import {listSpeculations} from '../lib/renderer/speculation-rules.js';

const origin='https://speculation.test',source=origin+'/source';
const rule=(url='/next',action='prerender')=>({url:origin+url,action});
const text=(urls=['/next'],action='prerender')=>JSON.stringify({[action]:[{source:'list',urls}]});
const html=body=>new Response('<!doctype html><body>'+body,{headers:{'content-type':'text/html'}});

test('only valid same-origin list rules produce actionable navigation candidates',()=>{
  const base=origin+'/dir/';
  expect(listSpeculations(text(['relative','/absolute','https://else.test/','file:///tmp/','//user@speculation.test/']),base,source))
    .toEqual([{...rule('/dir/relative'),referrerPolicy:''},{...rule('/absolute'),referrerPolicy:''}]);
  for(const options of [{unknown:1},{source:'document'},{where:{}},{target_hint:'_parent'},{eagerness:'conservative'},
      {expects_no_vary_search:0},{expects_no_vary_search:null},{expects_no_vary_search:'x'.repeat(16385)},
      {requires:['unknown']},{referrer_policy:'invalid'}]){
    expect(listSpeculations(JSON.stringify({prerender:[{urls:['/url'],...options}]}),base,source)).toEqual([]);
  }
  expect(listSpeculations('{bad',base,source)).toEqual([]);
});

test('the controller limits candidates and checks the destination before each speculative redirect',async()=>{
  const seen=[],network=new NetworkService({fetch:async(url,{headers})=>{
    seen.push([String(url),new Headers(headers).get('sec-purpose')]);
    return new Response(null,{status:302,headers:{location:'https://else.test/secret'}});
  }});
  const manager=new SpeculativeNavigation(network,()=>{throw Error('unexpected renderer')});
  try{
    manager.update(source,[{action:'prerender',url:'https://else.test/'},rule('/source#test'),rule('/next'),rule('/extra')]);
    expect(await manager.take(origin+'/next')).toBeNull();
    expect(seen).toEqual([[origin+'/next','prefetch;prerender']]);
    expect(await manager.take(origin+'/extra')).toBeNull();
    manager.update('http://unsafe.test/',[{action:'prerender',url:'http://unsafe.test/test'}]);
    expect(await manager.take('http://unsafe.test/test')).toBeNull();
  }finally{manager.clear()}
});

test('a prerender writes IndexedDB while hidden and activates the same realm without another fetch',async()=>{
  const seen=[],ready=Promise.withResolvers();
  const network=new NetworkService({fetch:async(url,{headers})=>{
    const path=new URL(url).pathname;
    seen.push([path,new Headers(headers).get('sec-purpose')]);
    if(path==='/source')return html(`<script type="speculationrules">${text()}</script><p>source</p>`);
    if(path==='/ready'){ready.resolve();return html('ok')}
    return new Response(`<!doctype html><body><script>
      const entry=performance.getEntriesByType('navigation')[0];
      globalThis.log=[[document.prerendering,document.visibilityState,document.hidden,entry.activationStart]];
      document.addEventListener('prerenderingchange',e=>{
        log.push([e.type,e.isTrusted,document.prerendering,document.visibilityState,entry.activationStart>0]);
      });
      document.addEventListener('visibilitychange',()=>log.push(['visible',document.hidden]));
      const request=indexedDB.open('background');
      request.onsuccess=()=>{request.result.close();fetch('/ready')};
    </script>`,{headers:{'content-type':''}});
  }});
  const browser=await createBrowser({network,spareRenderer:false,incognito:true,rendererTimeout:12000});
  const {context}=browser;
  try{
    await context.navigate(source);
    await Promise.race([ready.promise,Bun.sleep(7000).then(()=>{throw Error('prerender did not start')})]);
    expect(context.url).toBe(source);
    expect(await context.evaluate(`indexedDB.databases().then(x=>x.map(d=>d.name))`)).toEqual(['background']);
    await context.navigate(origin+'/next');
    expect(await context.evaluate('log')).toEqual([[true,'hidden',true,0],['prerenderingchange',true,false,'visible',true],['visible',false]]);
    expect(seen.filter(([path])=>path==='/next')).toEqual([['/next','prefetch;prerender']]);
    expect(context.url).toBe(origin+'/next');
    await context.reload();
    expect(seen.filter(([path])=>path==='/next').at(-1)).toEqual(['/next',null]);
  }finally{await browser.close()}
},25000);

test('dynamic prefetch reuses a response once, executes only on commit and discards removed rules',async()=>{
 const seen=[],network=new NetworkService({fetch:async(url,{headers})=>{
    const path=new URL(url).pathname;
    seen.push([path,new Headers(headers).get('sec-purpose')]);
    if(path==='/source')return html('<p>source</p>');
    return html('<script>globalThis.ran=true</script>');
 }});
 const browser=await createBrowser({network,spareRenderer:false,incognito:true});
 const {context}=browser;
 try{
   for(const remove of [false,true]){
     await context.navigate(source);
     await context.evaluate(`(()=>{
       const s=document.createElement('script');s.type='speculationrules';s.text=${JSON.stringify(text(['/next'],'prefetch'))};
       document.head.appendChild(s);globalThis.rules=s;return true;
     })()`);
     expect(await context.evaluate('typeof ran')).toBe('undefined');
     if(remove)await context.evaluate('rules.remove()');
     await context.navigate(origin+'/next');
     expect(await context.evaluate('globalThis.ran')).toBe(true);
   }
   expect(seen.filter(([path])=>path==='/next')).toEqual([['/next','prefetch'],['/next','prefetch'],['/next',null]]);
 }finally{await browser.close()}
},25000);

test('activation reaches child contexts and releases only the current deferred cross-origin navigation',async()=>{
 const seen=[],ready=Promise.withResolvers(),loaded=Promise.withResolvers();
 const network=new NetworkService({fetch:async(url)=>{
   const path=new URL(url).pathname;
   seen.push(path);
   if(path==='/source')return html(`<script type="speculationrules">${text()}</script>`);
   if(path==='/next')return html(`<iframe id="same"></iframe>
     <iframe id="cross" src="https://else.test/stale"></iframe><script>
       const child=document.getElementById('same').contentDocument;
       globalThis.before=[child.prerendering,child.hidden];
       document.getElementById('cross').src='https://else.test/final';
       fetch('/ready');
     </script>`);
   if(path==='/ready')ready.resolve();
   if(path==='/final')loaded.resolve();
   return html('<p>ok</p>');
 }});
 const browser=await createBrowser({network,spareRenderer:false,incognito:true,rendererTimeout:12000});
 try{
   await browser.context.navigate(source);
   await Promise.race([ready.promise,Bun.sleep(6000).then(()=>{throw Error('no background page')})]);
   expect(seen).not.toContain('/stale');
   expect(seen).not.toContain('/final');
   await browser.context.navigate(origin+'/next');
   await Promise.race([loaded.promise,Bun.sleep(6000).then(()=>{throw Error('iframe never activated')})]);
   expect(seen).not.toContain('/stale');
   expect(await browser.context.evaluate(`(()=>{
     const doc=document.getElementById('same').contentDocument;
     return [before,doc.prerendering,doc.hidden,doc.defaultView.performance.getEntriesByType('navigation')[0].activationStart>0]
   })()`)).toEqual([[true,true],false,false,true]);
 }finally{await browser.close()}
},22000);

test('prefetch is single-use within the requesting document and expires on cookie changes',async()=>{
 const network=new NetworkService({fetch:async()=>new Response('next',{headers:{'cache-control':'no-store'}})});
 const manager=new SpeculativeNavigation(network,()=>{throw Error('unexpected renderer')});
 const url=origin+'/next';
 try{
   for(const change of [false,true]){
     manager.update(source,[rule('/next','prefetch')]);
     await Bun.sleep(15);
     if(change)network.cookies.store(origin,['session=new; Path=/']);
     const result=await manager.take(url);
     expect(!!result).toBe(!change);
     expect(await manager.take(url)).toBeNull();
   }
 }finally{manager.clear()}
});

test('a blank-target prerender cannot be consumed by a current-tab navigation',async()=>{
 const network=new NetworkService({fetch:async()=>html('page')});
 const manager=new SpeculativeNavigation(network,async(_response,_signal,blank)=>({blank}));
 const rules=listSpeculations(JSON.stringify({prerender:[{urls:['/next'],target_hint:'_blank'}]}),source,source);
 try{
   manager.update(source,rules);
   expect(await manager.take(origin+'/next')).toBeNull();
   expect((await manager.take(origin+'/next',true)).page.blank).toBeTrue();
 }finally{manager.clear()}
});

test('document rules recheck rendered matching links and never broaden invalid predicates',async()=>{
  const seen=[];
  const network=new NetworkService({fetch:async(url,{headers})=>{
    if(new Headers(headers).has('sec-purpose'))seen.push([String(url),new Headers(headers).get('referer')]);
    return html('<div id="mount"></div>');
  }});
  const browser=await createBrowser({network,spareRenderer:false,incognito:true});
  const {context}=browser;
  try{
    await context.navigate(source);
    const match={and:[{href_matches:[{pathname:'/go/*'}]},{not:{selector_matches:'.skip'}}]};
    const rules=JSON.stringify({prefetch:[
      {source:'document',where:{not:{bad:true}},eagerness:'immediate'},
      {source:'document',eagerness:'conservative'},
      {source:'document'},
      {where:match,eagerness:'immediate'},
    ]});
    await context.evaluate(`(()=>{
      const s=document.createElement('script');s.type='speculationrules';s.text=${JSON.stringify(rules)};
      document.head.appendChild(s);globalThis.rules=s;
      const box=document.getElementById('mount');
      box.innerHTML='<a href="/other"></a><a href="/go/drop" class="skip"></a><a href="https://else.test/go/cross"></a>'+
        '<a href="/go/hidden" hidden></a><a href="/go/one" rel="noreferrer"></a>';
      return true;
    })()`);
    await context.evaluate('document.querySelector("a").href="/go/two"');
    await context.evaluate('rules.remove();document.querySelector("a").href="/go/three"');
    expect(seen.map(([url])=>url)).toEqual([origin+'/go/one',origin+'/go/two']);
    expect(seen[0][1]).toBeNull();
  }finally{await browser.close()}
},20000);

test('a fragment link within this document does not suppress a fragmentless fetch after pushState',async()=>{
  const seen=[],network=new NetworkService({fetch:async url=>{seen.push(String(url));return html('page')}});
  const manager=new SpeculativeNavigation(network,()=>{throw Error('unexpected renderer')});
  try{
    manager.update(source,[rule('/source#','prefetch'),rule('/source#jump','prefetch'),rule('/source','prefetch')]);
    expect(await manager.take(source)).toBeTruthy();
    expect(seen).toEqual([source]);
  }finally{manager.clear()}
});
